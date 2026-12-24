import type { Session, WebContents } from 'electron'
import { effectiveUrl, PDF_PAGE_URL } from '@scbrowser/shared'

const MAX_BYTES = 300 * 1024 * 1024

/** PDFs the person chose to open in Chromium's own viewer. */
const basic = new Set<string>()

export const allowBasicPdf = (url: string) => void basic.add(url)
export const isBasicPdf = (url: string) => basic.has(url)

export const pdfPageUrl = (url: string) => `${PDF_PAGE_URL}?${new URLSearchParams({ url })}`

/** The page each PDF was opened from, as some sites only send a file to their own pages. */
const openedFrom = new Map<string, string>()

export const notePdfOpened = (url: string, referrer: string) => void (referrer ? openedFrom.set(url, referrer) : openedFrom.delete(url))

type Headers = Record<string, string[]> | undefined

const header = (headers: Headers, name: string) =>
  Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1]?.[0]?.toLowerCase() ?? ''

/**
 * Files sent as attachments are downloads, not pages. One that answers a form (a statement, a ticket)
 * can't be asked for again by its address alone, so Chromium's own viewer shows it as it came.
 */
export function isPdfResponse(url: string, headers: Headers, method = 'GET'): boolean {
  if (method !== 'GET' || basic.has(url) || header(headers, 'content-disposition').startsWith('attachment')) return false
  return header(headers, 'content-type').split(';')[0]?.trim() === 'application/pdf'
}

/** The address of the PDF this viewer tab is showing. It comes from the tab, never the page's say-so. */
export function pdfSource(contents: WebContents): string | null {
  const page = contents.getURL()
  if (!page.startsWith(PDF_PAGE_URL)) return null
  const url = effectiveUrl(page)
  return /^(https?|file):/i.test(url) ? url : null
}

/** Saves the PDF this viewer tab is showing. False if it isn't one. */
export function downloadPdf(contents: WebContents): boolean {
  const url = pdfSource(contents)
  const referer = url && openedFrom.get(url)
  if (url) contents.downloadURL(url, referer ? { headers: { referer } } : {})
  return !!url
}

/** Fetched with the tab's own cookies, so signed-in documents work. */
export async function fetchPdf(session: Session, url: string, most = MAX_BYTES): Promise<Uint8Array<ArrayBuffer> | null> {
  const referer = openedFrom.get(url)
  const response = await session.fetch(url, referer ? { headers: { referer } } : {}).catch(() => null)
  if (!response?.ok || !response.body || Number(response.headers.get('content-length')) > most) return null
  // A site that gives no length could send without end, all of it held by the browser's main process:
  // reading stops at the limit instead.
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    size += read.value.length
    if (size > most) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(read.value)
  }
  const bytes = new Uint8Array(size)
  chunks.reduce((offset, chunk) => (bytes.set(chunk, offset), offset + chunk.length), 0)
  return bytes
}
