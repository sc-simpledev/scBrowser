import type { Report, ReportBlock } from './report'

/**
 * A report split into slides, for the PowerPoint download and for presenting it in the app. Each
 * level-two heading starts a slide, so a report written as "Slide 1", "Slide 2" comes out as those.
 */

/** Roughly what fits in the body at 18 pt before a slide carries on to the next. */
const LINES_PER_SLIDE = 11
const CHARS_PER_LINE = 88
const STATS_PER_SLIDE = 4
/** What fits under a table's header, in lines of its smaller text, and the least a row takes. */
const TABLE_LINES = 19.5
const ROW_LINES = 2.4
const CHARS_ACROSS_TABLE = 165

export interface SlideLine {
  text: string
  /** A bold lead-in before the rest of the line, like a card's title. */
  lead?: string
  bullet?: boolean
  /** Its number in its list, which may have started on the slide before. */
  number?: number
  level?: 0 | 1
  bold?: boolean
  italic?: boolean
  accent?: boolean
}

export type Slide =
  | { kind: 'title'; title: string; subtitle: string; label: string }
  | { kind: 'text'; title: string; lines: SlideLine[] }
  | { kind: 'table'; title: string; headers: string[]; rows: string[][] }
  | { kind: 'stats'; title: string; items: { value: string; label: string }[] }

/** Chinese, Japanese and Korean letters take the room of two. */
const width = (text: string) => text.length + (text.match(/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/g)?.length ?? 0)

export const slideWeight = (line: SlideLine) => Math.max(1, Math.ceil((width(line.lead ?? '') + width(line.text) + 2) / CHARS_PER_LINE))

/** A line too long for one slide in parts that each fit, cut after a sentence where there is one. */
function partsOf(line: SlideLine): SlideLine[] {
  if (slideWeight(line) <= LINES_PER_SLIDE) return [line]
  const room = Math.floor(((LINES_PER_SLIDE * CHARS_PER_LINE - width(line.lead ?? '') - 2) * line.text.length) / width(line.text))
  const start = line.text.slice(0, Math.max(room, CHARS_PER_LINE))
  const sentence = /^[\s\S]*(?:[.!?]["”’)]?\s|[。！？])/.exec(start)?.[0].length ?? 0
  const at = sentence > start.length / 3 ? sentence : start.lastIndexOf(' ') + 1 || start.length
  const { lead: _lead, bullet: _bullet, number: _number, ...rest } = line
  return [{ ...line, text: line.text.slice(0, at).trimEnd() }, ...partsOf({ ...rest, text: line.text.slice(at).trimStart() })]
}

/** A table's rows in runs that each fit a slide. */
function rowsBySlide(headers: string[], rows: string[][]): string[][][] {
  const perCell = CHARS_ACROSS_TABLE / Math.max(1, headers.length, ...rows.map((row) => row.length))
  const slides: string[][][] = [[]]
  let used = 0
  for (const row of rows) {
    const lines = Math.max(ROW_LINES, ...row.map((cell) => Math.ceil(width(cell) / perCell) + 0.5))
    if (used + lines > TABLE_LINES && slides.at(-1)!.length > 0) {
      slides.push([])
      used = 0
    }
    slides.at(-1)!.push(row)
    used += lines
  }
  return slides
}

function linesOf(block: ReportBlock): SlideLine[] {
  switch (block.type) {
    case 'heading':
      return [{ text: block.text, bold: true }]
    case 'paragraph':
      return [{ text: block.text }]
    case 'quote':
      return [{ text: `“${block.text}”`, italic: true }]
    case 'callout':
      return [{ text: block.text, accent: true, bold: true }]
    case 'list':
      return block.items.map((text, index) => ({ text, ...(block.ordered ? { number: index + 1 } : { bullet: true }) }))
    case 'timeline':
      return block.items.map((item) => ({ lead: item.when, text: item.text, bullet: true }))
    case 'cards':
      return block.items.map((item) => ({ lead: item.title, text: item.text, bullet: true }))
    case 'steps':
      return block.items.map((item, index) => ({ lead: item.title, text: item.text, number: index + 1 }))
    case 'proscons':
      return [
        ...(block.pros.length ? [{ text: 'Pros', bold: true }, ...block.pros.map((text) => ({ text, bullet: true, level: 1 as const }))] : []),
        ...(block.cons.length ? [{ text: 'Cons', bold: true }, ...block.cons.map((text) => ({ text, bullet: true, level: 1 as const }))] : [])
      ]
    case 'quiz':
      return block.items.flatMap((item, index) => [
        { text: item.question, number: index + 1 },
        { text: item.answer, bullet: true, level: 1 as const, italic: true }
      ])
    case 'stats':
    case 'table':
    case 'spacer':
    case 'divider':
      return []
  }
}

/** Splits a report into slides, carrying long sections on to more slides rather than shrinking them. */
export function reportSlides(report: Report): Slide[] {
  const slides: Slide[] = [{ kind: 'title', title: report.title, subtitle: report.summary, label: report.kind ?? '' }]
  let title = 'Overview'
  let lines: SlideLine[] = []
  let used = 0
  let part = 0
  /** A heading with nothing under it yet, such as a closing "Questions?", which is still a slide. */
  let bare = false
  const flush = () => {
    if (bare && lines.length === 0 && part === 0) slides.push({ kind: 'text', title, lines: [] })
    bare = false
    if (lines.length === 0) return
    slides.push({ kind: 'text', title: part > 0 ? `${title} (continued)` : title, lines })
    lines = []
    used = 0
    part++
  }
  const add = (line: SlideLine) => {
    for (const piece of partsOf(line)) {
      if (used + slideWeight(piece) > LINES_PER_SLIDE && lines.length > 0) flush()
      lines.push(piece)
      used += slideWeight(piece)
    }
  }
  const start = (heading: string) => {
    flush()
    title = heading
    part = 0
  }
  for (const block of report.blocks) {
    if (block.type === 'heading' && block.level === 2) {
      start(block.text)
      bare = true
    } else if (block.type === 'table') {
      bare = false
      flush()
      // Big tables go over several slides, with the header on each.
      for (const rows of rowsBySlide(block.headers, block.rows)) {
        slides.push({ kind: 'table', title: part > 0 ? `${title} (continued)` : title, headers: block.headers, rows })
        part++
      }
    } else if (block.type === 'stats') {
      bare = false
      flush()
      for (let from = 0; from < block.items.length; from += STATS_PER_SLIDE) {
        slides.push({ kind: 'stats', title: part > 0 ? `${title} (continued)` : title, items: block.items.slice(from, from + STATS_PER_SLIDE) })
        part++
      }
    } else linesOf(block).forEach(add)
  }
  if (report.sources?.length) {
    start('Sources')
    for (const source of report.sources) add({ lead: `${source.n}.`, text: `${source.title ? `${source.title}, ` : ''}${source.url}` })
  }
  flush()
  return slides
}

/** A slide as plain text, for the model writing its speaker notes. */
export function slideText(slide: Slide): string {
  switch (slide.kind) {
    case 'title':
      return [slide.label, slide.title, slide.subtitle].filter(Boolean).join('\n')
    case 'text':
      return [slide.title, ...slide.lines.map((line) => `${line.bullet || line.number ? '- ' : ''}${line.lead ? `${line.lead}: ` : ''}${line.text}`)].join('\n')
    case 'table':
      return [slide.title, slide.headers.join(' | '), ...slide.rows.map((row) => row.join(' | '))].join('\n')
    case 'stats':
      return [slide.title, ...slide.items.map((item) => `${item.value}: ${item.label}`)].join('\n')
  }
}
