import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { slideWeight, type Report } from '@scbrowser/shared'
import { reportPptx, reportSlides } from './reportPptx'
import { reportFileName } from './reportExport'
import { parseNotes, speakerNotes } from './reportNotes'

vi.mock('electron', () => ({ BrowserWindow: class {}, dialog: {} }))

const SAMPLE: Report = {
  kind: 'Study notes',
  title: 'Limited Public Transport',
  summary: 'How access to public transport affects daily life.',
  theme: 'notebook',
  blocks: [
    { type: 'callout', text: 'Without a nearby, frequent service, getting to work, school and care takes longer & costs more.' },
    { type: 'heading', level: 2, text: 'Slide 1: Define the issue' },
    { type: 'paragraph', text: 'Limited public transport means services are infrequent, far away or missing.' },
    { type: 'list', ordered: false, items: ['Long waits between buses', 'Few routes outside town centres', 'No evening or weekend services'] },
    { type: 'heading', level: 2, text: 'Slide 2: In the chosen location' },
    { type: 'stats', items: [{ value: '38%', label: 'live more than 800 m from a stop' }, { value: '40 min', label: 'between buses' }] },
    { type: 'table', headers: ['Year', 'What changed'], rows: [['2012', 'Route 12 cut'], ['2019', 'Evening buses stopped']] },
    { type: 'heading', level: 2, text: 'Test yourself' },
    { type: 'quiz', items: [{ question: 'What is a headway?', answer: 'The time between buses on a route.' }] }
  ],
  sources: [{ n: 1, title: 'Transport survey', url: 'https://example.com/survey' }]
}

describe('reportPptx', () => {
  it('starts a slide at each section, and gives tables and figures slides of their own', () => {
    expect(reportSlides(SAMPLE).map((slide) => `${slide.kind}: ${'title' in slide ? slide.title : ''}`)).toEqual([
      'title: Limited Public Transport',
      'text: Overview',
      'text: Slide 1: Define the issue',
      'stats: Slide 2: In the chosen location',
      'table: Slide 2: In the chosen location (continued)',
      'text: Test yourself',
      'text: Sources'
    ])
  })

  it('carries a long section on to more slides', () => {
    const long: Report = { ...SAMPLE, sources: undefined, blocks: [{ type: 'heading', level: 2, text: 'Long' }, { type: 'list', ordered: false, items: Array.from({ length: 30 }, (_, i) => `Point ${i}`) }] }
    const titles = reportSlides(long).map((slide) => ('title' in slide ? slide.title : ''))
    expect(titles.slice(1)).toEqual(['Long', 'Long (continued)', 'Long (continued)'])
  })

  it('leaves nothing out: sections with only a name, more than four figures, long text and many sources', () => {
    const deck = reportSlides({
      ...SAMPLE,
      blocks: [
        { type: 'heading', level: 2, text: 'Part one' },
        { type: 'heading', level: 2, text: 'Figures' },
        { type: 'stats', items: Array.from({ length: 6 }, (_, i) => ({ value: `${i}`, label: `Figure ${i}` })) },
        { type: 'heading', level: 2, text: 'Long' },
        { type: 'paragraph', text: 'A sentence with some words in it. '.repeat(60).trim() },
        { type: 'heading', level: 2, text: 'Steps' },
        { type: 'list', ordered: true, items: Array.from({ length: 14 }, (_, i) => `Step ${i + 1}`) },
        { type: 'heading', level: 2, text: 'Compared' },
        { type: 'table', headers: ['Name', 'What it is'], rows: Array.from({ length: 6 }, (_, i) => [`Row ${i}`, 'Words that wrap over many lines. '.repeat(12)]) },
        { type: 'heading', level: 2, text: 'Questions?' }
      ],
      sources: Array.from({ length: 30 }, (_, i) => ({ n: i + 1, title: `A page about it, number ${i + 1}`, url: `https://example.com/articles/2026/a-long-path-to-page-${i + 1}` }))
    })
    const titles = deck.map((slide) => slide.title)
    expect(titles.slice(0, 9)).toEqual(['Limited Public Transport', 'Part one', 'Figures', 'Figures (continued)', 'Long', 'Long (continued)', 'Long (continued)', 'Steps', 'Steps (continued)'])
    expect(titles).toContain('Questions?')
    expect(deck.flatMap((slide) => (slide.kind === 'stats' ? slide.items : []))).toHaveLength(6)
    expect(deck.flatMap((slide) => (slide.kind === 'table' ? slide.rows : []))).toHaveLength(6)
    const texts = deck.filter((slide) => slide.kind === 'text')
    for (const slide of texts) expect(slide.lines.reduce((sum, line) => sum + slideWeight(line), 0)).toBeLessThanOrEqual(11)
    const words = texts.filter((slide) => slide.title.startsWith('Long')).flatMap((slide) => slide.lines)
    expect(words.map((line) => line.text).join(' ')).toBe('A sentence with some words in it. '.repeat(60).trim())
    expect(words.every((line) => line.text.endsWith('.'))).toBe(true)
    // The numbers carry on where the slide before stopped.
    expect(texts.find((slide) => slide.title === 'Steps (continued)')!.lines[0]).toMatchObject({ text: 'Step 12', number: 12 })
    expect(texts.filter((slide) => slide.title.startsWith('Sources')).flatMap((slide) => slide.lines)).toHaveLength(30)
  })

  it('leaves nothing out: every figure, a very long paragraph and a long list of sources each carry on, and numbers go on counting', () => {
    const figures = Array.from({ length: 6 }, (_, index) => ({ value: `${index}`, label: 'x' }))
    const words = Array.from({ length: 400 }, (_, index) => `word${index}`).join(' ')
    const items = Array.from({ length: 20 }, (_, index) => `Step ${index + 1}`)
    const sources = Array.from({ length: 25 }, (_, index) => ({ n: index + 1, title: `Source ${index + 1}`, url: `https://example.com/${'long-address/'.repeat(8)}${index}` }))
    const report: Report = { ...SAMPLE, sources, blocks: [{ type: 'stats', items: figures }, { type: 'heading', level: 2, text: 'Words' }, { type: 'paragraph', text: words }, { type: 'heading', level: 2, text: 'Steps' }, { type: 'list', ordered: true, items }] }
    const slides = reportSlides(report)
    expect(slides.flatMap((slide) => (slide.kind === 'stats' ? slide.items : []))).toEqual(figures)
    const texts = slides.flatMap((slide) => (slide.kind === 'text' ? [slide] : []))
    expect(texts.filter((slide) => slide.title.startsWith('Words')).flatMap((slide) => slide.lines.map((line) => line.text)).join(' ')).toBe(words)
    expect(texts.filter((slide) => slide.title.startsWith('Steps')).flatMap((slide) => slide.lines.map((line) => line.number))).toEqual(items.map((_, index) => index + 1))
    expect(texts.filter((slide) => slide.title.startsWith('Sources')).flatMap((slide) => slide.lines)).toHaveLength(25)
    // No slide holds more than fits on one.
    for (const slide of texts) expect(slide.lines.reduce((sum, line) => sum + slideWeight(line), 0)).toBeLessThanOrEqual(11)
  })

  it('writes a zip with escaped text', () => {
    const file = reportPptx(SAMPLE)
    expect(file.subarray(0, 2).toString()).toBe('PK')
    expect(file.includes(Buffer.from('ppt/slides/slide7.xml'))).toBe(true)
    if (process.env.SCB_PPTX_OUT) writeFileSync(join(process.env.SCB_PPTX_OUT, 'sample.pptx'), file)
  })
})

