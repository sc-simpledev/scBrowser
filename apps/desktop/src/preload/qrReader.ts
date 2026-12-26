import { ipcRenderer } from 'electron'
import decodeQR, { type DecodeOpts } from 'qr/decode.js'

/*
 * Looks for a QR code in a picture. It runs in an empty page of its own (main/qrReader.ts): sandboxed,
 * with no network and nothing else in it, as the picture may be anyone's. Main ends the page if it's
 * too long about it.
 *
 * This build has no DOM types, so the few browser objects used here are declared loosely.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const page = globalThis as any

export type QrJob = { id: number; pixels: { data: Uint8Array; width: number; height: number } } | { id: number; file: Uint8Array; type: string }

/** A photo from a phone is 12 million pixels. More is made smaller first. */
const MOST_PIXELS = 16_000_000
/** Unpacked, a small file can be a picture of any size. One this big would take all the memory there is. */
const TOO_MANY_PIXELS = 120_000_000
/** What the reader may spend on second tries at one size of the picture. */
const TRY_MS = 400

type Pixels = { data: Uint8Array | Uint8ClampedArray; width: number; height: number }

const find = (image: Pixels, format: DecodeOpts['format']): string | null => {
  try {
    return decodeQR(image, { format, effort: 8, timeLimit: TRY_MS })
  } catch {
    return null
  }
}

/** The picture at another size, which evens out noise, or gives a tiny code enough dots to be seen. */
function drawn(source: any, width: number, height: number): Pixels {
  const canvas = new page.OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  // What's see-through is white, as it would be on most pages.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.drawImage(source, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

function load(file: Uint8Array, type: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const address = page.URL.createObjectURL(new page.Blob([file], { type }))
    const image = new page.Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Not a picture'))
    image.src = address
  })
}

async function read(job: QrJob): Promise<string | null> {
  let source: any
  let width: number
  let height: number
  if ('pixels' in job) {
    const { data } = job.pixels
    ;({ width, height } = job.pixels)
    const found = find({ data, width, height }, 'BGRA')
    if (found) return found
    // Chromium's captures are blue first; a canvas wants red first. Only the light and dark matter from here on.
    source = await page.createImageBitmap(new page.ImageData(new Uint8ClampedArray(data), width, height))
  } else {
    source = await load(job.file, job.type)
    width = source.naturalWidth
    height = source.naturalHeight
    if (!width || !height || width * height > TOO_MANY_PIXELS) return null
    const fit = Math.min(1, Math.sqrt(MOST_PIXELS / (width * height)))
    width = Math.max(1, Math.round(width * fit))
    height = Math.max(1, Math.round(height * fit))
    const found = find(drawn(source, width, height), 'RGBA')
    if (found) return found
  }
  for (const scale of Math.max(width, height) < 700 ? [2, 3] : [0.5, 0.25]) {
    const found = find(drawn(source, Math.round(width * scale), Math.round(height * scale)), 'RGBA')
    if (found) return found
  }
  return null
}

ipcRenderer.on('qr:job', (_event, job: QrJob) => {
  void read(job)
    .catch(() => null)
    .then((text) => ipcRenderer.send('qr:answer', job.id, text))
})
