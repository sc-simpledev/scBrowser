import { inflateRawSync } from 'node:zlib'
import { cellNumber, type SheetTable } from '@scbrowser/shared'
import { xml, zip } from '../reports/reportDocx'

/**
 * Word, Excel and PowerPoint files, read as text and (Excel) written, for the chat's folder tools.
 * They're zip files of XML: read with Node's own inflate, written with the zip writer reports use,
 * so no library comes along for them.
 */

/** Past these, a file is more than a document and isn't unpacked. */
const MAX_ENTRIES = 4000
const MAX_UNPACKED = 64 * 1024 * 1024

/** The files inside a zip, by name, from its central directory. Only those `wanted` says are unpacked. */
export function unzip(data: Buffer, wanted: (name: string) => boolean = () => true): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  // The end record sits in the last 64 KB, after any comment.
  let end = -1
  for (let at = data.length - 22; at >= Math.max(0, data.length - 65_557); at--) {
    if (data.readUInt32LE(at) === 0x06054b50) {
      end = at
      break
    }
  }
  if (end === -1) throw new Error('Not a zip file.')
  const count = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  if (count > MAX_ENTRIES) throw new Error('Too many parts to read.')
  let unpacked = 0
  for (let index = 0; index < count; index++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip file is damaged.')
    const method = data.readUInt16LE(at + 10)
    const packedSize = data.readUInt32LE(at + 20)
    const size = data.readUInt32LE(at + 24)
    const nameLength = data.readUInt16LE(at + 28)
    const extraLength = data.readUInt16LE(at + 30)
    const commentLength = data.readUInt16LE(at + 32)
    const local = data.readUInt32LE(at + 42)
    const name = data.subarray(at + 46, at + 46 + nameLength).toString('utf8')
    at += 46 + nameLength + extraLength + commentLength
    if (!wanted(name) || name.endsWith('/')) continue
    unpacked += size
    if (unpacked > MAX_UNPACKED) throw new Error('The file unpacks to more than can be read.')
    if (local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) throw new Error('The zip file is damaged.')
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
    const packed = data.subarray(start, start + packedSize)
    if (method === 0) files.set(name, Buffer.from(packed))
    else if (method === 8) files.set(name, inflateRawSync(packed, { maxOutputLength: Math.max(size, 1) }))
  }
  return files
}

const unescape = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&')

/**
 * The words in one part of a document: only its text runs (not deleted text or field codes), with
 * paragraphs, tabs and breaks as they show.
 */
export function partText(source: string, paragraph: string, text: string): string {
  const prefix = text.split(':')[0]
  const pieces = new RegExp(`<${text}(?: [^>]*)?>([\\s\\S]*?)</${text}>|<${text}(?: [^>]*)?/>|<${prefix}:tab/>|<${prefix}:br(?: [^>]*)?/>|</${paragraph}>`, 'g')
  let out = ''
  for (const match of source.matchAll(pieces)) {
    if (match[1] !== undefined) out += unescape(match[1])
    else if (match[0].includes(':tab')) out += '\t'
    else if (match[0].includes(':br') || match[0].startsWith('</')) out += '\n'
  }
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function docxText(data: Buffer): string {
  const document = unzip(data, (name) => name === 'word/document.xml').get('word/document.xml')
  if (!document) throw new Error('No document inside: it may not be a Word file.')
  return partText(document.toString('utf8'), 'w:p', 'w:t')
}

const attribute = (tag: string, name: string) => {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
  return value === undefined ? undefined : unescape(value)
}

const fileNumber = (name: string) => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0)

/**
 * A workbook's sheets or a deck's slides in the order they're shown, with the tag that lists each. The
 * files' numbers say only the order they were made in, which moving one doesn't change.
 */