describe('speaker notes', () => {
  it('adds a notes page to each slide when there are notes', () => {
    const notes = reportSlides(SAMPLE).map((_, i) => `Say this about slide ${i + 1} & more`)
    const file = reportPptx(SAMPLE, notes)
    expect(file.includes(Buffer.from('ppt/notesSlides/notesSlide1.xml'))).toBe(true)
    expect(file.includes(Buffer.from('ppt/notesMasters/notesMaster1.xml'))).toBe(true)
    expect(reportPptx(SAMPLE).includes(Buffer.from('notesSlide'))).toBe(false)
    if (process.env.SCB_PPTX_OUT) writeFileSync(join(process.env.SCB_PPTX_OUT, 'notes.pptx'), file)
  })

  it('reads the notes the model sends, however it wraps them', () => {
    expect(parseNotes('Here you go:\n```json\n["One **bold**", "Two",]\n```', 3)).toEqual(['One bold', 'Two', ''])
    expect(parseNotes('No list here', 2)).toEqual([])
  })

  it('sends the slides as material and asks for one note each', async () => {
    let sent = ''
    const notes = await speakerNotes(SAMPLE, async (_system, user) => {
      sent = user
      return JSON.stringify(reportSlides(SAMPLE).map((_, i) => `Note ${i + 1}`))
    })
    expect(sent).toContain('Slide 3\nSlide 1: Define the issue')
    expect(notes[0]).toBe('Note 1')
    expect(notes).toHaveLength(reportSlides(SAMPLE).length)
  })
})

it('names a saved report with its letters whole, in any language', () => {
  expect(reportFileName('हिन्दी रिपोर्ट: 2026/27')).toBe('हिन्दी रिपोर्ट 202627')
  expect(reportFileName('แผนที่?')).toBe('แผนที่')
  expect(reportFileName('???')).toBe('Report')
})
