import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, nativeTheme, type IpcMainInvokeEvent } from 'electron'
import iconPath from '../../../build/icon.png?asset'
import { homeRelative, INSTALLER_COMMAND_CHANNELS, type InstallerCommands, type InstallerInfo, type InstallerProgress } from '@scbrowser/shared'
import { install, installError, installPaths, installTarget, isInstalled, type InstallPaths } from './installPlan'
import { restartOnQuit } from './selfLaunch'
import type { KeyValueRepo } from '../storage/kv'

/**
 * The install window for the Linux AppImage. The first time scTerra runs from an AppImage that isn't
 * in the apps menu, it asks before the browser opens: Install moves it to ~/Applications, adds the
 * menu entry and starts again from there; Not now is remembered. `--installer` shows it regardless.
 */

const DECLINED_KEY = 'installer:declined'
export const INSTALLER_FLAG = '--installer'

export interface InstallerResult {
  /** Started again from the installed copy: this one is on its way out. */
  relaunched: boolean
  /** Closes the window once the browser's is open, so the app never has no window at all. */
  dispose: () => void
}

const done: InstallerResult = { relaunched: false, dispose: () => {} }

/** The AppImage's paths, with tests able to stand in a fake one and a home folder of their own. */
function currentPaths(): InstallPaths | null {
  const test = process.env.SCB_E2E && process.env.SCB_INSTALLER_APPIMAGE
  const env = test ? { ...process.env, APPIMAGE: process.env.SCB_INSTALLER_APPIMAGE, APPDIR: process.env.SCB_INSTALLER_APPDIR } : process.env
  return installPaths(env, process.env.SCB_E2E ? (process.env.HOME ?? homedir()) : homedir())
}

function shouldOffer(kv: KeyValueRepo, paths: InstallPaths | null, argv: string[]): paths is InstallPaths {
  if (process.platform !== 'linux' || !paths) return false
  if (argv.includes(INSTALLER_FLAG)) return true
  if (process.env.SCB_E2E && !process.env.SCB_INSTALLER_APPIMAGE) return false
  // Tests look only inside their own home folder, as this computer may have the .deb installed.
  const exists = process.env.SCB_E2E ? (path: string) => path.startsWith(paths.home) && existsSync(path) : existsSync
  return kv.get(DECLINED_KEY) !== true && !isInstalled(paths, exists)
}

export async function offerInstall(kv: KeyValueRepo, argv: string[]): Promise<InstallerResult> {
  const paths = currentPaths()
  if (!shouldOffer(kv, paths, argv)) return done
  const target = installTarget(paths)
  const info: InstallerInfo = {
    version: app.getVersion(),
    target: homeRelative(target, paths.home),
    from: homeRelative(paths.appImage, paths.home),
    dark: nativeTheme.shouldUseDarkColors
  }

  const window = new BrowserWindow({
    width: 640,
    height: 460,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    show: false,
    title: 'Install scTerra',
    icon: iconPath,
    // scStudios' page, dark and light, until the window has drawn its own.
    backgroundColor: info.dark ? '#101716' : '#ffffff',
    webPreferences: { preload: join(__dirname, '../preload/installer.js'), sandbox: true, contextIsolation: true }
  })
  window.once('ready-to-show', () => window.show())
  // Nothing in this window leaves it.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  return new Promise<InstallerResult>((resolve) => {
    let settled = false
    const finish = (relaunched: boolean) => {
      if (settled) return
      settled = true
      for (const channel of INSTALLER_COMMAND_CHANNELS) ipcMain.removeHandler(channel)
      resolve({ relaunched, dispose: () => !window.isDestroyed() && window.destroy() })
    }
    const own = (event: IpcMainInvokeEvent) => event.sender === window.webContents
    const handlers: { [K in keyof InstallerCommands]: () => ReturnType<InstallerCommands[K]> | Promise<ReturnType<InstallerCommands[K]>> } = {
      'installer:info': () => info,
      'installer:skip': () => {
        kv.set(DECLINED_KEY, true)
        window.hide()
        finish(false)
      },
      'installer:install': async () => {
        const send = (progress: InstallerProgress) => {
          if (!window.isDestroyed()) window.webContents.send('installer:progress', progress)
        }
        try {
          const installed = await install(paths, info.version, send)
          // Long enough to read "Installed" before the window goes.
          await new Promise((wait) => setTimeout(wait, 900))
          if (process.env.SCB_E2E) {
            // Tests check where it went rather than starting a second copy.
            Object.assign(globalThis, { scbInstalled: installed })
            window.hide()
            return finish(false)
          }
          // Started again from its new home, which is also where updates now land.
          delete process.env.CHROME_DESKTOP
          restartOnQuit(app, { program: installed, args: process.argv.slice(1).filter((arg) => arg !== INSTALLER_FLAG) })
          finish(true)
          app.exit(0)
        } catch (error) {
          console.error('Install failed:', error)
          send({ step: 'move', progress: 0, error: installError(error) })
        }
      }
    }
    for (const channel of INSTALLER_COMMAND_CHANNELS) {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, (event) => (own(event) ? handlers[channel]() : Promise.reject(new Error('Not the install window'))))
    }
    // Closed some other way (the window manager, Alt F4): the same as Not now, this once. It only hides,
    // as closing the app's one window would quit before the browser's opens.
    window.on('close', (event) => {
      if (settled) return
      event.preventDefault()
      window.hide()
      finish(false)
    })

    if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(`${process.env.ELECTRON_RENDERER_URL}/installer.html`)
    else void window.loadFile(join(__dirname, '../renderer/installer.html'))
  })
}
