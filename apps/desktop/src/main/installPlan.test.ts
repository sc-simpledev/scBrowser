import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { desktopEntry, desktopExecArg, homeRelative, type InstallerProgress } from '@scbrowser/shared'
import { install, installError, installPaths, installTarget, isInstalled, menuEntryPath } from './installPlan'

// The AppImage is Linux only, and these use its paths and file modes.
describe.skipIf(process.platform === 'win32')('installing the AppImage', () => {
  it('writes paths under the home folder with ~', () => {
    expect(homeRelative('/home/sam/Applications/scTerra.AppImage', '/home/sam')).toBe('~/Applications/scTerra.AppImage')
    expect(homeRelative('/home/sam', '/home/sam/')).toBe('~')
    expect(homeRelative('/home/samantha/x', '/home/sam')).toBe('/home/samantha/x')
    expect(homeRelative('/opt/x', '/')).toBe('/opt/x')
  })

  it('quotes the Exec path the way the Desktop Entry spec asks', () => {
    expect(desktopExecArg('/home/sam/Applications/scTerra.AppImage')).toBe('"/home/sam/Applications/scTerra.AppImage"')
    expect(desktopExecArg("/home/sam/Sam's Apps/a b.AppImage")).toBe('"/home/sam/Sam\'s Apps/a b.AppImage"')
    // A dollar sign needs `\\$` in the file; a backslash needs four; a per cent sign is doubled.
    expect(desktopExecArg('/x/$HOME/100%/a\\b')).toBe('"/x/\\\\$HOME/100%%/a\\\\\\\\b"')
    expect(desktopExecArg('/x/"q"')).toBe('"/x/\\\\"q\\\\""')
  })

  it('names the menu entry so the taskbar matches the window', () => {
    const entry = desktopEntry('/home/sam/Applications/scTerra.AppImage', '1.0.5')
    expect(entry).toContain('Exec="/home/sam/Applications/scTerra.AppImage" %U')
    expect(entry).toContain('StartupWMClass=scTerra')
    expect(entry).toContain('Icon=scterra')
    expect(entry).toContain('X-AppImage-Version=1.0.5')
    expect(entry.startsWith('[Desktop Entry]\n')).toBe(true)
  })

  it('goes to ~/Applications, unless it is there already', () => {
    const paths = installPaths({ APPIMAGE: '/home/sam/Downloads/scTerra-1.0.5.AppImage' }, '/home/sam')!
    expect(installTarget(paths)).toBe('/home/sam/Applications/scTerra.AppImage')
    expect(menuEntryPath(paths)).toBe('/home/sam/.local/share/applications/scterra.desktop')
    const there = installPaths({ APPIMAGE: '/home/sam/Applications/scTerra-1.0.5.AppImage', XDG_DATA_HOME: '/data' }, '/home/sam')!
    expect(installTarget(there)).toBe('/home/sam/Applications/scTerra-1.0.5.AppImage')
    expect(menuEntryPath(there)).toBe('/data/applications/scterra.desktop')
    expect(installPaths({}, '/home/sam')).toBeNull()
  })

  it('counts the .deb or an entry of ours as installed', () => {
    const paths = installPaths({ APPIMAGE: '/home/sam/Downloads/a.AppImage' }, '/home/sam')!
    expect(isInstalled(paths, () => false)).toBe(false)
    expect(isInstalled(paths, (path) => path === '/usr/share/applications/scterra.desktop')).toBe(true)
    expect(isInstalled(paths, (path) => path === '/home/sam/.local/share/applications/scterra.desktop')).toBe(true)
  })

  it('moves it, copies its icons and adds the menu entry', async () => {
    const home = mkdtempSync(join(tmpdir(), 'scb-install-'))
    const downloads = join(home, 'Downloads')
    const appDir = join(home, 'mount')
    mkdirSync(downloads)
    mkdirSync(join(appDir, 'usr/share/icons/hicolor/64x64/apps'), { recursive: true })
    mkdirSync(join(appDir, 'usr/share/icons/hicolor/512x512/apps'), { recursive: true })
    writeFileSync(join(appDir, 'usr/share/icons/hicolor/64x64/apps/scterra.png'), 'small')
    writeFileSync(join(appDir, 'usr/share/icons/hicolor/512x512/apps/scterra.png'), 'large')
    const appImage = join(downloads, 'scTerra-1.0.5.AppImage')
    writeFileSync(appImage, 'app')
    const paths = installPaths({ APPIMAGE: appImage, APPDIR: appDir }, home)!
    const seen: InstallerProgress[] = []

    const target = await install(paths, '1.0.5', (progress) => seen.push(progress))

    expect(target).toBe(join(home, 'Applications', 'scTerra.AppImage'))
    expect(readFileSync(target, 'utf8')).toBe('app')
    expect(statSync(target).mode & 0o111).toBeTruthy()
    expect(existsSync(appImage)).toBe(false)
    expect(readFileSync(join(home, '.local/share/icons/hicolor/512x512/apps/scterra.png'), 'utf8')).toBe('large')
    expect(readFileSync(join(home, '.local/share/icons/hicolor/64x64/apps/scterra.png'), 'utf8')).toBe('small')
    expect(readFileSync(menuEntryPath(paths), 'utf8')).toContain(`Exec=${desktopExecArg(target)} %U`)
    expect(isInstalled(paths)).toBe(true)
    expect(seen.map((progress) => progress.step)).toEqual(['move', 'icons', 'menu', 'done'])
    expect(seen.at(-1)!.progress).toBe(1)
    expect(seen.every((progress, index) => index === 0 || progress.progress >= seen[index - 1]!.progress)).toBe(true)
  })

  // Only where /dev/shm is a disk of its own: a move across disks is a copy, which can fail part-way.
  it.skipIf(!existsSync('/dev/shm') || statSync('/dev/shm').dev === statSync(tmpdir()).dev)('leaves no half copy behind when copying to another disk fails', async () => {
    const home = mkdtempSync(join(tmpdir(), 'scb-install-'))
    // Something that can be found but not read, as a file on a failing disk.
    const appImage = join(mkdtempSync('/dev/shm/scb-install-'), 'scTerra.AppImage')
    mkdirSync(appImage)
    await expect(install(installPaths({ APPIMAGE: appImage }, home)!, '1.0.5', () => undefined)).rejects.toThrow()
    expect(existsSync(join(home, 'Applications', 'scTerra.AppImage.part'))).toBe(false)
  })

  it('says why in plain words', () => {
    expect(installError(Object.assign(new Error('x'), { code: 'ENOSPC' }))).toBe('There isn’t enough space on the disk.')
    expect(installError(Object.assign(new Error('x'), { code: 'EACCES' }))).toContain('wasn’t allowed')
    expect(installError(new Error('x'))).toBe('Something went wrong while installing.')
  })
})
