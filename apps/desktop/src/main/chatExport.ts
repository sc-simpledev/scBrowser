import { app, dialog, type BaseWindow, type BrowserWindow } from 'electron'
import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { themeValues } from '@scbrowser/ui/standalone'
import { chatFileName, chatMarkdown, noteFileName, type SavedTurn } from '@scbrowser/shared'
import { renderPdf } from './reports/reportExport'

/** Asks where, then writes the conversation as Markdown. True once it's saved. */
export async function saveChatMarkdown(window: BaseWindow, turns: SavedTurn[], folder: string): Promise<boolean> {
  if (!turns.some((turn) => turn.content.trim())) return false
  const result = await dialog.showSaveDialog(window as BrowserWindow, {
    title: 'Save chat',
    defaultPath: join(folder || app.getPath('downloads'), chatFileName(turns)),
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  })
  if (result.canceled || !result.filePath) return false
  await writeFile(result.filePath, chatMarkdown(turns, new Date()), 'utf8')
  return true
}

/**
 * An answer as a Markdown note: straight into the notes folder when there is one (never over a
 * note already there), or wherever the person picks. The path, or null if they cancelled.
 */
export async function saveNote(window: BaseWindow, markdown: string, title: string, folder: string): Promise<string | null> {
  const name = noteFileName(title, new Date())
  if (folder) {
    await mkdir(folder, { recursive: true })
    let path = join(folder, name)
    for (let n = 2; await access(path).then(() => true, () => false); n++) path = join(folder, name.replace(/\.md$/, ` (${n}).md`))
    await writeFile(path, markdown, { encoding: 'utf8', flag: 'wx' })
    return path
  }
  const result = await dialog.showSaveDialog(window as BrowserWindow, {
    title: 'Save as a note',
    defaultPath: join(app.getPath('documents'), name),
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  })
  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, markdown, 'utf8')
  return result.filePath
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * How a chat or artifact looks on paper: scStudios' light values whatever the theme, in the system's
 * type (the page's policy lets no font in), with code that wraps and a line under each row of a table.
 */
const PRINT_CSS = `
  @page { size: A4; }
  :root { ${themeValues('light')} --corner: 0 6pt 6pt 6pt; }
  body { font: 11pt/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--sc-ink); margin: 0; overflow-wrap: break-word; }
  h1, h2, h3 { font-weight: 600; letter-spacing: -0.02em; line-height: 1.2; break-after: avoid; }
  h1 { font-size: 20pt; margin: 0 0 12pt; } h2 { font-size: 14pt; margin: 18pt 0 6pt; } h3 { font-size: 12pt; margin: 14pt 0 4pt; }
  p, ul, ol, table, pre, blockquote { margin: 0 0 8pt; }
  a { color: var(--sc-accent-ink); }
  code { font: 9.5pt/1.45 ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; background: var(--sc-panel); padding: 0 2pt; border-radius: 0 3pt 3pt 3pt; }
  pre { background: var(--sc-panel); border-radius: var(--corner); padding: 9pt; white-space: pre-wrap; word-break: break-word; }
  pre code { background: none; padding: 0; }
  blockquote { background: var(--sc-panel); border-radius: var(--corner); padding: 8pt 10pt; color: var(--sc-ink-nav); }
  blockquote > :last-child { margin-bottom: 0; }
  table { border-collapse: collapse; width: 100%; } th, td { border-bottom: 1px solid var(--sc-track); padding: 4pt 6pt; text-align: left; vertical-align: top; max-width: 18ch; } tr:has(> :nth-child(7)) > * { overflow-wrap: anywhere; } th { font-weight: 600; }
  hr { border: 0; border-top: 1px solid var(--sc-track); margin: 14pt 0; }
  img { max-width: 100%; }
`

/** The page laid out to print: its own words only, with no script and nothing fetched from anywhere. */
export function printPage(body: string, title: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`
}

/** A safe file name from a title, with .pdf. */
export function pdfFileName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Chat'
  return `${base}.pdf`
}

/** Asks where, then lays the page out and saves it as a PDF (1.1.7). True once it's saved. */
export async function savePdf(window: BaseWindow, body: string, title: string, folder: string): Promise<boolean> {
  if (!body.trim()) return false
  const result = await dialog.showSaveDialog(window as BrowserWindow, {
    title: 'Save as PDF',
    defaultPath: join(folder || app.getPath('downloads'), pdfFileName(title)),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  })
  if (result.canceled || !result.filePath) return false
  await writeFile(result.filePath, await renderPdf(printPage(body, title), title))
  return true
}
