import { ipcRenderer } from 'electron'
import type { PictureSpot } from '@scbrowser/shared'

/*
 * For reading QR codes: which picture was right-clicked, for the menu's row, or double-clicked. Main
 * only hears where it is on the screen, and reads what's drawn there. It runs in every frame, in the
 * preload's own world, and does nothing to the page.
 *
 * This build has no DOM types, so the few browser objects used here are declared loosely.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const page = globalThis as any

/** Main refuses smaller ones too: an icon or an avatar holds no code. */
const MIN_SIDE = 64
/** A site often lays something see-through over its pictures, for its own buttons. */
const DEEP = 6
/** The full picture is drawn no bigger than this, which is plenty for a code. */
const MOST_PIXELS = 16_000_000
const TOO_MANY_PIXELS = 120_000_000

const PICTURES = 'img, canvas, svg, picture, input[type=image]'

/** What's under the pointer that could be a picture: an image, a drawing, or a box with only a background. */
function pictureUnder(event: any): any {
  const [first] = event.composedPath()
  const direct = first?.closest?.(PICTURES)
  if (direct) return direct
  // Inside a component of the page's own, only what the event itself says can be seen.
  const under: any[] = page.document.elementsFromPoint(event.clientX, event.clientY).slice(0, DEEP)
  for (const element of under) {
    if (element.matches(PICTURES)) return element
    // Words, a box to type in or a video are what was meant, whatever is behind them.
    if (element.matches('video, input, textarea, select, [contenteditable]') || element.textContent.trim()) return null
    if (/url\(/.test(page.getComputedStyle(element).backgroundImage)) return element
  }
  return null
}

function spotOf(element: any, event: any): PictureSpot | null {
  const box = element.getBoundingClientRect()
  const [left, top] = [Math.max(0, box.left), Math.max(0, box.top)]
  const [width, height] = [Math.min(page.innerWidth, box.right) - left, Math.min(page.innerHeight, box.bottom) - top]
  if (width < MIN_SIDE || height < MIN_SIDE) return null
  return { at: { x: event.clientX, y: event.clientY }, screen: { x: event.screenX, y: event.screenY }, box: { x: left, y: top, width, height } }
}

/** The last picture right-clicked, in case main asks for all of it. */
let last: any = null

/** The picture as the page has it, at its own size. Null for another site's, which a page mustn't read. */
async function drawn(element: any): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  const source = element?.localName === 'picture' ? element.querySelector('img') : element
  if (!source || !/^(img|canvas)$/.test(source.localName)) return null
  const [width, height] = source.localName === 'img' ? [source.naturalWidth, source.naturalHeight] : [source.width, source.height]
  if (!width || !height || width * height > TOO_MANY_PIXELS) return null
  const fit = Math.min(1, Math.sqrt(MOST_PIXELS / (width * height)))
  const canvas = new page.OffscreenCanvas(Math.max(1, Math.round(width * fit)), Math.max(1, Math.round(height * fit)))
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  return { data: new Uint8Array(data.buffer), width: canvas.width, height: canvas.height }
}

export function watchPictures(): void {
  page.addEventListener(
    'contextmenu',
    (event: any) => {
      if (!event.isTrusted) return
      last = pictureUnder(event)
      ipcRenderer.send('page:picture-menu', last && spotOf(last, event))
    },
    true
  )
  ipcRenderer.on('page:draw-picture', (_event, id: number) => {
    void drawn(last)
      .catch(() => null)
      .then((picture) => ipcRenderer.send('page:picture-pixels', id, picture))
  })
  // Last of all, and only if it gets this far: a page that uses the double-click for itself says so by
  // stopping it or its usual effect, and then it isn't ours.
  page.addEventListener('dblclick', (event: any) => {
    if (!event.isTrusted || event.button !== 0) return
    const element = pictureUnder(event)
    const spot = element && spotOf(element, event)
    if (!spot) return
    page.setTimeout(() => {
      if (!event.defaultPrevented) ipcRenderer.send('page:picture-double', spot)
    }, 0)
  })
}
