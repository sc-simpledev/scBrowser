import { join } from 'node:path'
import { utilityProcess, type WebContents } from 'electron'
import { fetchPdf } from '../internal/pdf'
import pdfWorkerPath from './pdfWorker?modulePath'

const MAX_BYTES = 64 * 1024 * 1024
const TIMEOUT_MS = 30_000
/** The PDF viewer's own copy: see `CMapFiles` in pdfWorker.ts. */
const CMAPS = join(__dirname, '../renderer/pdfjs/cmaps')

export interface PdfText {
  title: string
  text: string
}

/** Parses PDF bytes in a separate process, which is killed if it takes too long. */
export function parsePdf(data: Uint8Array): Promise<PdfText | null> {
  return new Promise((resolve) => {
    const child = utilityProcess.fork(pdfWorkerPath, [CMAPS], { serviceName: 'scTerra PDF reader' })
    const finish = (result: PdfText | null) => {
      clearTimeout(timer)
      resolve(result)
      child.kill()
    }
    const timer = setTimeout(() => finish(null), TIMEOUT_MS)
    child.once('spawn', () => child.postMessage(data))
    child.once('message', (message: { ok: boolean; title?: string; text?: string }) =>
      finish(message.ok ? { title: message.title ?? '', text: message.text ?? '' } : null)
    )
    child.once('exit', () => finish(null))
  })
}

/** Downloads the tab's PDF with its own cookies, so signed-in documents work too. */
export async function readPdf(contents: WebContents, url: string): Promise<PdfText | null> {
  const bytes = await fetchPdf(contents.session, url, MAX_BYTES)
  return bytes && parsePdf(bytes)
}
