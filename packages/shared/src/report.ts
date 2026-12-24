import { splitDocuments } from './documents'
import { hideFiles, shownFileMessage } from './files'
import { shownPresetMessage } from './reportPresets'

export const REPORT_THEMES = [
  { id: 'clean', name: 'Clean' },
  { id: 'editorial', name: 'Editorial' },
  { id: 'brief', name: 'Brief' },
  { id: 'modern', name: 'Modern' },
  { id: 'magazine', name: 'Magazine' },
  { id: 'academic', name: 'Academic' },
  { id: 'notebook', name: 'Notebook' }
] as const

export type ReportThemeId = (typeof REPORT_THEMES)[number]['id']

export type ReportBlock =
  | { type: 'heading'; text: string; level: 2 | 3 }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[]; ordered: boolean }
  | { type: 'quote'; text: string }
  | { type: 'callout'; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'spacer' }
  | { type: 'divider' }
  /** Big figures, like "42%" over "of visitors". */
  | { type: 'stats'; items: { value: string; label: string }[] }
  | { type: 'timeline'; items: { when: string; text: string }[] }
  | { type: 'proscons'; pros: string[]; cons: string[] }
  /** A grid of short titled notes, such as the four parts of a SWOT. */
  | { type: 'cards'; items: { title: string; text: string }[] }
  | { type: 'steps'; items: { title: string; text: string }[] }
  /** Questions to test yourself with, each answer hidden until asked for. */
  | { type: 'quiz'; items: { question: string; answer: string }[] }

/** A page a report drew on, numbered as its `[1]` markers are. Added by the app, never by the model. */
export interface ReportSource {
  n: number
  title: string
  url: string
}

export interface Report {
  /** What kind of report it is, like "SWOT analysis", shown small above the title. */
  kind?: string
  title: string
  summary: string
  theme: ReportThemeId
  blocks: ReportBlock[]
  sources?: ReportSource[]
}

export const REPORT_FORMATS = {
  pdf: { extension: 'pdf', label: 'PDF' },
  pptx: { extension: 'pptx', label: 'Slides (PowerPoint)' },
  docx: { extension: 'docx', label: 'Word document' },
  html: { extension: 'html', label: 'Web page (HTML)' },
  md: { extension: 'md', label: 'Markdown' },
  csv: { extension: 'csv', label: 'Quiz cards for Anki (CSV)' }
} as const

/** The ways to save the report itself. Quiz cards are offered apart, and only when there are some. */
export const DOCUMENT_FORMATS: ReportFormat[] = ['pdf', 'pptx', 'docx', 'html', 'md']

/** Formats rebuilt in the main process from the report's own blocks, so they're sent as its JSON. */
export const STRUCTURED_FORMATS: ReportFormat[] = ['docx', 'pptx']

export type ReportFormat = keyof typeof REPORT_FORMATS

const FENCE = 'scterra-report'
/** Chats saved under the old name still hold the old tag. */
const FENCES = '(?:scterra|scdelta)-report'
const MAX_BLOCKS = 300
const MAX_TEXT = 8000
const MAX_ITEMS = 200

/**
 * Models add Markdown despite being told not to, and reports show text literally. As in Markdown, the
 * marks go only where they open and close a word, so `2**3 and 4**5` stays as it is; and so does `__init__`.
 */
