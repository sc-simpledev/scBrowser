import { spawn, type SpawnOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { BrowserWindow, desktopCapturer, globalShortcut, nativeImage, nativeTheme, screen, shell, systemPreferences } from 'electron'
import { APPS_ESCAPE_KEY, APPS_STOP_KEY, APPS_STOP_KEY_LABEL, appsUnsupported } from '@scbrowser/shared'
import { themeValues } from '@scbrowser/ui/standalone'
import { execArgv, isStartAppId, listApps, type AppEntry } from './catalog'
import { AppControl, type WindowPicture } from './control'
import { MacDriver, WindowsDriver, X11Driver, type AppDriver, type AppWindow, type WindowBitmap } from './drivers'
import { listenForKey, type XKeyCombo } from './x11Client'
import { onXWayland, xwaylandLaunch } from './xwayland'

/** The longest side of a picture of a window, as the model gets it. */
const PICTURE_SIDE = 1280

const asPicture = (image: Electron.NativeImage): WindowPicture => {
  const { width, height } = image.getSize()
  return { dataUrl: `data:image/jpeg;base64,${image.toJPEG(82).toString('base64')}`, width, height }
}

/** A picture from a window's own pixels, made no larger than the model's pictures are. */
function bitmapPicture(bitmap: WindowBitmap | null): WindowPicture | null {
  if (!bitmap) return null
  const image = nativeImage.createFromBitmap(bitmap.bgra, { width: bitmap.width, height: bitmap.height })
  if (image.isEmpty()) return null
  const fit = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height))
  return asPicture(fit < 1 ? image.resize({ width: Math.round(bitmap.width * fit), height: Math.round(bitmap.height * fit), quality: 'good' }) : image)
}

/**
 * A picture of one window, and only that window. On Wayland, Chromium's capture goes through the
 * screen-sharing portal, which shows the person a picker and gives no thumbnails, so it's never
 * used there: the window's pixels come from XWayland, where the app runs. Elsewhere Chromium's
 * capture comes first, and the X server's pixels only when it gives nothing at all.
 */
async function captureWindow(window: AppWindow, driver: AppDriver): Promise<WindowPicture | null> {
  if (onXWayland()) return driver.capture ? bitmapPicture(await driver.capture(window).catch(() => null)) : null
  const picture = await chromiumCapture(window, driver)
  if (picture || !driver.capture) return picture
  // In front first, as for the screen's picture: on an X server that doesn't keep each window's own
  // pixels, what covers it would be pictured too.
  await driver.focus(window).catch(() => undefined)
  return bitmapPicture(await driver.capture(window).catch(() => null))
}

/**
 * A picture of one window from Chromium's window capture. Where that lists no windows (an X11
 * desktop with no window manager), the window is brought to the front and cut from a picture of
 * the screen.
 */
async function chromiumCapture(window: AppWindow, driver: AppDriver): Promise<WindowPicture | null> {
  const id = driver.sourceId(window)
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: PICTURE_SIDE, height: PICTURE_SIDE }, fetchWindowIcons: false })
  const source = sources.find((candidate) => candidate.id === id)
  if (source && !source.thumbnail.isEmpty()) return asPicture(source.thumbnail)
  if (process.platform !== 'linux' || !driver.screenSize) return null
  const size = await driver.screenSize()
  if (!size) return null
  await driver.focus(window).catch(() => undefined)
  const [whole] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
  if (!whole || whole.thumbnail.isEmpty()) return null
  const scale = whole.thumbnail.getSize().width / size.width
  const left = Math.max(0, Math.round(window.x * scale))
  const top = Math.max(0, Math.round(window.y * scale))
  const shot = whole.thumbnail.getSize()
  const width = Math.min(shot.width - left, Math.round(window.width * scale))
  const height = Math.min(shot.height - top, Math.round(window.height * scale))
  if (width < 2 || height < 2) return null
  const cut = whole.thumbnail.crop({ x: left, y: top, width, height })
  const fit = Math.min(1, PICTURE_SIDE / Math.max(width, height))
  return asPicture(fit < 1 ? cut.resize({ width: Math.round(width * fit), height: Math.round(height * fit), quality: 'good' }) : cut)
}

/** The bar's height, which its Stop fits with the same room around it on three sides. */
const BANNER_HEIGHT = 52

