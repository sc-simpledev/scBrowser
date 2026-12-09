import { describe, expect, it } from 'vitest'
import { addChange, cellNumber, coworkPath, csvRows, isCoworkOutputs, markdownReport, runsWhenOpened, sheetTables, type CoworkOutputs } from './cowork'

describe('coworkPath', () => {
  it('keeps paths inside the folder, with forward slashes', () => {
    expect(coworkPath('Notes/plan.md')).toBe('Notes/plan.md')
    expect(coworkPath('./Notes//plan.md')).toBe('Notes/plan.md')
    expect(coworkPath('Notes\\plan.md')).toBe('Notes/plan.md')
    expect(coworkPath('/Notes/plan.md')).toBe('Notes/plan.md')
    expect(coworkPath('Notes/old/../plan.md')).toBe('Notes/plan.md')
    expect(coworkPath('')).toBe('')
    expect(coworkPath('.')).toBe('')
  })

  it('refuses anything that climbs out or that Windows reads its own way', () => {
    expect(coworkPath('../secret.txt')).toBeNull()
    expect(coworkPath('Notes/../../secret.txt')).toBeNull()
    expect(coworkPath('C:/Windows/win.ini')).toBeNull()
    expect(coworkPath('name.')).toBeNull()
    expect(coworkPath('a\u0000b')).toBeNull()
    expect(coworkPath('what?.txt')).toBeNull()
    expect(coworkPath(42)).toBeNull()
    expect(coworkPath('x'.repeat(2000))).toBeNull()
  })
})

describe('runsWhenOpened', () => {
  it('knows programs and scripts from documents', () => {
    for (const name of ['setup.exe', 'run.sh', 'a.PS1', 'x.desktop', 'tool.py', 'App.AppImage', 'link.lnk']) expect(runsWhenOpened(name)).toBe(true)
    for (const name of ['notes.md', 'Expenses.xlsx', 'Summary.docx', 'data.csv', 'photo.jpg', 'page.html']) expect(runsWhenOpened(name)).toBe(false)
  })

  it('knows text files that start a program, add-ins with macros and app installers too', () => {
    for (const name of ['Start.terminal', 'open.fileloc', 'site.webloc', 'go.inetloc', 'app.jnlp', 'work.rdp', 'x.sct', 'x.wsc', 'Tools.xlam', 'Letter.dotm', 'Show.ppsm', 'App.msix', 'App.appx', 'get.appinstaller', 'fix.diagcab', 'Search.searchConnector-ms', 'pin.website', 'q.iqy', 'sheet.slk', 'app.flatpakref', 'wifi.mobileconfig']) {
      expect(runsWhenOpened(name), name).toBe(true)
    }
  })
})

describe('addChange', () => {
  it('lists a file once, as what it is now', () => {
    let files = addChange([], { path: 'a.md', kind: 'created' })
    files = addChange(files, { path: 'a.md', kind: 'changed' })
    expect(files).toEqual([{ path: 'a.md', kind: 'created' }])
    files = addChange(files, { path: 'b.md', kind: 'moved', from: 'a.md' })
    expect(files).toEqual([{ path: 'b.md', kind: 'created' }])
    expect(addChange(files, { path: 'b.md', kind: 'deleted' })).toEqual([])
  })

  it('keeps where a file moved from, across moves', () => {
    let files = addChange([], { path: 'b.md', kind: 'moved', from: 'a.md' })
    files = addChange(files, { path: 'c.md', kind: 'moved', from: 'b.md' })
    expect(files).toEqual([{ path: 'c.md', kind: 'moved', from: 'a.md' }])
  })
})

describe('isCoworkOutputs', () => {
  const good: CoworkOutputs = { folder: { name: 'Receipts', path: '/home/me/Receipts' }, undoId: 'abc-123', files: [{ path: 'Expenses.xlsx', kind: 'created' }] }
  it('takes what a reply saved', () => {
    expect(isCoworkOutputs(good)).toBe(true)
    expect(isCoworkOutputs({ ...good, undone: true })).toBe(true)
  })
  it('refuses anything else, kinds from the prototype too', () => {
    expect(isCoworkOutputs({ ...good, undoId: '../x' })).toBe(false)
    expect(isCoworkOutputs({ ...good, files: [{ path: 'a', kind: 'constructor' }] })).toBe(false)
    expect(isCoworkOutputs({ ...good, files: [{ path: 'a', kind: 'toString' }] })).toBe(false)
    expect(isCoworkOutputs({ ...good, folder: null })).toBe(false)
    expect(isCoworkOutputs(null)).toBe(false)
  })
})

describe('markdownReport', () => {
  it('reads headings, lists, tables and the summary', () => {
    const report = markdownReport('# Trip\n\nThree days in Hobart.\n\n## Day one\n\n- **Salamanca** market\n- MONA\n\n| Day | Cost |\n| --- | --- |\n| 1 | 120 |', 'Untitled')
    expect(report.title).toBe('Trip')
    expect(report.summary).toBe('Three days in Hobart.')
    expect(report.blocks).toEqual([
      { type: 'heading', text: 'Day one', level: 2 },
      { type: 'list', items: ['Salamanca market', 'MONA'], ordered: false },
      { type: 'table', headers: ['Day', 'Cost'], rows: [['1', '120']] }
    ])
  })
  it('falls back to the file name for a title', () => {
    expect(markdownReport('Just words.', 'Notes').title).toBe('Notes')
  })
})

describe('spreadsheets', () => {
  it('reads CSV as Excel writes it', () => {
    expect(csvRows('Date,Shop,Amount\r\n2026-03-01,"Bunnings, Hobart",12.50\n2026-03-02,"Say ""hi""",3\n')).toEqual([
      ['Date', 'Shop', 'Amount'],
      ['2026-03-01', 'Bunnings, Hobart', '12.50'],
      ['2026-03-02', 'Say "hi"', '3']
    ])
    expect(csvRows('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']])
  })
  it('makes a sheet of each Markdown table, named by its heading', () => {
    const tables = sheetTables('## March\n\n| Shop | Amount |\n| --- | --- |\n| Coles | 20 |\n\n## April\n\n| Shop | Amount |\n|---|---|\n| Aldi | 5 |')
    expect(tables.map((table) => table.name)).toEqual(['March', 'April'])
    expect(tables[1]!.rows).toEqual([['Shop', 'Amount'], ['Aldi', '5']])
    expect(sheetTables('a,b\n1,2')).toEqual([{ name: 'Sheet 1', rows: [['a', 'b'], ['1', '2']] }])
  })
  it('counts plain numbers as numbers', () => {
    expect(cellNumber('1,234.50')).toBe(1234.5)
    expect(cellNumber('12%')).toBe(0.12)
    expect(cellNumber('-3')).toBe(-3)
    expect(cellNumber('2026-03-01')).toBeNull()
    expect(cellNumber('$5')).toBeNull()
    expect(cellNumber('0800')).toBeNull()
    expect(cellNumber('0.5')).toBe(0.5)
  })
})
