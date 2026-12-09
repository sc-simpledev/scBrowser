import { extname } from 'node:path'
import { isDocumentName } from '@scbrowser/shared'
import { docxText, pptxText, xlsxText } from './officeFiles'
import { parsePdf } from './pdfText'

/** RTF's own marks, left out so the words read plainly. */
const rtfText = (source: string) =>
  source
    .replace(/\\par[d]?/g, '\n')
    .replace(/\{\\\*[^{}]*\}/g, '')
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .trim()

/**
 * The text of a document attached to a message, read in the main process: PDFs in their own
 * process, Office files from their zip, anything else as UTF-8 text. Errors are words to show.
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
      if (bytes.subarray(0, 8000).includes(0)) return { error: `${name} isn’t text, so it can’t be read.` }
      text = Buffer.from(bytes).toString('utf8').replace(/^﻿/, '')
      if (extension === '.rtf') text = rtfText(text)
    }
    if (!text.trim()) return { error: extension === '.pdf' ? `${name} has no text to read: it may be a scan. Open it in scTerra and use Read text in the PDF viewer, or send its pages as photos.` : `${name} is empty.` }
    return { text: text.trim() }
  } catch {
    return { error: `${name} couldn’t be read. It may be damaged, or protected with a password.` }
  }
}