const plain = (text: string) =>
  text
    .replace(/(?<![\w*])\*\*(?=\S)(.+?)(?<=\S)\*\*(?![\w*])|(?<!\w)__(?![a-z0-9_]+__)(?=\S)(.+?)(?<=\S)__(?!\w)|`([^`]+)`/g, (_, a, b, c) => a ?? b ?? c)
    .replace(/^#{1,6}\s+/, '')

const string = (value: unknown): string | null => {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return typeof value === 'string' && value.trim() ? plain(value.slice(0, MAX_TEXT)) : null
}
/** Models sometimes wrap each item as `{"text": "..."}`. */
const itemText = (value: unknown): string | null => string(value) ?? textOf(value as Record<string, unknown> | null)
const textOf = (block: Record<string, unknown> | null): string | null =>
  string(block?.text) ?? string(block?.content) ?? string(block?.value) ?? string(block?.body)
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((v) => itemText(v) ?? []) : [])

/** Other names models use for our block types. */
const BLOCK_NAMES: Record<string, string> = {
  h1: 'heading', h2: 'heading', h3: 'heading', title: 'heading', subheading: 'heading', section: 'heading',
  p: 'paragraph', para: 'paragraph', text: 'paragraph',
  ul: 'list', ol: 'list', bullets: 'list', bullet_list: 'list', bulleted_list: 'list', numbered_list: 'list', ordered_list: 'list',
  blockquote: 'quote',
  note: 'callout', tip: 'callout', warning: 'callout', info: 'callout', important: 'callout',
  hr: 'divider', separator: 'divider', rule: 'divider',
  stat: 'stats', metrics: 'stats', kpis: 'stats', figures: 'stats',
  events: 'timeline', milestones: 'timeline', chronology: 'timeline',
  pros_cons: 'proscons', 'pros-cons': 'proscons', procon: 'proscons', proandcon: 'proscons',
  grid: 'cards', swot: 'cards', card: 'cards', boxes: 'cards',
  howto: 'steps', procedure: 'steps', instructions: 'steps',
  flashcards: 'quiz', questions: 'quiz', practice: 'quiz', practice_questions: 'quiz', qa: 'quiz', faq: 'quiz', test: 'quiz'
}

/** Pairs like `{"value": "42%", "label": "share"}`, which models also write as two-item arrays. */
function pairs<A extends string, B extends string>(value: unknown, first: A, second: B, firstNames: string[], secondNames: string[]): ({ [K in A | B]: string })[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, MAX_ITEMS).flatMap((item) => {
    if (Array.isArray(item)) {
      const [a, b] = item.map((part) => itemText(part) ?? '')
      return a || b ? [{ [first]: a ?? '', [second]: b ?? '' } as { [K in A | B]: string }] : []
    }
    const record = item as Record<string, unknown> | null
    if (typeof record !== 'object' || record === null) {
      const text = itemText(item)
      return text ? [{ [first]: '', [second]: text } as { [K in A | B]: string }] : []
    }
    const pick = (names: string[]) => names.map((name) => string(record[name])).find((text) => text !== null) ?? ''
    const a = pick([first, ...firstNames])
    const b = pick([second, ...secondNames])
    return a || b ? [{ [first]: a, [second]: b } as { [K in A | B]: string }] : []
  })
}

const TITLE_NAMES = ['heading', 'name', 'label', 'step']
const BODY_NAMES = ['body', 'description', 'content', 'detail', 'value']

function tableRows(value: unknown, headers: string[]): string[][] {
  if (!Array.isArray(value)) return []
  const rows = value.map((row) => {
    if (Array.isArray(row)) return row.map((cell) => String(cell ?? '').slice(0, MAX_TEXT))
    // A row can also arrive as an object keyed by its column.
    if (typeof row === 'object' && row !== null) return headers.map((header) => String((row as Record<string, unknown>)[header] ?? '').slice(0, MAX_TEXT))
    return []
  })
  return rows.filter((row) => row.length > 0)
}

/** Only known blocks with plain text survive, so a report can never carry markup or styles. */
function toBlock(value: unknown): ReportBlock | null {
  const block = value as Record<string, unknown> | null
  const raw = typeof block?.type === 'string' ? block.type.toLowerCase() : ''
  const type = BLOCK_NAMES[raw] ?? raw
  const text = textOf(block)
  switch (type) {
    case 'heading':
      return text ? { type: 'heading', text, level: block!.level === 3 || block!.level === '3' || raw === 'h3' ? 3 : 2 } : null
    case 'paragraph':
    case 'quote':
    case 'callout':
      return text ? { type, text } : null
    case 'list': {
      const items = strings(block!.items ?? block!.list ?? block!.bullets)
      return items.length > 0 ? { type: 'list', items, ordered: block!.ordered === true || raw === 'ol' || raw === 'numbered_list' || raw === 'ordered_list' } : null
    }
    case 'table': {
      // An empty corner cell is normal in a comparison, and dropping it would shift every column.
      const columns: unknown = block!.headers ?? block!.columns
      const headers = Array.isArray(columns) ? columns.map((column) => itemText(column) ?? '') : []
      return headers.some(Boolean) ? { type: 'table', headers, rows: tableRows(block!.rows, headers) } : null
    }
    case 'spacer':
      return { type: 'spacer' }
    case 'divider':
      return { type: 'divider' }
    case 'stats': {
      const items = pairs(block!.items ?? block!.stats, 'value', 'label', ['number', 'figure', 'stat'], ['text', 'caption', 'description', 'name'])
      return items.length > 0 ? { type: 'stats', items } : null
    }
    case 'timeline': {
      const items = pairs(block!.items ?? block!.events, 'when', 'text', ['date', 'time', 'year', 'period', 'label'], ['event', 'description', 'title', 'body'])
      return items.length > 0 ? { type: 'timeline', items } : null
    }
    case 'proscons': {
      const pros = strings(block!.pros ?? block!.advantages ?? block!.for).slice(0, MAX_ITEMS)
      const cons = strings(block!.cons ?? block!.disadvantages ?? block!.against).slice(0, MAX_ITEMS)
      return pros.length + cons.length > 0 ? { type: 'proscons', pros, cons } : null
    }
    case 'cards':
    case 'steps': {
      const items = pairs(block!.items ?? block!.cards ?? block!.steps, 'title', 'text', TITLE_NAMES, BODY_NAMES)
      return items.length > 0 ? { type, items } : null
    }
    case 'quiz': {
      const items = pairs(block!.items ?? block!.questions ?? block!.cards, 'question', 'answer', ['q', 'prompt', 'front', 'title'], ['a', 'back', 'solution', 'text'])
      return items.length > 0 ? { type: 'quiz', items } : null
    }
    default:
      return null
  }
}

/** Containers models put a report's contents in, besides `blocks`. */
const CONTAINERS = ['blocks', 'sections', 'subsections', 'children', 'slides', 'pages', 'parts', 'chapters', 'content', 'contents', 'body']
/** Keys whose contents belong under the section's own heading rather than one of their own. */
const INLINE_KEYS = new Set([...CONTAINERS, 'text', 'description', 'details', 'detail', 'points', 'bullets', 'notes', 'items', 'paragraphs', 'value'])
/** Section-like types: a heading with blocks inside it. */
const SECTION_TYPES = new Set(['section', 'slide', 'page', 'part', 'chapter', 'group', 'subsection'])
const SECTION_TITLES = ['heading', 'title', 'name', 'label', 'section', 'slide']
/** Keys that describe a block rather than hold any of its text. */
const SKIP_KEYS = new Set(['type', 'level', 'ordered', 'id', 'theme', 'style', 'kind', 'icon', 'color', 'layout'])
const MAX_DEPTH = 5

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** `key_concepts` and `keyConcepts` read as "Key concepts". */
const humanize = (key: string) => {
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Loose text: bullet lines become a list and everything else paragraphs. */
function textBlocks(text: string): ReportBlock[] {
  const blocks: ReportBlock[] = []
  let list: { items: string[]; ordered: boolean } | null = null
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim()
    if (!line) continue
    const bullet = /^(?:[-*•]|(\d+)[.)])\s+(.*)$/.exec(line)
    if (bullet) {
      const ordered = bullet[1] !== undefined
      if (!list || list.ordered !== ordered) {
        list = { items: [], ordered }
        blocks.push({ type: 'list', items: list.items, ordered })
      }
      list.items.push(plain(bullet[2]!))
      continue
    }
    list = null
    blocks.push({ type: 'paragraph', text: plain(line) })
  }
  return blocks
}

/** A block with no type, recognised by its fields. */
function inferred(record: Record<string, unknown>): ReportBlock | null {
  if ((record.headers ?? record.columns) && record.rows) return toBlock({ ...record, type: 'table' })
  if (record.pros ?? record.cons) return toBlock({ ...record, type: 'proscons' })
  return null
}

/** A list of like objects: notes with a title and some text become cards, figures become stats. */
function uniformList(items: unknown[]): ReportBlock | null {
  if (items.length < 2 || !items.every(isRecord) || items.some((item) => typeof item.type === 'string')) return null
  const records = items as Record<string, unknown>[]
  const keys = (record: Record<string, unknown>) => Object.keys(record).filter((key) => !SKIP_KEYS.has(key))
  const flat = records.every((record) => keys(record).length <= 2 && keys(record).every((key) => typeof record[key] !== 'object'))
  if (!flat) return null
  if (records.every((record) => 'value' in record && 'label' in record)) return toBlock({ type: 'stats', items })
  if (records.every((record) => ('when' in record || 'date' in record || 'year' in record))) return toBlock({ type: 'timeline', items })
  return toBlock({ type: 'cards', items })
}

/**
 * Anything a model might write instead of our blocks: sections or slides with blocks inside, bare
 * strings and lists, or objects keyed by topic. Each becomes headings and plain blocks, so a report
 * always shows as a report rather than as its JSON. Unknown typed blocks are still left out.
 */
function toBlocks(value: unknown, depth: number): ReportBlock[] {
  if (depth > MAX_DEPTH) return []
  const level = (depth <= 0 ? 2 : 3) as 2 | 3
  if (typeof value === 'string') return textBlocks(value.slice(0, MAX_TEXT))
  if (typeof value === 'number' || typeof value === 'boolean') return [{ type: 'paragraph', text: String(value) }]
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_BLOCKS)
    if (items.length > 0 && items.every((item) => typeof item === 'string' || typeof item === 'number')) {
      const list = strings(items)
      return list.length > 0 ? [{ type: 'list', items: list, ordered: false }] : []
    }
    const grouped = uniformList(items)
    return grouped ? [grouped] : items.flatMap((item) => toBlocks(item, depth))
  }
  if (!isRecord(value)) return []
  const raw = typeof value.type === 'string' ? value.type.toLowerCase() : ''
  const holds = CONTAINERS.some((key) => Array.isArray(value[key]))
  const titleKey = SECTION_TITLES.find((key) => string(value[key]) !== null)
  const section = SECTION_TYPES.has(raw)
  if (!holds && !(section && titleKey)) {
    const block = toBlock(value) ?? (raw ? null : inferred(value))
    if (block) return [block]
    if (raw && !section) return []
  }
  const heading = titleKey ? string(value[titleKey]) : null
  const keyLevel = (depth + 1 <= 0 ? 2 : 3) as 2 | 3
  const inner = Object.entries(value).flatMap(([key, child]) => {
    if (key === titleKey || SKIP_KEYS.has(key)) return []
    // A key named after a block type, like "stats": [...], is that block.
    const named = Array.isArray(child) ? toBlock({ type: key, items: child }) : null
    if (named && named.type !== 'paragraph' && named.type !== 'heading') return [named]
    const blocks = toBlocks(child, depth + 1)
    if (blocks.length === 0) return []
    return INLINE_KEYS.has(key) ? blocks : [{ type: 'heading', text: humanize(key), level: keyLevel } as ReportBlock, ...blocks]
  })
  return heading ? [{ type: 'heading', text: heading, level }, ...inner] : inner
}

const REPORT_FIELDS = new Set(['title', 'summary', 'theme', 'kind', 'subtitle', 'author', 'date'])

type Closer = '}' | ']'

/** What can follow a comma or colon in JSON. Anything else means the quote before it was part of the text. */
const AFTER_QUOTE = /^\s*[,:]\s*(?:$|["{[\]}\-\d/]|true\b|false\b|null\b)/
/** Inside an object only a key, a comment or the end can follow a comma, so `"yes", 5 times` is still text. */
const AFTER_QUOTE_IN_OBJECT = /^\s*(?:,\s*(?:$|["}/])|:\s*(?:$|["{[\-\d/]|true\b|false\b|null\b))/

/**
 * How many brackets a run of closing brackets should really close. Models lose count after nested
 * lists, such as a table's rows, and write `]}]}` for `]]}`. Closing what was written would end the
 * report early and leave the rest as loose text, so what comes next decides how far to close.
 */
function closes(stack: Closer[], run: Closer[], rest: string): number {
  const matches = run.length <= stack.length && run.every((closer, index) => stack[stack.length - 1 - index] === closer)
  const after = rest.trimStart()
  if (matches && !(run.length === stack.length && after.startsWith(','))) return run.length
  if (!after) return stack.length
  if (!after.startsWith(',')) return Math.min(run.length, stack.length)
  // A key comes next inside an object, and a value inside a list.
  const want: Closer = /^"(?:[^"\\]|\\.)*"\s*:/.test(after.slice(1).trimStart()) ? '}' : ']'
  let best = -1
  for (let count = 1; count < stack.length; count++) {
    if (stack[stack.length - 1 - count] !== want) continue
    if (best === -1 || Math.abs(count - run.length) <= Math.abs(best - run.length)) best = count
  }
  return best === -1 ? Math.min(run.length, stack.length) : best
}

/**
 * Reads JSON written by hand, mending the mistakes models make: raw line breaks in strings,
 * unescaped quotes, trailing commas, comments, miscounted closing brackets, and output cut off at
 * the length limit. `candidates` are the readings to try, best first, and `end` is where it stopped.
 */
function scanJson(source: string): { candidates: string[]; end: number } {
  let out = ''
  const stack: Closer[] = []
  /** Places the text could be cut back to and still be whole: before each comma. */
  const checkpoints: { length: number; closers: string }[] = []
  const closing = () => [...stack].reverse().join('')
  let inString = false
  let opened = false
  let i = 0
  for (; i < source.length; i++) {
    const char = source[i]!
    if (inString) {
      if (char === '\\') {
        const next = source[i + 1]
        if (next === undefined) break
        // An escape JSON doesn't allow, like \', keeps just the character.
        out += '"\\/bfnrtu'.includes(next) ? char + next : next
        i++
      } else if (char === '"') {
        const rest = source.slice(i + 1, i + 60)
        const after = /^\s*(.?)/.exec(rest)![1]!
        // A real closing quote is followed by punctuation; anything else is a stray quote.
        const real = after === '' || '}]'.includes(after) || ((after === ',' || after === ':') && (stack.at(-1) === '}' ? AFTER_QUOTE_IN_OBJECT : AFTER_QUOTE).test(rest))
        if (real) {
          inString = false
          out += char
        } else out += '\\"'
      } else if (char === '\n') out += '\\n'
      else if (char === '\r') continue
      else if (char === '\t') out += '\\t'
      else out += char
      continue
    }
    if (char === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++
    } else if (char === '"') {
      inString = true
      out += char
    } else if (char === '{' || char === '[') {
      stack.push(char === '{' ? '}' : ']')
      opened = true
      out += char
    } else if (char === ',') {
      checkpoints.push({ length: out.length, closers: closing() })
      if (checkpoints.length > 6) checkpoints.shift()
      out += char
    } else if (char === '}' || char === ']') {
      const run: Closer[] = []
      let end = i
      for (let j = i; j < source.length; j++) {
        const at = source[j]!
        if (at === '}' || at === ']') {
          run.push(at)
          end = j + 1
        } else if (!/\s/.test(at)) break
      }
      // A trailing comma before a closing bracket isn't JSON.
      const kept = out.trimEnd()
      if (kept.endsWith(',')) out = kept.slice(0, -1)
      // Only what comes straight after matters, so a long reply isn't copied at every bracket.
      for (let count = closes(stack, run, source.slice(end, end + 600)); count > 0; count--) out += stack.pop() ?? ''
      i = end - 1
      if (opened && stack.length === 0) return { candidates: [out], end }
    } else out += char
  }
  if (inString) out += '"'
  // Whatever was mid-way through writing when the text ran out can't be finished.
  const tidy = out.replace(/,\s*$/, '').replace(/,?\s*"[^"]*"\s*:\s*$/, '').replace(/[:,]\s*$/, '')
  return { candidates: [tidy + closing(), ...checkpoints.reverse().map((point) => out.slice(0, point.length) + point.closers)], end: source.length }
}

/**
 * Every reading of hand-written JSON worth trying, best first: as written and mended, then with
 * curly quotes straightened, then unwrapped where the whole thing was written as one JSON string.
 */
function readings(source: string): { candidates: string[]; end: number } {
  const scan = scanJson(source)
  const candidates = [...scan.candidates]
  if (/[“”]/.test(source)) candidates.push(...scanJson(source.replace(/[“”]/g, '"')).candidates)
  if (/^\s*\{\s*\\"/.test(source)) {
    try {
      const inner = JSON.parse(`"${source.trim().replace(/"\s*$/, '')}"`) as unknown
      if (typeof inner === 'string') candidates.push(...scanJson(inner).candidates)
    } catch {
      // Not a string after all.
    }
  }
  return { candidates, end: scan.end }
}