function inShownOrder(parts: Map<string, Buffer>, folder: 'xl' | 'ppt', list: string, listed: RegExp, wanted: RegExp): { part: string; tag: string }[] {
  const links = new Map([...(parts.get(`${folder}/_rels/${list}.rels`)?.toString('utf8') ?? '').matchAll(/<Relationship\s[^>]*>/g)].map(([tag]) => [attribute(tag, 'Id'), attribute(tag, 'Target') ?? '']))
  const shown = [...(parts.get(`${folder}/${list}`)?.toString('utf8') ?? '').matchAll(listed)].flatMap(([tag]) => {
    const target = links.get(attribute(tag, 'r:id'))
    const part = target && parts.get(target.startsWith('/') ? target.slice(1) : `${folder}/${target}`)
    return part ? [{ part: part.toString('utf8'), tag }] : []
  })
  if (shown.length > 0) return shown
  return [...parts.entries()]
    .filter(([name]) => wanted.test(name))
    .sort(([a], [b]) => fileNumber(a) - fileNumber(b))
    .map(([, part]) => ({ part: part.toString('utf8'), tag: '' }))
}

const SLIDE = /^ppt\/slides\/[^/]+\.xml$/

export function pptxText(data: Buffer): string {
  const parts = unzip(data, (name) => SLIDE.test(name) || name === 'ppt/presentation.xml' || name === 'ppt/_rels/presentation.xml.rels')
  const slides = inShownOrder(parts, 'ppt', 'presentation.xml', /<p:sldId\s[^>]*>/g, SLIDE)
  if (!slides.length) throw new Error('No slides inside: it may not be a PowerPoint file.')
  return slides.map(({ part }, index) => `Slide ${index + 1}\n${partText(part, 'a:p', 'a:t')}`).join('\n\n')
}

/** A column's letters from its number, 0 → A. */
const column = (index: number): string => (index < 26 ? String.fromCharCode(65 + index) : column(Math.floor(index / 26) - 1) + column(index % 26))
const columnIndex = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1

const SHEET = /^xl\/worksheets\/[^/]+\.xml$/

/** Excel's own numbers for the formats that show a date or a time. */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 47])

/** Which cell styles show a number as a date or a time. A length of time ([h]:mm) stays a number. */
function dateStyles(styles: string): boolean[] {
  const named = new Map([...styles.matchAll(/<numFmt\s[^>]*>/g)].map(([tag]) => [attribute(tag, 'numFmtId'), attribute(tag, 'formatCode') ?? '']))
  const isDate = (id = '0') => {
    const code = named.get(id)
    if (code === undefined) return DATE_FORMATS.has(Number(id))
    return !/\[[hms]+\]/i.test(code) && /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\.|_.|General/g, ''))
  }
  return [...(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '').matchAll(/<xf\b[^>]*>/g)].map(([tag]) => isDate(attribute(tag, 'numFmtId')))
}

/** A date as Excel keeps it, days since 30 December 1899, as 2026-03-01, 2026-03-01 14:30 or 14:30. */
function shownDate(days: number, from1904: boolean): string {
  const shown = new Date(Date.UTC(1899, 11, 30) + Math.round((days + (from1904 ? 1462 : 0)) * 86_400) * 1000)
  if (Number.isNaN(shown.getTime())) return String(days)
  const [day, time] = shown.toISOString().slice(0, 19).split('T') as [string, string]
  const clock = time.endsWith(':00') ? time.slice(0, 5) : time
  return days < 1 ? clock : Number.isInteger(days) ? day : `${day} ${clock}`
}

