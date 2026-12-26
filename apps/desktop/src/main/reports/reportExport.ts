import { BrowserWindow, dialog, type BaseWindow } from 'electron'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REPORT_FORMATS, toReport, type ReportFormat } from '@scbrowser/shared'
import { reportDocx } from './reportDocx'
import { speakerNotes } from './reportNotes'
import { reportPptx } from './reportPptx'

/** The person's AI, for extras like speaker notes. */
export type Complete = (system: string, user: string) => Promise<string>

const MAX_SIZE = 8_000_000

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Lays the report out in a hidden window with scripts off. Its page already blocks scripts and network requests. */
export async function renderPdf(html: string, title: string): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), 'scterra-report-'))
  const printer = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, partition: 'scterra-report-export' } })
  try {
    const page = join(folder, 'report.html')
    await writeFile(page, html, { mode: 0o600 })
    await printer.loadFile(page)
    // Drawn outside the page, so it can't use the page's values: scStudios' quieter ink, by hand.
    const small = 'font: 9px system-ui, sans-serif; color: #56625f; box-sizing: border-box; width: 100%; padding: 0 0.75in; display: flex; justify-content: space-between; gap: 16px;'
    return await printer.webContents.printToPDF({
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="${small}"><span style="overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">${escapeHtml(title)}</span><span style="flex: none;"><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      margins: { top: 0.7, bottom: 0.7, left: 0.75, right: 0.75 }
    })
  } finally {
    printer.destroy()
    await rm(folder, { recursive: true, force: true })
  }
}

/** Rebuilt from the report's blocks here, so only known blocks of plain text reach the document. */
async function renderStructured(content: string, format: 'docx' | 'pptx', complete?: Complete): Promise<Buffer> {
  const report = toReport(content)
  if (!report) throw new Error('Invalid report')
  // Sources come from the app rather than the model, so they're read back separately and checked.
  const sources = readSources(content)
  const full = sources.length ? { ...report, sources } : report
  if (format === 'docx') return reportDocx(full)
  const notes = complete && wantsNotes(content) ? await speakerNotes(full, complete) : undefined
  return reportPptx(full, notes)
}

function wantsNotes(content: string): boolean {
  try {
    return (JSON.parse(content) as { speakerNotes?: unknown }).speakerNotes === true
  } catch {
    return false
  }
}

function readSources(content: string): { n: number; title: string; url: string }[] {
  try {
    const value = (JSON.parse(content) as { sources?: unknown }).sources
    if (!Array.isArray(value)) return []
    return value.slice(0, 50).flatMap((source) => {
      const { n, title, url } = (source ?? {}) as Record<string, unknown>
      return typeof n === 'number' && typeof url === 'string' && /^https?:/i.test(url) ? [{ n, title: typeof title === 'string' ? title.slice(0, 300) : '', url: url.slice(0, 2000) }] : []
    })
  } catch {
    return []
  }
}

/** A safe file name from a report's title. Marks stay with their letters: Hindi's and Thai's vowels are marks. */
export const reportFileName = (title: string) => title.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim() || 'Report'

/** Asks where to save, then writes the report. `content` is HTML for PDF and HTML, Markdown for Markdown, and the report's JSON for Word and PowerPoint. */
export async function saveReport(window: BaseWindow, name: string, format: ReportFormat, content: string, complete?: Complete): Promise<boolean> {
  const title = reportFileName(name)
  const { extension, label } = REPORT_FORMATS[format]
  const result = await dialog.showSaveDialog(window as BrowserWindow, {
    defaultPath: `${title}.${extension}`,
    filters: [{ name: label, extensions: [extension] }]
  })
  if (result.canceled || !result.filePath) return false
  await writeFile(result.filePath, format === 'pdf' ? await renderPdf(content, title) : format === 'docx' || format === 'pptx' ? await renderStructured(content, format, complete) : content)
  return true
}

export const isReportSave = (args: unknown[]): args is [string, ReportFormat, string] =>
  args.length === 3 &&
  typeof args[0] === 'string' &&
  args[0].length <= 200 &&
  typeof args[1] === 'string' &&
  Object.hasOwn(REPORT_FORMATS, args[1]) &&
  typeof args[2] === 'string' &&
  args[2].length <= MAX_SIZE
