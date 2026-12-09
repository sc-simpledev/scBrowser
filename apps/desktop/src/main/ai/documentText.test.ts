import { describe, expect, it, vi } from 'vitest'

vi.mock('./pdfText', () => ({ parsePdf: async () => null }))

import { markdownReport } from '@scbrowser/shared'
import { documentText } from './documentText'
import { reportDocx } from '../reportDocx'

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
})
