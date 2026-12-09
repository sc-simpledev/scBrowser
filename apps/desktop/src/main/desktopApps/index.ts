import { spawn } from 'node:child_process'
import { basename } from 'node:path'
import { BrowserWindow, desktopCapturer, globalShortcut, screen, shell, systemPreferences } from 'electron'
import { APPS_STOP_KEY, APPS_STOP_KEY_LABEL, appsUnsupported } from '@scbrowser/shared'
import { isStartAppId, listApps, type AppEntry } from './catalog'
import { AppControl, type WindowPicture } from './control'
import { MacDriver, WindowsDriver, X11Driver, type AppDriver, type AppWindow } from './drivers'

/** The longest side of a picture of a window, as the model gets it. */
const PICTURE_SIDE = 1280

const asPicture = (image: Electron.NativeImage): WindowPicture => {
  const { width, height } = image.getSize()
  return { dataUrl: `data:image/jpeg;base64,${image.toJPEG(82).toString('base64')}`, width, height }
}

/**
 * A picture of one window, and only that window, from Chromium's window capture. Where that lists
 * no windows (an X11 desktop with no window manager), the window is brought to the front and cut
 * from a picture of the screen.
 */
async function captureWindow(window: AppWindow, driver: AppDriver): Promise<WindowPicture | null> {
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

const BANNER_HTML = (app: string) => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
html,body{margin:0;height:100%;background:transparent;font:13px system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-user-select:none;user-select:none}
.bar{box-sizing:border-box;height:100%;display:flex;align-items:center;gap:10px;padding:0 6px 0 14px;border-radius:10px;background:#1c1c1e;color:#f2f2f2;border:1px solid #3a3a3c}
.dot{width:8px;height:8px;border-radius:50%;background:#ff9f0a;flex:none;animation:p 1.6s ease-in-out infinite}
@keyframes p{50%{opacity:.35}}
.text{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.key{color:#a1a1a6;font-size:12px}
a{flex:none;display:flex;align-items:center;height:28px;padding:0 12px;border-radius:7px;background:#f2f2f2;color:#1c1c1e;font-weight:600;text-decoration:none}
a:hover{background:#fff}
</style></head><body><div class="bar" role="status"><span class="dot"></span><span class="text">The assistant is using ${app}</span><span class="key">${APPS_STOP_KEY_LABEL}</span><a href="#stop">Stop</a></div></body></html>`

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/** A small bar at the top of the screen while the assistant is in an app, with Stop, and the stop key. */
function stopBanner() {
  let bar: BrowserWindow | null = null
  let onStop: (() => void) | null = null
  const stop = () => {
    const callback = onStop
    hide()
    callback?.()
  }
  const hide = () => {
    onStop = null
    if (globalShortcut.isRegistered(APPS_STOP_KEY)) globalShortcut.unregister(APPS_STOP_KEY)
    if (bar && !bar.isDestroyed()) bar.destroy()
    bar = null
  }
  const show = (app: string, stopReply: () => void) => {
    onStop = stopReply
    if (!globalShortcut.isRegistered(APPS_STOP_KEY)) globalShortcut.register(APPS_STOP_KEY, stop)
    if (bar && !bar.isDestroyed()) bar.destroy()
    const area = screen.getPrimaryDisplay().workArea
    const width = 460
    bar = new BrowserWindow({
      width,
      height: 44,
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
    void bar.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(BANNER_HTML(escapeHtml(app)))}`)
    bar.once('ready-to-show', () => bar?.showInactive())
  }
  return { show, hide }
}

async function launch(app: AppEntry): Promise<void> {
  if (process.platform === 'linux') {
    // The desktop file opens it, as a menu would: no arguments of the model's go with it.
    const start = (file: string, args: string[]) =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(file, args, { detached: true, stdio: 'ignore' })
        child.once('error', reject)
        child.once('spawn', () => {
          child.unref()
          resolve()
        })
      })
    await start('gio', ['launch', app.id]).catch(() => start('gtk-launch', [basename(app.id, '.desktop')]))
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
    driver ??= process.platform === 'win32' ? new WindowsDriver() : process.platform === 'darwin' ? new MacDriver() : new X11Driver()
    return driver
  }
  let cached: { at: number; apps: AppEntry[] } | null = null
  const banner = stopBanner()
  return new AppControl({
    unavailable: () => (enabled() ? appsUnsupported(process.platform, process.env) : 'Using apps is turned off. The person can turn it on in Settings, under Assistant.'),
    driver: getDriver,
    apps: async () => {
      if (cached && Date.now() - cached.at < 60_000) return cached.apps
      const apps = await listApps(process.platform, process.platform === 'win32' ? () => (getDriver() as WindowsDriver).startApps() : undefined).catch(() => [])
      cached = { at: Date.now(), apps }
      return apps
    },
    launch,
    capture: captureWindow,
    banner,
    // The browser and its helpers: every process of this app.
    ownPids: () => [process.pid, ...BrowserWindow.getAllWindows().map((window) => window.webContents.getOSProcessId())],
    ready: async () => {
      if (process.platform === 'linux') {
        const has = await new Promise<boolean>((resolve) => spawn('xdotool', ['version'], { stdio: 'ignore' }).once('error', () => resolve(false)).once('exit', (code) => resolve(code === 0)))
        return has ? null : 'Using apps on Linux needs xdotool. The person can install it (for example: sudo apt install xdotool), then ask again.'
      }
      if (process.platform !== 'darwin') return null
      if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') return 'scTerra needs Screen Recording access to see app windows. The person can give it in System Settings, Privacy & Security, Screen Recording, then ask again.'
      if (!systemPreferences.isTrustedAccessibilityClient(true)) return 'scTerra needs Accessibility access to click and type in apps. The person can give it in System Settings, Privacy & Security, Accessibility, then ask again.'
      return null
    }
  })
}
