import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createReadStream, createWriteStream } from 'node:fs'
import { dirname, join } from 'node:path'
import { desktopEntry, type InstallerProgress } from '@scbrowser/shared'

/**
 * Installing the Linux AppImage, kept apart from Electron so it can be tested: where things go, whether
 * it's installed already, and the install itself (move it to ~/Applications, copy its icons, add the
 * apps-menu entry). The window around it is main/installer.ts.
 */

export interface InstallPaths {
  /** The AppImage running now. */
  appImage: string
  /** Its mounted contents, which hold the icons. */
  appDir: string | undefined
  home: string
  /** $XDG_DATA_HOME, or ~/.local/share. */
  dataHome: string
}

export const INSTALLED_NAME = 'scTerra.AppImage'
const ENTRY_NAME = 'scterra.desktop'

export function installPaths(env: NodeJS.ProcessEnv, home: string): InstallPaths | null {
  const appImage = env.APPIMAGE
  if (!appImage || !home) return null
  return { appImage, appDir: env.APPDIR, home, dataHome: env.XDG_DATA_HOME || join(home, '.local', 'share') }
}

/** ~/Applications, as AppImageLauncher and most guides use; one already there stays where it is. */
export function installTarget(paths: InstallPaths): string {
  const folder = join(paths.home, 'Applications')
  return dirname(paths.appImage) === folder ? paths.appImage : join(folder, INSTALLED_NAME)
}

export const menuEntryPath = (paths: InstallPaths) => join(paths.dataHome, 'applications', ENTRY_NAME)

/**
 * Installed already: an apps-menu entry of ours for this person, or the .deb's for everyone. Either way
 * there's a scTerra in the menu, and offering a second would only confuse.
 */
export function isInstalled(paths: InstallPaths, exists: (path: string) => boolean = existsSync): boolean {
  return exists(menuEntryPath(paths)) || exists(`/usr/share/applications/${ENTRY_NAME}`)
}

/** Copies with progress, as an AppImage is a few hundred megabytes and another disk can be slow. */
function copyWithProgress(from: string, to: string, onProgress: (share: number) => void): Promise<void> {
  const size = Math.max(1, statSync(from).size)
  return new Promise((resolve, reject) => {
    let copied = 0
    const read = createReadStream(from)
    const write = createWriteStream(to, { mode: 0o755 })
    read.on('data', (chunk) => {
      copied += chunk.length
      onProgress(Math.min(1, copied / size))
    })
    read.on('error', reject)
    write.on('error', reject)
    write.on('finish', resolve)
    read.pipe(write)
  })
}

/** Puts the AppImage at `target`: a rename on the same disk, otherwise a copy and then the original removed. */
async function moveAppImage(from: string, target: string, onProgress: (share: number) => void): Promise<void> {
  if (from === target) return onProgress(1)
  mkdirSync(dirname(target), { recursive: true })
  const partial = `${target}.part`
  try {
    renameSync(from, target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    try {
      await copyWithProgress(from, partial, onProgress)
      renameSync(partial, target)
    } catch (failure) {
      // Half a copy (the disk filled up, say) is a few hundred megabytes nobody would find.
      rmSync(partial, { force: true })
      throw failure
    }
    // The copy is in place; a leftover original only costs space.
    try {
      unlinkSync(from)
    } catch {
      // Kept, as on a read-only disk.
    }
  }
  chmodSync(target, 0o755)
  onProgress(1)
}

/** The AppImage's own icons, each size into the person's hicolor theme. */
function copyIcons(paths: InstallPaths): void {
  const themes = paths.appDir ? join(paths.appDir, 'usr', 'share', 'icons', 'hicolor') : ''
  const sizes = themes && existsSync(themes) ? readdirSync(themes).filter((size) => /^\d+x\d+$/.test(size)) : []
  for (const size of sizes) {
    const icon = join(themes, size, 'apps', 'scterra.png')
    if (!existsSync(icon)) continue
    const folder = join(paths.dataHome, 'icons', 'hicolor', size, 'apps')
    mkdirSync(folder, { recursive: true })
    copyFileSync(icon, join(folder, 'scterra.png'))
  }
  // Some AppImages carry only the one at their top level.
  const top = paths.appDir ? join(paths.appDir, 'scterra.png') : ''
  if (sizes.length === 0 && top && existsSync(top)) {
    const folder = join(paths.dataHome, 'icons', 'hicolor', '512x512', 'apps')
    mkdirSync(folder, { recursive: true })
    copyFileSync(top, join(folder, 'scterra.png'))
  }
}

/** The whole install, reporting as it goes. Resolves with where the AppImage now lives. */
export async function install(paths: InstallPaths, version: string, report: (progress: InstallerProgress) => void): Promise<string> {
  const target = installTarget(paths)
  // Moving is most of the time; icons and the menu entry are quick.
  await moveAppImage(paths.appImage, target, (share) => report({ step: 'move', progress: share * 0.85 }))
  report({ step: 'icons', progress: 0.9 })
  copyIcons(paths)
  report({ step: 'menu', progress: 0.96 })
  const entry = menuEntryPath(paths)
  mkdirSync(dirname(entry), { recursive: true })
  writeFileSync(entry, desktopEntry(target, version), { mode: 0o644 })
  report({ step: 'done', progress: 1 })
  return target
}

/** A short reason for the window, from what the file system said. */
export function installError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'EACCES' || code === 'EPERM') return 'scTerra wasn’t allowed to write to your home folder.'
  if (code === 'ENOSPC') return 'There isn’t enough space on the disk.'
  if (code === 'ENOENT') return 'The AppImage was moved or removed while installing.'
  return 'Something went wrong while installing.'
}
