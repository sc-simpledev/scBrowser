import { describe, expect, it } from 'vitest'
import { markdownReport } from '@scbrowser/shared'
import { docxText, partText, pptxText, unzip, xlsxFile, xlsxText } from './officeFiles'
import { reportDocx, zip } from '../reports/reportDocx'
import { reportPptx } from '../reports/reportPptx'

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

  it('reads a workbook whose tags have a prefix, as programs on Microsoft’s own library write them', () => {
    const main = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    const book = zip([
      ['xl/workbook.xml', `<x:workbook ${main}><x:sheets><x:sheet name="Costs" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`],
      ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>'],
      ['xl/sharedStrings.xml', `<x:sst ${main}><x:si><x:t>Rent &lt;x:t&gt;</x:t></x:si></x:sst>`],
      ['xl/worksheets/sheet1.xml', `<x:worksheet ${main}><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1"><x:v>950</x:v></x:c></x:row></x:sheetData></x:worksheet>`]
    ])
    expect(xlsxText(book)).toBe('Sheet: Costs\nRent <x:t>\t950')
  })

  it('reads sheets and slides in the order they’re shown, and dates as dates', () => {
    const rels = (folder: string) => `<Relationships><Relationship Target="${folder}1.xml" Id="rId1"/><Relationship Id="rId2" Target="${folder}2.xml"/></Relationships>`
    const cell = (ref: string, attributes: string, value: string) => `<c r="${ref}" ${attributes}><v>${value}</v></c>`
    const book = zip([
      ['xl/workbook.xml', '<workbook><sheets><sheet name="Moved first" sheetId="2" r:id="rId2"/><sheet name="Made first" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', rels('worksheets/sheet')],
      ['xl/styles.xml', '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="d mmm yyyy h:mm"/><numFmt numFmtId="165" formatCode="[h]:mm"/><numFmt numFmtId="166" formatCode="0.0 &quot;days&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14" fontId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs></styleSheet>'],
      ['xl/sharedStrings.xml', '<sst><si/><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si></sst>'],
      ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Old</t></is></c></row></sheetData></worksheet>'],
      ['xl/worksheets/sheet2.xml', `<worksheet><sheetData><row r="1">${cell('A1', 's="1"', '46082')}${cell('B1', 's="2"', '46083.604166666664')}${cell('C1', 's="3"', '1.5')}${cell('D1', 's="4"', '2')}${cell('E1', 't="s"', '1')}${cell('F1', 't="b"', '1')}${cell('G1', 's="0"', '46082')}</row></sheetData></worksheet>`]
    ])
    expect(xlsxText(book)).toBe('Sheet: Moved first\n2026-03-01\t2026-03-02 14:30\t1.5\t2\t東京\tTRUE\t46082\n\nSheet: Made first\nOld')
    const slide = (words: string) => `<p:sld><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:sld>`
    const deck = zip([
      ['ppt/presentation.xml', '<p:presentation><p:sldIdLst><p:sldId id="257" r:id="rId2"/><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>'],
      ['ppt/_rels/presentation.xml.rels', rels('slides/slide')],
      ['ppt/slides/slide1.xml', slide('Made first')],
      ['ppt/slides/slide2.xml', slide('Moved first')]
    ])
    expect(pptxText(deck)).toBe('Slide 1\nMoved first\n\nSlide 2\nMade first')
  })

  it('cuts a cell at Excel’s limit, past which it calls the file damaged', () => {
    const sheet = unzip(xlsxFile([{ name: 'Long', rows: [['Text'], ['x'.repeat(40_000)]] }])).get('xl/worksheets/sheet1.xml')!.toString('utf8')
    expect(/x+(?=<\/t>)/.exec(sheet)![0]).toHaveLength(32_767)
  })

  it('refuses what isn’t a zip', () => {
    expect(() => unzip(Buffer.from('not a zip at all'))).toThrow()
  })
})
