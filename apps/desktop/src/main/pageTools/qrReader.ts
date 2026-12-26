import { join } from 'node:path'
import { ipcMain, session, WebContentsView, type NativeImage, type Session, type WebContents, type WebFrameMain } from 'electron'
import { pictureSpot, type PictureSpot } from '@scbrowser/shared'
import type { QrJob } from '../../preload/qrReader'

const READ_MS = 6000
/** Kept this long after a picture, as people try the next one. */
const IDLE_MS = 30_000
const FETCH_MS = 10_000
const MAX_FILE = 20_000_000
/** A bigger capture is a whole screen of a very large display. */
const MAX_CAPTURE_PIXELS = 40_000_000

type Work = { pixels: { data: Uint8Array; width: number; height: number } } | { file: Uint8Array; type: string }

/**
 * Reads QR codes in an empty, sandboxed page with no network (preload/qrReader.ts): pictures come from
 * anywhere, and taking one apart is no work for the process that holds the person's keys.
 */
export class QrReader {
  private view: WebContentsView | null = null
  private ready: Promise<unknown> = Promise.resolve()
  private idle: ReturnType<typeof setTimeout> | undefined
  private last = 0
  private readonly waiting = new Map<number, (text: string | null) => void>()

  constructor() {
    ipcMain.on('qr:answer', (event, id: unknown, text: unknown) => {
      if (event.sender !== this.view?.webContents || typeof id !== 'number') return
      this.waiting.get(id)?.(typeof text === 'string' ? text : null)
    })
  }

  private open(): WebContents {
    if (this.view && !this.view.webContents.isDestroyed() && !this.view.webContents.isCrashed()) return this.view.webContents
    const own = session.fromPartition('scterra-qr')
    // The picture itself is a blob:. A drawing (SVG) could otherwise ask for more.
    own.webRequest.onBeforeRequest(({ url }, respond) => respond({ cancel: !/^(blob|about|data):/i.test(url) }))
    const view = new WebContentsView({ webPreferences: { session: own, preload: join(__dirname, '../preload/qrReader.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
    const contents = view.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-navigate', (event) => event.preventDefault())
    // A picture that brings the page down holds no code as far as anyone can tell.
    contents.on('render-process-gone', () => this.close(view))
    this.view = view
    this.ready = contents.loadURL('about:blank').catch(() => undefined)
    return contents
  }

  private close(view = this.view): void {
    if (!view || view !== this.view) return
    this.view = null
    clearTimeout(this.idle)
    for (const answer of [...this.waiting.values()]) answer(null)
    if (!view.webContents.isDestroyed()) view.webContents.close()
  }

  /** What the code in a picture says, or null if there's none to be found in time. */
  async read(work: Work): Promise<string | null> {
    clearTimeout(this.idle)
    const contents = this.open()
    await this.ready
    if (contents.isDestroyed()) return null
    const id = ++this.last
    const text = await new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => this.close(), READ_MS)
      this.waiting.set(id, (answer) => {
        clearTimeout(timer)
        this.waiting.delete(id)
        resolve(answer)
      })
      contents.send('qr:job', { id, ...work } satisfies QrJob)
    })
    if (this.waiting.size === 0) {
      clearTimeout(this.idle)
      this.idle = setTimeout(() => this.close(), IDLE_MS)
      this.idle.unref?.()
    }
    return text
  }
}

/** The last picture clicked on each page, as its preload told it: the right click's, for the menu it opens. */
interface Clicked {
  spot: PictureSpot
  /** The frame it's in, for its own pixels. */
  frame: WebFrameMain
  at: number
}
const clicked = new WeakMap<WebContents, Clicked>()
/** Where the last press landed in the page's view. Presses inside another site's frame aren't among them. */
const pressed = new WeakMap<WebContents, { x: number; y: number }>()

/** Notes each press on a page. */
export function trackPress(contents: WebContents): void {
  contents.on('input-event', (_event, input) => {
    if (input.type !== 'mouseDown') return
    const { x, y } = input as Electron.MouseInputEvent
    pressed.set(contents, { x, y })
  })
}

/** The page's menu opens for what was just clicked. */
const MENU_MS = 2000

/** Whether what was just right-clicked could hold a code, for one Chromium's menu doesn't know as a picture: a canvas, a background, or a picture with something over it. */
export const clickedPicture = (contents: WebContents): boolean => Date.now() - (clicked.get(contents)?.at ?? 0) < MENU_MS

/** What's drawn on the screen there: any kind of picture, from any site, with nothing fetched. */
async function captured(contents: WebContents, { at, box }: PictureSpot, press: { x: number; y: number }): Promise<Work | null> {
  const zoom = contents.getZoomFactor() || 1
  // The press is known in the view and in the frame, so the difference is where the frame is.
  const left = press.x + (box.x - at.x) * zoom
  const top = press.y + (box.y - at.y) * zoom
  // A frame can be partly out of sight, and the picture with it.
  const [x, y] = [Math.max(0, Math.floor(left)), Math.max(0, Math.floor(top))]
  const rect = { x, y, width: Math.ceil(left + box.width * zoom) - x, height: Math.ceil(top + box.height * zoom) - y }
  if (rect.width < 1 || rect.height < 1) return null
  const image: NativeImage | null = await contents.capturePage(rect).catch(() => null)
  if (!image || image.isEmpty()) return null
  const { width, height } = image.getSize()
  const data = image.toBitmap()
  return width * height <= MAX_CAPTURE_PIXELS && data.length === width * height * 4 ? { pixels: { data, width, height } } : null
}

/** The picture's own file, through the page's session as the page fetched it, for one shown too small to read. */
async function fileOf(from: Session, src: string): Promise<Work | null> {
  if (!/^(https?|data):/i.test(src)) return null
  try {
    const response = src.startsWith('data:') ? await fetch(src) : await from.fetch(src, { signal: AbortSignal.timeout(FETCH_MS) })
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || !/^(image\/|application\/octet-stream|$)/i.test(type) || Number(response.headers.get('content-length') ?? 0) > MAX_FILE) return null
    // A site needn't say how much it sends, or stop.
    const parts: Uint8Array[] = []
    let size = 0
    for await (const part of response.body ?? []) {
      size += part.length
      if (size > MAX_FILE) return null
      parts.push(part)
    }
    return { file: new Uint8Array(Buffer.concat(parts)), type }
  } catch {
    return null
  }
}