/** The bar over the app it's in, in the browser's theme as it opens. Its policy lets no font in, so the words are in the system's. */
const bannerHtml = (app: string, dark: boolean) => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
:root{${themeValues('light')}${dark ? themeValues('dark') : ''}}
html,body{margin:0;height:100%;background:transparent;font:15px system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-user-select:none;user-select:none}
.bar{box-sizing:border-box;height:100%;display:flex;align-items:center;gap:12px;padding:0 7px 0 16px;border:1px solid var(--sc-outline);border-radius:0 var(--sc-round-control) var(--sc-round-control) var(--sc-round-control);background:var(--sc-page);color:var(--sc-ink)}
.on{width:10px;height:10px;border-radius:0 3px 3px 3px;background:var(--sc-accent);flex:none;animation:p 1.6s ease-in-out infinite}
@keyframes p{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.on{animation:none}}
.text{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.key{flex:none;padding:0 6px;border-radius:0 4px 4px 4px;background:var(--sc-soft);color:var(--sc-ink-nav);font-size:14px;line-height:22px}
a{flex:none;display:flex;align-items:center;height:var(--sc-size-nav);padding:0 14px;border-radius:0 var(--sc-round-control) var(--sc-round-control) var(--sc-round-control);background:var(--sc-accent);color:var(--sc-on-accent);font-weight:600;text-decoration:none}
a:hover{background:var(--sc-accent-hover)}
</style></head><body><div class="bar" role="status"><span class="on"></span><span class="text">The assistant is using ${app}</span><span class="key">Esc</span><a href="#stop">Stop</a></div></body></html>`

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/** APPS_STOP_KEY (Ctrl+Alt+Shift+S) as X names it, for listening on XWayland's display. */
const STOP_KEY_ON_X: XKeyCombo = { keysym: 0x73, control: true, alt: true, shift: true }
/** Esc, as X names it. */
const ESCAPE_ON_X: XKeyCombo = { keysym: 0xff1b }

/** A key held on XWayland's display while wanted, taken again if it was let go while being taken. */
function xKeyHolder(combo: XKeyCombo, pressed: () => void) {
  let held: { release: () => void } | null = null
  let grabbing = false
  let wanted = false
  let generation = 0
  const take = () => {
    if (!wanted || held || grabbing || !onXWayland()) return
    grabbing = true
    const mine = generation
    void listenForKey(combo, pressed).then((got) => {
      grabbing = false
      if (mine === generation && wanted) {
        held = got
        return
      }
      got?.release()
      take()
    })
  }
  return {
    hold: () => {
      wanted = true
      take()
    },
    release: () => {
      wanted = false
      generation++
      held?.release()
      held = null
    }
  }
}

const holdGlobal = (accelerator: string, pressed: () => void) => {
  try {
    if (!globalShortcut.isRegistered(accelerator)) globalShortcut.register(accelerator, pressed)
  } catch {
    // Some desktops (Wayland without the portal) have no global shortcuts; the bar's Stop still works.
  }
}

const releaseGlobal = (accelerator: string) => {
  try {
    if (globalShortcut.isRegistered(accelerator)) globalShortcut.unregister(accelerator)
  } catch {
    // Nothing was registered to let go of.
  }
}

/**
 * A small bar at the top of the screen while the assistant is in an app, with Stop, and the stop
 * keys: Esc, and Ctrl+Alt+Shift+S for where Esc is taken. While the bar shows, Esc stops the
 * assistant wherever it's pressed rather than reaching the app in front; the assistant's own Esc
 * goes past it to the app (`passEscape`).
 *
 * On Wayland, where scTerra runs as a Wayland window, the compositor places the bar itself (the
 * position is only a request) and may not keep it above other windows, and Electron's global
 * shortcuts only work through the desktop's GlobalShortcuts portal, if at all. So the stop keys are
 * also held on XWayland's display, where they work whenever the app the assistant is in (an X
 * window) has the keyboard. The reply's own Stop in scTerra works everywhere.
 */
function stopBanner() {
  let bar: BrowserWindow | null = null
  let onStop: (() => void) | null = null
  const stopOnX = xKeyHolder(STOP_KEY_ON_X, () => stop())
  const escapeOnX = xKeyHolder(ESCAPE_ON_X, () => stop())
  const stop = () => {
    const callback = onStop
    hide()
    callback?.()
  }
  const hide = () => {
    onStop = null
    stopOnX.release()
    escapeOnX.release()
    releaseGlobal(APPS_STOP_KEY)
    releaseGlobal(APPS_ESCAPE_KEY)
    if (bar && !bar.isDestroyed()) bar.destroy()
    bar = null
  }
  const showing = () => onStop !== null
  /** The assistant's own Esc, sent to the app with the Esc stop key let go for it. */
  const passEscape = async (send: () => Promise<void>) => {
    if (!onStop) return send()
    releaseGlobal(APPS_ESCAPE_KEY)
    escapeOnX.release()
    try {
      await send()
    } finally {
      // The key's release reaches the app before Esc is taken back.
      await new Promise((resolve) => setTimeout(resolve, 60))
      // The bar may have gone while the key was sent.
      if (showing()) {
        holdGlobal(APPS_ESCAPE_KEY, stop)
        escapeOnX.hold()
      }
    }
  }
  const show = (app: string, stopReply: () => void) => {
    onStop = stopReply
    holdGlobal(APPS_STOP_KEY, stop)
    holdGlobal(APPS_ESCAPE_KEY, stop)
    stopOnX.hold()
    escapeOnX.hold()
    if (bar && !bar.isDestroyed()) bar.destroy()
    const area = screen.getPrimaryDisplay().workArea
    const width = 480
    bar = new BrowserWindow({
      width,
      height: BANNER_HEIGHT,
      x: Math.round(area.x + (area.width - width) / 2),
      y: area.y + 8,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // It never takes the keyboard from the app the assistant is working in.
      focusable: false,
      show: false,
      transparent: true,
      hasShadow: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, spellcheck: false }
    })
    bar.setAlwaysOnTop(true, 'screen-saver')
    bar.setVisibleOnAllWorkspaces(true)
    bar.setContentProtection(true)
    bar.webContents.on('did-navigate-in-page', (_event, url) => {
      if (url.endsWith('#stop')) stop()
    })
    bar.webContents.on('will-navigate', (event) => event.preventDefault())
    bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    void bar.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(bannerHtml(escapeHtml(app), nativeTheme.shouldUseDarkColors))}`)
    bar.once('ready-to-show', () => bar?.showInactive())
  }
  return { show, hide, passEscape }
}

