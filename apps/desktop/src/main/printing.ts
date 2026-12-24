import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { BrowserWindow, dialog, session, type BaseWindow, type WebContents } from 'electron'
import type { PrintChoice, PrintDocument, PrinterChoice, PrintSides } from '@scbrowser/shared'

export async function listPrinters(contents: WebContents): Promise<PrinterChoice[]> {
  const printers = await contents.getPrintersAsync().catch(() => [])
  return printers.map((printer) => ({
    name: printer.name,
    displayName: printer.displayName || printer.name,
    isDefault: (printer as { isDefault?: boolean }).isDefault === true || (printer.options as Record<string, string> | undefined)?.['printer-is-default'] === 'true'
  }))
}

export const safeName = (title: string) => (title.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'Document').slice(0, 120)

const PARTITION = 'scterra-print'
/** Never looked up: this session answers for it itself. */
const ADDRESS = 'https://print.invalid/'
/** Documents being printed, by the first part of their address. Held here so none of them touches the disk. */
const documents = new Map<string, Uint8Array>()

function printSession() {
  const target = session.fromPartition(PARTITION, { cache: false })
  if (!target.protocol.isProtocolHandled('https')) {
    target.protocol.handle('https', ({ url }) => {
      const bytes = documents.get(new URL(url).pathname.split('/')[1] ?? '')
      return bytes ? new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/pdf' } }) : new Response(null, { status: 404 })
    })
  }
  return target
}

/** What Chromium's PDF viewer says about itself: whether it has the document yet, and its pages. */
const VIEWER_STATE = `(() => { const viewer = document.querySelector('pdf-viewer'); return viewer ? { state: viewer.loadState_, pages: viewer.docLength_ } : null })()`
const READY_EVERY_MS = 30
const READY_MS = 30_000
/** A printer that has said nothing for this long isn't going to. */
const PRINT_MS = 5 * 60_000

const NOT_READY = 'scTerra couldn’t get those pages ready, so nothing was printed.'

/** Waits until the viewer has the whole document. Printed before that, it's one blank sheet. */
async function ready(contents: WebContents, pages: number, bytes: number): Promise<boolean> {
  const until = Date.now() + READY_MS + bytes / 2000
  while (Date.now() < until && !contents.isDestroyed()) {
    const viewer = contents.mainFrame.framesInSubtree.find(({ url }) => url.startsWith('chrome-extension:'))
    const seen = (await viewer?.executeJavaScript(VIEWER_STATE).catch(() => null)) as { state?: string; pages?: number } | null | undefined
    if (seen?.state === 'success') return seen.pages === pages
    if (seen?.state === 'failed') return false
    await new Promise((resolve) => setTimeout(resolve, READY_EVERY_MS))
  }
  return false
}

const DUPLEX: Record<PrintSides, 'simplex' | 'longEdge' | 'shortEdge'> = { one: 'simplex', long: 'longEdge', short: 'shortEdge' }

/**
 * Prints the document itself, from a hidden window, through Chromium's own PDF engine. Printing
 * the viewer instead would print a web page: its zoom, its first page's shape for all of them, and
 * every page there is, as Electron pays no attention to `pageRanges` when no dialog is shown.
 */
async function sendToPrinter({ bytes, pages }: PrintDocument, title: string, choice?: PrintChoice): Promise<string | null> {
  const id = randomUUID()
  documents.set(id, bytes)
  const printer = new BrowserWindow({ show: false, webPreferences: { session: printSession(), sandbox: true, plugins: true } })
  try {
    // The last part of the address is what the print queue calls it.
    await printer.loadURL(`${ADDRESS}${id}/${encodeURIComponent(`${safeName(title)}.pdf`)}`)
    if (!(await ready(printer.webContents, pages, bytes.length))) return NOT_READY
    return await new Promise((resolve) => {
      const done = (success: boolean, reason: string) => resolve(success || /cancel/i.test(reason) ? null : `It didn’t print: ${reason || 'the printer refused it'}.`)
      if (!choice) return printer.webContents.print({ silent: false, printBackground: true }, done)
      setTimeout(() => resolve('The printer hasn’t answered. Check that it’s on, then look in its queue before trying again.'), PRINT_MS).unref()
      printer.webContents.print({ silent: true, deviceName: choice.destination, copies: choice.copies, collate: true, color: choice.color, printBackground: true, duplexMode: DUPLEX[choice.sides] }, done)
    })
  } finally {
    documents.delete(id)
    printer.destroy()
  }
}

/**
 * Prints what the dialog chose without showing the system's own box, or saves it as a PDF.
 * With no choice it falls back to the system dialog. Returns why it failed, or null.
 */
export async function printWith(contents: WebContents, window: BaseWindow, document: PrintDocument, choice?: PrintChoice): Promise<string | null> {
  const title = contents.getTitle()
  if (choice?.destination === 'pdf') {
    const result = await dialog.showSaveDialog(window as BrowserWindow, { defaultPath: `${safeName(title)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (!result.canceled && result.filePath) await writeFile(result.filePath, document.bytes)
    return null
  }
  if (choice && !(await listPrinters(contents)).some((printer) => printer.name === choice.destination)) return 'That printer isn’t available any more.'
  return sendToPrinter(document, title, choice)
}