/** For a picture only the page can get at (one it made itself), which its preload draws out in full. */
const DRAW_MS = 3000
let asks = 0
function drawnBy(frame: WebFrameMain): Promise<Work | null> {
  return new Promise((resolve) => {
    const id = ++asks
    const done = (work: Work | null) => {
      clearTimeout(timer)
      ipcMain.off('page:picture-pixels', heard)
      resolve(work)
    }
    const heard = (event: Electron.IpcMainEvent, which: unknown, picture: unknown) => {
      if (which !== id || event.senderFrame !== frame) return
      const { data, width, height } = (picture ?? {}) as { data?: unknown; width?: unknown; height?: unknown }
      const whole = data instanceof Uint8Array && typeof width === 'number' && typeof height === 'number' && width * height <= MAX_CAPTURE_PIXELS && data.length === width * height * 4
      done(whole ? { pixels: { data, width, height } } : null)
    }
    const timer = setTimeout(() => done(null), DRAW_MS)
    ipcMain.on('page:picture-pixels', heard)
    try {
      frame.send('page:draw-picture', id)
    } catch {
      done(null)
    }
  })
}

/**
 * What the QR code in the picture just right-clicked says. The screen first, as it's quick and works
 * for any picture; then the picture in full, which a small copy on the page may be too coarse for.
 */
export async function readClickedPicture(reader: QrReader, contents: WebContents, src: string, x: number, y: number): Promise<string | null> {
  const last = clicked.get(contents)
  if (last) {
    const shown = await captured(contents, last.spot, { x, y })
    const found = shown && (await reader.read(shown))
    if (found) return found
  }
  const whole = (await fileOf(contents.session, src)) ?? (last ? await drawnBy(last.frame) : null)
  return whole && reader.read(whole)
}

interface PagesOptions {
  reader: QrReader
  /** Whether double-clicking is on, and this is the page in front in a tab. */
  wanted: (contents: WebContents) => boolean
  /** Where the page's view starts on the screen. */
  origin: (contents: WebContents) => { x: number; y: number } | null
  found: (contents: WebContents, text: string) => void
}

/** The least time between two pictures read on a page. */
const REST_MS = 250

/** At most one picture is read at a time on each page. Pages never hear what was found, or that anything was looked for. */
export function listenForPictures({ reader, wanted, origin, found }: PagesOptions): void {
  const busy = new WeakSet<WebContents>()
  const lastRead = new WeakMap<WebContents, number>()
  ipcMain.on('page:picture-menu', (event, value: unknown) => {
    const spot = pictureSpot(value)
    if (spot && event.senderFrame) clicked.set(event.sender, { spot, frame: event.senderFrame, at: Date.now() })
    else clicked.delete(event.sender)
  })
  ipcMain.on('page:picture-double', (event, value: unknown) => {
    const contents = event.sender
    const spot = pictureSpot(value)
    const start = event.senderFrame?.parent ? origin(contents) : null
    const press = start && spot ? { x: spot.screen.x - start.x, y: spot.screen.y - start.y } : pressed.get(contents)
    if (!spot || !press || busy.has(contents) || Date.now() - (lastRead.get(contents) ?? 0) < REST_MS || !wanted(contents)) return
    const url = contents.getURL()
    busy.add(contents)
    void captured(contents, spot, press)
      .then((shown) => shown && reader.read(shown))
      .then((text) => {
        // Gone somewhere else meanwhile.
        if (text && !contents.isDestroyed() && contents.getURL() === url && wanted(contents)) found(contents, text)
      })
      .catch(() => undefined)
      .finally(() => {
        busy.delete(contents)
        lastRead.set(contents, Date.now())
      })
  })
}
