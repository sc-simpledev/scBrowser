/** A printer as the print dialog lists it. */
export interface PrinterChoice {
  name: string
  displayName: string
  isDefault: boolean
}

/** One side of the paper, or both, turned over on the paper's long edge (as a book) or its short one (as a notepad). */
export type PrintSides = 'one' | 'long' | 'short'

/** What the print dialog asks for. Which pages is settled before: the document sent with it has only those. */
export interface PrintChoice {
  /** A printer's name, or 'pdf' to save as a PDF file. */
  destination: string
  copies: number
  color: boolean
  sides: PrintSides
}

/** A PDF ready to print, and how many pages it should turn out to have. */
export interface PrintDocument {
  bytes: Uint8Array
  pages: number
}

export const DEFAULT_PRINT: PrintChoice = { destination: '', copies: 1, color: true, sides: 'one' }

/** The edge to turn the paper on so that pages turn as in a book: the long one, or the short one for pages wider than tall. */
export const bookEdge = (wide: boolean): 'long' | 'short' => (wide ? 'short' : 'long')

/** How turning on this edge reads, which depends on which way up the pages are. */
export const flipHint = (edge: 'long' | 'short', wide: boolean) => (edge === bookEdge(wide) ? 'Pages turn like a book.' : 'Pages turn up, like a notepad.')

/** Sheets of paper this takes. Each copy starts on a sheet of its own. */
export const sheetsOf = (pages: number, copies: number, sides: PrintSides) => Math.ceil(pages / (sides === 'one' ? 1 : 2)) * copies

/** "1-3, 5" as ranges counted from 1, or null if it isn't a list of pages within the document. */
export function parsePageRanges(text: string, pageCount: number): { from: number; to: number }[] | null {
  const trimmed = text.trim()
  if (!trimmed) return [{ from: 1, to: pageCount }]
  const ranges: { from: number; to: number }[] = []
  for (const part of trimmed.split(/\s*,\s*/)) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part)
    if (!match) return null
    const from = Number(match[1])
    const to = match[2] === undefined ? from : Number(match[2])
    if (from < 1 || to < from || to > pageCount) return null
    ranges.push({ from, to })
  }
  return ranges
}

/** Every page number the ranges cover, in order, each once. */
export const pagesIn = (ranges: { from: number; to: number }[]): number[] =>
  [...new Set(ranges.flatMap(({ from, to }) => Array.from({ length: to - from + 1 }, (_, index) => from + index)))].sort((a, b) => a - b)

export function isPrintChoice(value: unknown): value is PrintChoice {
  const v = value as Partial<PrintChoice> | null
  return (
    !!v &&
    typeof v.destination === 'string' &&
    v.destination.length <= 512 &&
    Number.isInteger(v.copies) &&
    v.copies! >= 1 &&
    v.copies! <= 99 &&
    typeof v.color === 'boolean' &&
    (v.sides === 'one' || v.sides === 'long' || v.sides === 'short')
  )
}

export const MAX_PRINT_BYTES = 300 * 1024 * 1024

export function isPrintDocument(value: unknown): value is PrintDocument {
  const v = value as Partial<PrintDocument> | null
  return !!v && v.bytes instanceof Uint8Array && v.bytes.length > 0 && v.bytes.length <= MAX_PRINT_BYTES && Number.isInteger(v.pages) && v.pages! >= 1 && v.pages! < 100_000
}