/** The words of a cell or a shared string, without the readings Japanese ones carry beside them. */
const stringText = (source: string) => unescape([...source.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((text) => text[1]).join(''))

/** A part of a workbook with its tags plain: programs on Microsoft's own library write `<x:row>` for `<row>`. */
function plainTags(part: Buffer): Buffer {
  const text = part.toString('utf8')
  const prefix = /\sxmlns:(\w+)="[^"]*\/spreadsheetml\/[^"]*main"/.exec(text)?.[1]
  return prefix ? Buffer.from(text.replace(new RegExp(`<(/?)${prefix}:`, 'g'), '<$1')) : part
}

/** Each sheet as lines of tab-separated cells, the way the values show (formulas read as their last result). */
export function xlsxText(data: Buffer): string {
  const found = unzip(data, (name) => ['xl/sharedStrings.xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml'].includes(name) || SHEET.test(name))
  const parts = new Map([...found].map(([name, part]) => [name, plainTags(part)]))
  const shared = [...(parts.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((match) => stringText(match[1] ?? ''))
  const dates = dateStyles(parts.get('xl/styles.xml')?.toString('utf8') ?? '')
  const from1904 = /<workbookPr\s[^>]*date1904="(1|true)"/.test(parts.get('xl/workbook.xml')?.toString('utf8') ?? '')
  const sheets = inShownOrder(parts, 'xl', 'workbook.xml', /<sheet\s[^>]*>/g, SHEET)
  if (!sheets.length) throw new Error('No sheets inside: it may not be an Excel file.')
  return sheets
    .map(({ part, tag }, index) => {
      const rows = [...part.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
        const cells: string[] = []
        for (const cell of row[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const ref = /r="([A-Z]+)\d+"/.exec(cell[1]!)?.[1]
          const type = /t="(\w+)"/.exec(cell[1]!)?.[1]
          const inner = cell[2] ?? ''
          const value = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? ''
          const isDate = (type === undefined || type === 'n') && value !== '' && dates[Number(/(?:^|\s)s="(\d+)"/.exec(cell[1]!)?.[1] ?? -1)]
          const text =
            type === 's' ? (shared[Number(value)] ?? '') : type === 'inlineStr' ? stringText(inner) : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : isDate ? shownDate(Number(value), from1904) : unescape(value)
          cells[ref ? columnIndex(ref) : cells.length] = text
        }
        return Array.from(cells, (cell) => cell ?? '').join('\t')
      })
      return `Sheet: ${attribute(tag, 'name') ?? `Sheet ${index + 1}`}\n${rows.join('\n')}`
    })
    .join('\n\n')
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** Excel calls a file with a longer cell damaged. */
const MAX_CELL = 32_767

/** A sheet name as Excel allows it: no []:*?/\, at most 31 characters, and each one different. */
function sheetNames(tables: SheetTable[]): string[] {
  const used = new Set<string>()
  return tables.map((table, index) => {
    const base = table.name.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || `Sheet ${index + 1}`
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`
    used.add(name.toLowerCase())
    return name
  })
}

/**
 * An Excel workbook, one sheet per table: the first row bold and kept in view, plain numbers as
 * numbers, columns as wide as what's in them.
 */
export function xlsxFile(tables: SheetTable[]): Buffer {
  if (!tables.length) throw new Error('There are no rows to put in a spreadsheet.')
  const names = sheetNames(tables)
  const sheet = (rows: string[][]) => {
    const widths = rows.reduce<number[]>((max, row) => row.map((cell, index) => Math.max(max[index] ?? 0, Math.min(60, cell.length))), [])
    const cols = widths.length ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${Math.max(8, width + 2)}" customWidth="1"/>`).join('')}</cols>` : ''
    const body = rows
      .map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
        const ref = `${column(c)}${r + 1}`
        const style = r === 0 ? ' s="1"' : ''
        const number = r === 0 ? null : cellNumber(cell)
        return number === null ? `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(cell.slice(0, MAX_CELL))}</t></is></c>` : `<c r="${ref}"${cell.trim().endsWith('%') ? ' s="2"' : style}><v>${number}</v></c>`
      }).join('')}</row>`)
      .join('')
    return `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`
  }
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tables.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tables.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${tables.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="10" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ...tables.map((table, index): [string, string] => [`xl/worksheets/sheet${index + 1}.xml`, sheet(table.rows)])
  ])
}

/**
 * A text file's words, or null when it isn't text. Excel on Windows saves CSV in Windows' Western
 * letters, and "Unicode text" as UTF-16: read as UTF-8, every é and £ in the first was lost.
 */
export function plainText(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  if (bytes.subarray(0, 8000).includes(0)) return null
  const text = new TextDecoder().decode(bytes)
  // Some of its other letters do read as UTF-8, so it's that with a damaged spot, not another encoding.
  return text.includes('\uFFFD') && !/[^\0-\x7F\uFFFD]/.test(text) ? new TextDecoder('windows-1252').decode(bytes) : text
}