const parses = (json: string) => {
  try {
    JSON.parse(json)
    return true
  } catch {
    return false
  }
}

/** JSON a model wrote by hand, mended so it can be read. See `scanJson` for what is mended. */
export function repairJson(source: string): string {
  const { candidates } = scanJson(source)
  return candidates.find(parses) ?? candidates[0]!
}

function parseJson(json: string, repair: boolean): Record<string, unknown> | null {
  for (const attempt of [json, ...(repair ? readings(json).candidates : [])]) {
    try {
      const data = JSON.parse(attempt) as unknown
      if (typeof data === 'object' && data !== null) return data as Record<string, unknown>
    } catch {
      // Try the next form.
    }
  }
  return null
}

/** `repair` off reads only JSON that is already valid. */
export function toReport(json: string, repair = true): Report | null {
  const parsed = parseJson(json, repair)
  // Some models wrap the whole thing, as in {"report": {...}}.
  const wrapped = parsed && !Array.isArray(parsed) && Object.keys(parsed).length === 1 ? Object.values(parsed)[0] : null
  const data = isRecord(wrapped) && (wrapped.title || wrapped.blocks) ? wrapped : parsed
  const list = Array.isArray(data) ? data : data?.blocks
  let blocks = Array.isArray(list) ? list.slice(0, MAX_BLOCKS).flatMap((b) => toBlocks(b, 0)) : []
  // No blocks: the contents are under other names, such as sections or slides.
  if (blocks.length === 0 && isRecord(data)) blocks = toBlocks(Object.fromEntries(Object.entries(data).filter(([key]) => !REPORT_FIELDS.has(key))), -1)
  blocks = blocks.slice(0, MAX_BLOCKS)
  if (!data || blocks.length === 0) return null
  const kind = string(data.kind)
  return {
    ...(kind ? { kind: kind.slice(0, 60) } : {}),
    title: string(data.title) ?? 'Report',
    summary: string(data.summary) ?? '',
    theme: REPORT_THEMES.some((theme) => theme.id === data.theme) ? (data.theme as ReportThemeId) : 'clean',
    blocks
  }
}