async function launch(app: AppEntry): Promise<void> {
  if (process.platform === 'linux') {
    // The desktop file opens it, as a menu would: no arguments of the model's go with it.
    const start = (file: string, args: string[], options: SpawnOptions = {}) =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(file, args, { detached: true, stdio: 'ignore', ...options })
        child.once('error', reject)
        child.once('spawn', () => {
          child.unref()
          resolve()
        })
      })
    // On Wayland, its Exec line, run so it opens on XWayland, where it can be seen and used (see xwayland.ts).
    const xwayland = onXWayland() ? xwaylandLaunch(app, process.env) : null
    if (xwayland) return start(xwayland.file, xwayland.args, { env: xwayland.env, cwd: xwayland.cwd && existsSync(xwayland.cwd) ? xwayland.cwd : homedir() })
    await start('gio', ['launch', app.id])
      .catch(() => start('gtk-launch', [basename(app.id, '.desktop')]))
      .catch((error: unknown) => {
        // Neither is on every desktop (some KDE and minimal installs): the desktop file's own Exec
        // line then, as they'd have run it, so nothing has to be installed.
        const argv = app.exec ? execArgv(app.exec, app) : []
        if (!argv[0]) throw error
        return start(argv[0], argv.slice(1), { cwd: app.workDir && existsSync(app.workDir) ? app.workDir : homedir() })
      })
    return
  }
  if (process.platform === 'darwin') {
    const failed = await shell.openPath(app.id)
    if (failed) throw new Error(failed)
    return
  }
  if (!isStartAppId(app.id)) throw new Error('That app id can’t be opened.')
  // A Start menu app, by its id, as the Start menu opens it.
  spawn('explorer.exe', [`shell:AppsFolder\\${app.id}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
}

let shared: AppControl | null = null

/** The one app control every window's chat shares, so there's one stop banner and one stop key. */
export function sharedAppControl(enabled: () => boolean): AppControl {
  shared ??= createAppControl(enabled)
  return shared
}

/** App control for the assistant's chat, on when the setting is and this computer can do it. */
function createAppControl(enabled: () => boolean): AppControl {
  let driver: AppDriver | null = null
  const getDriver = (): AppDriver => {
    driver ??= process.platform === 'win32' ? new WindowsDriver() : process.platform === 'darwin' ? new MacDriver() : new X11Driver({ xwayland: onXWayland() })
    return driver
  }
  let cached: { at: number; apps: AppEntry[] } | null = null
  const banner = stopBanner()
  return new AppControl({
    unavailable: () => (enabled() ? appsUnsupported(process.platform, process.env) : 'Using apps is turned off. The person can turn it on in Settings › AI › Let it use apps.'),
    driver: getDriver,
    apps: async () => {
      if (cached && Date.now() - cached.at < 60_000) return cached.apps
      const apps = await listApps(process.platform, process.platform === 'win32' ? () => (getDriver() as WindowsDriver).startApps() : undefined).catch(() => [])
      cached = { at: Date.now(), apps }
      return apps
    },
    launch,
    capture: captureWindow,
    xwayland: () => onXWayland(),
    banner,
    // The browser and its helpers: every process of this app.
    ownPids: () => [process.pid, ...BrowserWindow.getAllWindows().map((window) => window.webContents.getOSProcessId())],
    ready: async () => {
      if (process.platform === 'linux') {
        // scTerra's own X client does what xdotool once did, so there's nothing to install: only
        // the display has to let it in and take keys and clicks (XTEST).
        const why = await (getDriver() as X11Driver).ready()
        if (!why) return null
        return onXWayland() ? `scTerra can’t use XWayland (display ${process.env.DISPLAY}), which it needs to see and use apps on Wayland. ${why} Restarting scTerra from the app menu, or logging out and back in, may fix it; then ask again.` : why
      }
      if (process.platform !== 'darwin') return null
      if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return 'scTerra needs Screen Recording access to see app windows. The person can give it in System Settings, Privacy & Security, Screen Recording, then ask again.'
      if (!systemPreferences.isTrustedAccessibilityClient(true)) return 'scTerra needs Accessibility access to click and type in apps. The person can give it in System Settings, Privacy & Security, Accessibility, then ask again.'
      return null
    }
  })
}
