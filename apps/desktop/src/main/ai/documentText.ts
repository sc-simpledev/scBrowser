import { extname } from 'node:path'
import { isDocumentName } from '@scbrowser/shared'
import { docxText, plainText, pptxText, xlsxText } from './officeFiles'
import { parsePdf } from './pdfText'

/** Groups that hold no words: fonts, colours, styles, the document's details, pictures and \* parts. */
const RTF_SKIPPED = /^\{\\(\*|fonttbl|colortbl|stylesheet|info|pict|listtable|listoverridetable|rsidtbl|themedata|latentstyles|datastore)/
/** The code pages RTF names by number whose decoders go by another name. */
const RTF_PAGES: Record<string, string> = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' }

/** The marks that stand for something seen: breaks, cells and typed punctuation. */
const RTF_WORDS: Record<string, string> = {
  par: '\n', line: '\n', row: '\n', sect: '\n', page: '\n', tab: '\t', cell: '\t', nestcell: '\t', nestrow: '\n',
  emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•', emspace: ' ', enspace: ' '
}
/** Letters no document has, to stand for `\\`, `{` and `}` meanwhile. */
const RTF_KEPT = 0xe000

/** A decoder for the code page, or Windows' Western one for a page it doesn't know. */
function rtfDecoder(label: string) {
  try {
    return new TextDecoder(label)
  } catch {
    return new TextDecoder('windows-1252')
  }
}

function dropRtfGroups(source: string): string {
  let out = ''
  for (let at = 0; at < source.length; ) {
    if (source[at] !== '{' || !RTF_SKIPPED.test(source.slice(at, at + 24))) {
      out += source[at++]
      continue
    }
    for (let depth = 0; at < source.length; at++) {
      if (source[at] === '\\') at++
      else if (source[at] === '{') depth++
      else if (source[at] === '}' && --depth === 0) break
    }
    at++
  }
  return out
}

/**
 * RTF's own marks, left out so the words read plainly. Letters outside its code page come as \uN
 * (followed by a stand-in for older readers, unless \uc0 says there's none), the rest as \'xx bytes
 * in the code page \ansicpg names.
 */
function rtfText(source: string): string {
  const page = /\\ansicpg(\d+)/.exec(source)?.[1] ?? '1252'
  const decoder = rtfDecoder(RTF_PAGES[page] ?? `windows-${page}`)
  const unicode = /\\uc0(?![0-9])/.test(source) ? /\\u(-?\d+) ?/g : /\\u(-?\d+) ?(?:\\'[0-9a-f]{2}|[^\\{}])?/gi
  return dropRtfGroups(source)
    // Braces and backslashes that are text, set aside while the marks go.
    .replace(/\\([\\{}])/g, (_, mark: string) => String.fromCharCode(RTF_KEPT + '\\{}'.indexOf(mark)))
    .replace(/\\\r?\n/g, '\\par ')
    // The file's own line breaks can fall in the middle of a word, and mean nothing but the end of a mark.
    .replace(/(\\[a-z]+-?\d*)[\r\n]+/gi, '$1 ')
    .replace(/[\r\n]+/g, '')
    .replace(/\\([a-z]+)(?![a-z\d-]) ?/g, (whole, word: string) => (Object.hasOwn(RTF_WORDS, word) ? RTF_WORDS[word]! : whole))
    .replace(/\\~/g, '\u00a0')
    .replace(/\\_/g, '-')
    .replace(unicode, (_, code: string) => String.fromCharCode((Number(code) + 65536) % 65536))
    .replace(/(?:\\'[0-9a-f]{2})+/gi, (bytes) => decoder.decode(Uint8Array.from(bytes.split("\\'").filter(Boolean), (hex) => parseInt(hex, 16))))
    .replace(/\\[a-z]+-?\d* ?|\\[^a-z]/gi, '')
    .replace(/[{}]/g, '')
    .replace(/[\ue000-\ue002]/g, (mark) => '\\{}'[mark.charCodeAt(0) - RTF_KEPT]!)
    .trim()
}

/**
 * The text of a document attached to a message, read in the main process: PDFs in their own
 * process, Office files from their zip, anything else as text. Errors are words to show.
 */
export async function documentText(name: string, bytes: Uint8Array, readPdf: (data: Uint8Array) => Promise<string | null> = async (data) => (await parsePdf(data))?.text ?? null): Promise<{ text: string } | { error: string }> {
  if (!isDocumentName(name)) return { error: `${name} isn’t a kind of document that can be read here. PDF, Word, Excel, PowerPoint and text files can.` }
  const extension = extname(name).toLowerCase()
  try {
    let text: string
    if (extension === '.pdf') text = (await readPdf(bytes)) ?? ''
    else if (extension === '.docx') text = docxText(Buffer.from(bytes))
    else if (extension === '.pptx') text = pptxText(Buffer.from(bytes))
    else if (extension === '.xlsx') text = xlsxText(Buffer.from(bytes))
    else {
      const plain = plainText(bytes)
      if (plain === null) return { error: `${name} isn’t text, so it can’t be read.` }
      text = plain
      if (extension === '.rtf') text = rtfText(text)
    }
    if (!text.trim()) return { error: extension === '.pdf' ? `${name} has no text to read: it may be a scan. Open it in scTerra and use Read text in the PDF viewer, or send its pages as photos.` : `${name} is empty.` }
    return { text: text.trim() }
  } catch {
    return { error: `${name} couldn’t be read. It may be damaged, or protected with a password.` }
  }
}