export interface ReplyParts {
  before: string
  after: string
  report: Report | null
  /** The report is still being written. */
  writing: boolean
  /** While it is being written: what there is of the report so far, to show filling in. */
  draft?: Report
  /** A report was written under our own tag but couldn't be read at all: what was written, to show on request. */
  unread?: string
}

/** Where the JSON object starting at `start` ends, skipping any braces or fences inside strings. */
function jsonEnd(text: string, start: number): number {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const char = text[i]
    if (inString) {
      if (char === '\\') i++
      else if (char === '"') inString = false
    } else if (char === '"') inString = true
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return i + 1
  }
  return -1
}

/**
 * Finds where a report starts. The usual form is our own tag, but models also use a `json`
 * fence, write the tag on one line with the JSON, or leave the fence out altogether.
 */
function findOpening(text: string): { index: number; start: number; fence: string; tagged: boolean } | null {
  const tagged = new RegExp('(?:^|\\n)[ \\t]*(`{3,}|~{3,})[ \\t]*' + FENCES + '[^\\n{]*', 'i').exec(text)
  const named = new RegExp('(?:^|\\n)[ \\t]*(`{3,}|~{3,})[ \\t]*(?:json)?[ \\t]*\\r?\\n?(?=\\s*\\{(?:\\s*"(?:kind|title|summary|theme|blocks|report)"|[\\s\\S]{0,300}?"blocks"\\s*:\\s*\\[\\s*\\{\\s*"type"))', 'i').exec(text)
  const bare = /(?:^|\n)[ \t]*(?=\{\s*"(?:kind|title|summary|theme|blocks|report)")/.exec(text)
  const match = tagged ?? named ?? bare
  if (!match) return null
  return { index: match.index, start: match.index + match[0].length, fence: match[1] ?? '', tagged: match === tagged }
}

/** The line that closes a fenced block opened with `fence`, looking from `from`. */
function closingFence(text: string, from: number, fence: string): { index: number; end: number } | null {
  const mark = fence.startsWith('~') ? '~' : '`'
  const match = new RegExp(`\\n[ \\t]*${mark}{${fence.length},}[ \\t]*(?=\\r?\\n|$)`).exec(text.slice(from))
  if (match) return { index: from + match.index, end: from + match.index + match[0].length }
  // Some replies close the fence on the JSON's own line.
  const last = text.lastIndexOf(fence)
  return last > from ? { index: last, end: last + fence.length } : null
}

/** A fence left over after a report, as when one fenced block was written inside another. */
const strayFence = (text: string) => text.replace(/^\s*(?:`{3,}|~{3,})[ \t]*(?=\r?\n|$)/, '').trimStart()

/** Splits a reply into plain text around an optional report block. `complete` means the reply has finished arriving. */
export function splitReply(text: string, complete = false): ReplyParts {
  // A JSON file the reply wrote isn't a report, whatever it holds.
  const open = findOpening(hideFiles(text))
  if (!open) return { before: text, after: '', report: null, writing: false }
  const before = text.slice(0, open.index).trimEnd()
  const writing: ReplyParts = { before, after: '', report: null, writing: true }
  // Only our own tag is surely a report. Anything else is left as the code block it may well be.
  const unread = open.tagged ? { before, after: '', report: null, writing: false, unread: text.slice(open.index).trim() } : { before: text, after: '', report: null, writing: false }
  const brace = text.indexOf('{', open.start)
  if (brace === -1) return complete ? unread : writing

  // Well-formed JSON that ends where its block does needs no mending.
  const end = jsonEnd(text, brace)
  if (end !== -1) {
    const rest = text.slice(end)
    const fence = open.fence ? new RegExp('^\\s*' + open.fence).exec(rest) : null
    // More after a comma means a stray bracket closed the report before its end.
    const whole = open.fence ? !!fence || !rest.trim() : !rest.trimStart().startsWith(',')
    const report = whole ? toReport(text.slice(brace, end), false) : null
    if (report) return { before, after: strayFence(fence ? rest.slice(fence[0].length) : rest), report, writing: false }
  }

  // Otherwise the JSON has mistakes or was cut off. Its fence says where it ends, since its own
  // brackets can't be trusted: one stray bracket would end the report early and spill the rest.
  const closing = open.fence ? closingFence(text, brace, open.fence) : null
  const body = text.slice(brace, closing?.index)
  const read = (candidates: string[]) => {
    for (const candidate of candidates) {
      const found = toReport(candidate, false)
      if (found) return found
    }
    return null
  }
  if (!complete && (open.fence ? !closing : end === -1)) {
    // Still arriving: what has been written so far can already be shown.
    const draft = read(scanJson(body).candidates)
    return draft ? { ...writing, draft } : writing
  }
  const scan = readings(body)
  const report = read(scan.candidates)
  // A report that can't be read still shows what was written rather than nothing.
  if (!report) return unread
  return { before, after: strayFence(closing ? text.slice(closing.end) : body.slice(scan.end)), report, writing: false }
}

export const REPORT_INSTRUCTIONS = `Usually answer in normal text. When the answer is long, a plan, a comparison or an overview of a topic, write a report instead: a short sentence introducing it, then one fenced block tagged ${FENCE} holding only JSON.

\`\`\`${FENCE}
{"title":"Title","summary":"One sentence.","theme":"clean","blocks":[
{"type":"heading","level":2,"text":"Section"},
{"type":"paragraph","text":"Plain text."},
{"type":"list","ordered":false,"items":["One","Two"]},
{"type":"table","headers":["A","B"],"rows":[["1","2"]]},
{"type":"callout","text":"Something important."},
{"type":"quote","text":"A quotation."},
{"type":"stats","items":[{"value":"42%","label":"What it measures"}]},
{"type":"timeline","items":[{"when":"2024","text":"What happened"}]},
{"type":"proscons","pros":["A strength"],"cons":["A weakness"]},
{"type":"cards","items":[{"title":"Short title","text":"A sentence or two."}]},
{"type":"steps","items":[{"title":"Do this","text":"How, briefly."}]},
{"type":"quiz","items":[{"question":"A question to test yourself","answer":"Its answer"}]},
{"type":"spacer"},
{"type":"divider"}
]}
\`\`\`

Everything goes in the one blocks array. When asked for slides, parts or sections, start each with a heading block (such as "Slide 1: ...") followed by its blocks; never make a separate slides or sections list. Use stats for a few key figures, timeline for dates in order, proscons for trade-offs, cards for a grid of 2 to 6 short notes, steps for instructions, and quiz for practice questions with their answers. Only use them where they fit, and never invent figures. "kind" is optional: a short label for what sort of report it is.

Theme is clean for general use, editorial for long reading, brief for short decisions, modern for bold overviews, magazine for features and stories, academic for formal or scholarly writing, or notebook for study notes. Heading levels are 2 or 3. All text is plain: never write HTML, CSS, Markdown or styling, because the design is applied for you.

The block must be valid JSON. Use straight double quotes, escape any double quote inside text as \\", write line breaks as \\n, and leave no trailing commas. Write each block on its own line, as above, and close every bracket and brace you open, taking care after a table's rows. Don't put backticks or code fences inside text. Stay under about 1,500 words so the report isn't cut off, and write the whole block before any closing remarks.`

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function blockHtml(block: ReportBlock): string {
  const e = escapeHtml
  switch (block.type) {
    case 'heading':
      return block.level === 3 ? `<h3>${e(block.text)}</h3>` : `<h2>${e(block.text)}</h2>`
    case 'paragraph':
      return `<p>${e(block.text)}</p>`
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul'
      return `<${tag}>${block.items.map((item) => `<li>${e(item)}</li>`).join('')}</${tag}>`
    }
    case 'quote':
      return `<blockquote>${e(block.text)}</blockquote>`
    case 'callout':
      return `<div class="callout">${e(block.text)}</div>`
    case 'table':
      return `<div class="table"><table><thead><tr>${block.headers.map((header) => `<th>${e(header)}</th>`).join('')}</tr></thead><tbody>${block.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${e(cell)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`
    case 'spacer':
      return '<div class="spacer"></div>'
    case 'divider':
      return '<hr>'
    case 'stats':
      return `<div class="stats">${block.items.map((item) => `<div class="stat"><div class="stat-value">${e(item.value)}</div><div class="stat-label">${e(item.label)}</div></div>`).join('')}</div>`
    case 'timeline':
      return `<ol class="timeline">${block.items.map((item) => `<li><div class="when">${e(item.when)}</div><div>${e(item.text)}</div></li>`).join('')}</ol>`
    case 'proscons':
      return `<div class="proscons"><div class="pros"><div class="side">Pros</div><ul>${block.pros.map((item) => `<li>${e(item)}</li>`).join('')}</ul></div><div class="cons"><div class="side">Cons</div><ul>${block.cons.map((item) => `<li>${e(item)}</li>`).join('')}</ul></div></div>`
    case 'cards':
      return `<div class="cards">${block.items.map((item) => `<div class="card"><div class="card-title">${e(item.title)}</div><div>${e(item.text)}</div></div>`).join('')}</div>`
    case 'steps':
      return `<ol class="steps">${block.items.map((item) => `<li><div class="step-title">${e(item.title)}</div><div>${e(item.text)}</div></li>`).join('')}</ol>`
    // Saved pages run no scripts, so the answers open with the browser's own disclosure.
    case 'quiz':
      return `<ol class="quiz">${block.items.map((item) => `<li><details><summary>${e(item.question)}</summary><p>${e(item.answer)}</p></details></li>`).join('')}</ol>`
  }
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host.replace(/^www\./, '') : url)

function sourcesHtml(sources: ReportSource[] | undefined): string {
  if (!sources?.length) return ''
  const e = escapeHtml
  return `<section class="sources"><h2>Sources</h2><ol>${sources.map((source) => `<li value="${source.n}"><span>${e(source.title || hostOf(source.url))}</span> <span class="source-url">${e(source.url)}</span></li>`).join('')}</ol></section>`
}

/** A report as one file with no scripts or outside requests, safe to send to someone. */
export function reportHtml(report: Report, css: string): string {
  const e = escapeHtml
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${e(report.title)}</title>
<style>
${css}
body { margin: 0; padding: 40px 24px; background: var(--sc-page); color: var(--sc-ink); font-family: var(--sc-font-sans); font-size: var(--sc-text-base); }
.sc-report { max-width: 720px; margin: 0 auto; }
@media print { body { padding: 0; } .sc-report { max-width: none; } }
</style>
</head>
<body>
<article class="sc-report" data-theme="${e(report.theme)}">
${report.kind ? `<p class="kind">${e(report.kind)}</p>` : ''}
<h1>${e(report.title)}</h1>
${report.summary ? `<p class="summary">${e(report.summary)}</p>` : ''}
${report.blocks.map(blockHtml).join('\n')}
${sourcesHtml(report.sources)}
</article>
</body>
</html>
`
}

/** Table cells can't hold pipes or line breaks. */
const markdownCell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')

function blockMarkdown(block: ReportBlock): string {
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${block.text}`
    case 'paragraph':
      return block.text
    case 'list':
      return block.items.map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${item}`).join('\n')
    case 'quote':
    case 'callout':
      return block.text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')
    case 'table': {
      const row = (cells: string[]) => `| ${cells.map(markdownCell).join(' | ')} |`
      return [row(block.headers), row(block.headers.map(() => '---')), ...block.rows.map(row)].join('\n')
    }
    case 'spacer':
      return ''
    case 'divider':
      return '---'
    case 'stats':
      return block.items.map((item) => `- **${item.value}** ${item.label}`).join('\n')
    case 'timeline':
      return block.items.map((item) => `- **${item.when}**: ${item.text}`).join('\n')
    case 'proscons':
      return [`**Pros**`, ...block.pros.map((item) => `- ${item}`), '', `**Cons**`, ...block.cons.map((item) => `- ${item}`)].join('\n')
    case 'cards':
      return block.items.map((item) => `**${item.title}**\n${item.text}`).join('\n\n')
    case 'steps':
      return block.items.map((item, index) => `${index + 1}. **${item.title}** ${item.text}`).join('\n')
    case 'quiz':
      return block.items.map((item, index) => `${index + 1}. **${item.question}**\n   Answer: ${item.answer}`).join('\n')
  }
}

/** A report as Markdown, for pasting into other tools. */
export function reportMarkdown(report: Report): string {
  const sources = report.sources?.length ? [`## Sources`, report.sources.map((source) => `${source.n}. ${source.title || hostOf(source.url)} <${source.url}>`).join('\n')] : []
  const parts = [...(report.kind ? [`*${report.kind}*`] : []), `# ${report.title}`, report.summary, ...report.blocks.map(blockMarkdown), ...sources]
  return `${parts.filter(Boolean).join('\n\n')}\n`
}

/** Every report in a reply, in the order written. */
export function repliesReports(text: string): Report[] {
  const { report, after } = splitReply(text, true)
  return [...(report ? [report] : []), ...(after ? repliesReports(after) : [])]
}

/** Every report in a conversation, oldest first. */
export function conversationReports(turns: { role: string; content: string }[]): Report[] {
  return turns.flatMap((turn) => (turn.role === 'assistant' ? repliesReports(turn.content) : []))
}

const REVISE_ASK = /^Rewrite the report titled "(.*)" with this change: ([\s\S]*)\n\nReply with one short sentence, then the complete updated report/

/**
 * Earlier and later drafts of a report. Asking for changes is meant to keep its title, but a model
 * may rename it, so a report written in answer to a change request belongs with the one it changed.
 */
export function reportVersions(turns: { role: string; content: string }[], title: string): Report[] {
  const roots = new Map<string, string>()
  const rootOf = (name: string) => roots.get(name) ?? name
  const found: { report: Report; root: string }[] = []
  let changing: string | null = null
  for (const turn of turns) {
    if (turn.role === 'user') {
      const asked = REVISE_ASK.exec(turn.content)
      changing = asked ? rootOf(asked[1]!) : null
      continue
    }
    for (const report of repliesReports(turn.content)) {
      if (changing !== null && !roots.has(report.title) && !found.some((earlier) => earlier.report.title === report.title)) roots.set(report.title, changing)
      found.push({ report, root: rootOf(report.title) })
    }
    changing = null
  }
  const wanted = rootOf(title)
  return found.filter((entry) => entry.root === wanted).map((entry) => entry.report)
}

/** Asks for the rest of a reply that hit its length limit. The two halves are then joined into one. */
export const CONTINUE_PROMPT = 'Your last reply was cut off by its length limit. Carry on from exactly where it stopped, starting with the very next character. Do not repeat anything, add an introduction, or open a new code fence.'

/** Asks once more for a report whose JSON couldn't be read. */
export const REPAIR_PROMPT = `The report in your last reply couldn't be read, because its JSON was not valid. Write the same report again, complete, as one ${FENCE} block of valid JSON. Check that every bracket and brace you open is closed, in order, and that quotes inside text are escaped.`

/** The two halves of a reply that was continued, as one. */
export function stitchReply(first: string, rest: string): string {
  let next = rest
  // A model told not to open a fence may still open one.
  const inFence = (first.match(/^[ \t]*(?:`{3,}|~{3,})/gm) ?? []).length % 2 === 1
  if (inFence) next = next.replace(/^\s*(?:`{3,}|~{3,})[^\n]*\n/, '')
  // Or begin by repeating the last words it wrote.
  const tail = first.slice(-200)
  for (let length = Math.min(tail.length, next.length); length >= 12; length--) {
    if (tail.endsWith(next.slice(0, length))) {
      next = next.slice(length)
      break
    }
  }
  return first + next
}

/**
 * Tidies a conversation once a reply has finished. A continued reply joins the one it carried on,
 * and a report asked for again takes the place of the one that couldn't be read, so neither leaves
 * its request behind. `repair` says the newest reply holds an unreadable report not yet asked for again.
 */
export function settleReply<T extends { role: string; content: string }>(turns: T[]): { turns: T[]; repair: boolean } {
  const last = turns.at(-1)
  const asked = turns.at(-2)
  const earlier = turns.at(-3)
  if (!last || last.role !== 'assistant') return { turns, repair: false }
  const helper = asked?.role === 'user' && (asked.content === CONTINUE_PROMPT || asked.content === REPAIR_PROMPT) && earlier?.role === 'assistant'
  if (helper) {
    // Files each of the two changed have an Undo of their own, and one reply holds one: they stay two replies.
    const changed = (turn: T) => !!(turn as { outputs?: unknown }).outputs
    if (changed(last) && changed(earlier)) return { turns, repair: false }
    if (!last.content && !changed(last)) return { turns: turns.slice(0, -2), repair: false }
    const content = !last.content ? earlier.content : asked.content === CONTINUE_PROMPT ? stitchReply(earlier.content, last.content) : last.content
    return { turns: [...turns.slice(0, -3), { ...earlier, ...last, content }], repair: false }
  }
  return { turns, repair: !!last.content && splitReply(last.content, true).unread !== undefined }
}

/** What to show for a message in the conversation: a change request reads as what the person asked for. */
export function shownMessage(content: string): string {
  const asked = REVISE_ASK.exec(content)
  if (asked) return `Change to “${asked[1]}”: ${asked[2]}`
  if (content === CONTINUE_PROMPT) return 'Continue'
  if (content === REPAIR_PROMPT) return 'Write that report again'
  // Attached documents show as chips of their own, not as their text.
  const words = splitDocuments(content).text
  return shownPresetMessage(words) ?? shownFileMessage(words) ?? words
}

/** Asks for a whole new draft, so each version stands alone. */
export const reviseReportPrompt = (title: string, change: string) =>
  `Rewrite the report titled "${title}" with this change: ${change}\n\nReply with one short sentence, then the complete updated report as a new ${FENCE} block. Keep exactly the same title, and keep everything else that wasn't asked to change.`

const sameReport = (a: Report, b: Report) => JSON.stringify({ ...a, sources: undefined }) === JSON.stringify({ ...b, sources: undefined })
const reportBlock = (report: Report) => `\`\`\`${FENCE}\n${JSON.stringify({ ...report, sources: undefined })}\n\`\`\``

/**
 * A report as it reads once it's in a reply: words typed with Markdown's marks lose them, and an emptied
 * block goes. Null with nothing left in it. An edited report is kept as this, or it would no longer be
 * found in its reply and couldn't be edited again.
 */
export const asWritten = (report: Report): Report | null => toReport(JSON.stringify(report), false)

/**
 * A reply with one of its reports swapped for an edited copy, or null if the reply doesn't hold it.
 * Edits are made in place, so the conversation, its saved copy and what the model sees next all agree.
 */
export function replaceReport(text: string, target: Report, next: Report): string | null {
  const { before, after, report } = splitReply(text, true)
  if (!report) return null
  const join = (...parts: string[]) => parts.filter(Boolean).join('\n\n')
  if (sameReport(report, target)) return join(before, reportBlock(next), after)
  const rest = after ? replaceReport(after, target, next) : null
  return rest === null ? null : join(before, reportBlock(report), rest)
}
