import { describe, expect, it } from 'vitest'
import { markdownReport } from '@scbrowser/shared'
import { docxText, partText, pptxText, unzip, xlsxFile, xlsxText } from './officeFiles'
import { reportDocx } from '../reportDocx'
import { reportPptx } from '../reportPptx'

describe('Office files', () => {
  it('reads back the Word and PowerPoint files it makes', () => {
    const report = markdownReport('# Plan\n\nA short plan.\n\n## Monday\n\n- Write the brief\n\n## Tuesday\n\n| Who | What |\n| --- | --- |\n| Sam | Slides |', 'Plan')
    const word = docxText(reportDocx(report))
    expect(word).toContain('Plan')
    expect(word).toContain('Write the brief')
    expect(word).toContain('Sam')
    const slides = pptxText(reportPptx(report))
    expect(slides).toContain('Monday')
    expect(slides.indexOf('Monday')).toBeLessThan(slides.indexOf('Tuesday'))
  })

  it('makes spreadsheets with real numbers, one sheet per table', () => {
    const book = xlsxFile([
      { name: 'March', rows: [['Shop', 'Amount', 'Share'], ['Coles', '1,234.50', '12%'], ['Postcode', '0800', '']] },
      { name: 'April: <draft>', rows: [['Shop'], ['Aldi & Co']] }
    ])
    const parts = unzip(book)
    expect([...parts.keys()]).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']))
    const sheet = parts.get('xl/worksheets/sheet1.xml')!.toString('utf8')
    expect(sheet).toContain('<v>1234.5</v>')
    expect(sheet).toContain('<v>0.12</v>')
    // A leading zero stays as written.
    expect(sheet).toContain('0800')
    expect(sheet).not.toContain('<v>800</v>')
    const workbook = parts.get('xl/workbook.xml')!.toString('utf8')
    // Sheet names can't hold : or < >, and are escaped.
    expect(workbook).not.toMatch(/name="April: <draft>"/)
    const text = xlsxText(book)
    expect(text).toContain('Coles')
    expect(text).toContain('Aldi & Co')
  })

  it('takes only the words of a document, not deleted text or field codes', () => {
    const xml = '<w:body><w:p><w:r><w:t>Kept</w:t></w:r><w:del><w:r><w:delText>Gone</w:delText></w:r></w:del><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:tab/><w:t xml:space="preserve"> words &amp; more</w:t></w:r></w:p></w:body>'
    const text = partText(xml, 'w:p', 'w:t')
    expect(text).toContain('Kept')
    expect(text).toContain('words & more')
    expect(text).not.toContain('Gone')
    expect(text).not.toContain('PAGE')
  })

  it('refuses what isn’t a zip', () => {
    expect(() => unzip(Buffer.from('not a zip at all'))).toThrow()
  })
})
