import { describe, expect, it, vi } from 'vitest'

vi.mock('./pdfText', () => ({ parsePdf: async () => null }))

import { markdownReport } from '@scbrowser/shared'
import { documentText } from './documentText'
import { reportDocx } from '../reports/reportDocx'

const bytes = (text: string) => new Uint8Array(Buffer.from(text))

describe('documentText', () => {
  it('reads text, Word and RTF, and refuses what it can’t read', async () => {
    expect(await documentText('notes.md', bytes('﻿# Notes\nHello'))).toEqual({ text: '# Notes\nHello' })
    const docx = reportDocx(markdownReport('# Leave\n\nAnnual leave is 20 days.', 'Leave'))
    expect(await documentText('Policy.docx', new Uint8Array(docx))).toMatchObject({ text: expect.stringContaining('Annual leave is 20 days.') })
    expect(await documentText('a.rtf', bytes('{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}\\f0 Hello\\par World}'))).toMatchObject({ text: expect.stringContaining('Hello') })
    expect(await documentText('a.exe', bytes('MZ'))).toMatchObject({ error: expect.stringContaining('isn’t a kind of document') })
    expect(await documentText('a.txt', new Uint8Array([104, 0, 105]))).toMatchObject({ error: expect.stringContaining('isn’t text') })
    expect(await documentText('broken.docx', bytes('not a zip'))).toMatchObject({ error: expect.stringContaining('couldn’t be read') })
    expect(await documentText('scan.pdf', bytes('%PDF'), async () => '')).toMatchObject({ error: expect.stringContaining('may be a scan') })
    expect(await documentText('empty.txt', bytes('   '))).toMatchObject({ error: expect.stringContaining('is empty') })
  })

  it('reads text files as Excel on Windows saves them, not only UTF-8', async () => {
    const latin = Uint8Array.from('Café,£4.50', (letter) => letter.charCodeAt(0))
    expect(await documentText('sheet.csv', latin)).toEqual({ text: 'Café,£4.50' })
    expect(await documentText('sheet.csv', Uint8Array.from([0xff, 0xfe, ...Buffer.from('Café,£4.50', 'utf16le')]))).toEqual({ text: 'Café,£4.50' })
    // UTF-8 with one damaged letter is still UTF-8.
    expect(await documentText('notes.txt', Uint8Array.from([...bytes('Zürich '), 0xc3]))).toEqual({ text: 'Zürich \uFFFD' })
  })

  it('reads RTF in any language, without its font and colour tables', async () => {
    // As WordPad and LibreOffice write it: \uN with a ? for older readers, and code-page bytes.
    const wordpad = String.raw`{\rtf1\ansi\ansicpg1251\deff0{\fonttbl{\f0\fnil\fcharset204 Calibri;}}{\colortbl ;\red0\green0\blue0;}{\*\generator Riched20 10.0;}\viewkind4\uc1\pard\f0\fs22\lang1049 \u1055?\u1088?\u1080?\u1074?\u1077?\u1090? \'ec\'e8\'f0\par}`
    expect(await documentText('letter.rtf', bytes(wordpad))).toEqual({ text: 'Привет мир' })
    // As TextEdit writes it: no fallback letters after \uN.
    const textEdit = String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2761\uc0{\fonttbl\f0\fswiss Helvetica;}\f0 \u26085 \u26412  and caf\'e9}`
    expect(await documentText('note.rtf', bytes(textEdit))).toEqual({ text: '日本 and café' })
  })

  it('keeps RTF’s tabs, table cells, typed punctuation and braces', async () => {
    // Its own line breaks can come in the middle of a word.
    const word = String.raw`{\rtf1\ansi\pard A set \{1, 2\} in C:\\temp\\notes, \ldblquote don\rquote t\rdblquote  lo` + '\r\nse it\\par\r\nName\\tab Age\\line Next\\par\r\n\\trowd Item\\cell Cost\\cell\\row}'
    expect(await documentText('a.rtf', bytes(word))).toEqual({ text: 'A set {1, 2} in C:\\temp\\notes, “don’t” lose it\nName\tAge\nNext\nItem\tCost' })
  })
})
