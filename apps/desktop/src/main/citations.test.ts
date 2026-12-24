import { expect, it } from 'vitest'
import { FIND_RANGE_JS } from './citations'

/** The words the script marks on a page with these pieces of text, one after another in its markup. */
function marked(pieces: string[], quote: string): string | null {
  const nodes = pieces.map((data) => ({ data }))
  const range = { from: [0, 0], to: [0, 0], setStart: (node: unknown, at: number) => (range.from = [nodes.indexOf(node as never), at]), setEnd: (node: unknown, at: number) => (range.to = [nodes.indexOf(node as never), at]) }
  const page = { body: {}, createTreeWalker: () => ({ nextNode: ((rest) => () => rest.shift() ?? null)([...nodes]) }), createRange: () => range }
  const find = new Function('document', 'NodeFilter', `${FIND_RANGE_JS}; return scterraFind`)(page, { SHOW_TEXT: 4 }) as (quote: string) => unknown
  if (!find(quote)) return null
  const [a, b] = [range.from as [number, number], range.to as [number, number]]
  return pieces.map((text, index) => (index < a[0] || index > b[0] ? '' : text.slice(index === a[0] ? a[1] : 0, index === b[0] ? b[1] : undefined))).filter(Boolean).join('|')
}

it('finds words whatever their spacing and case', () => {
  expect(marked(['The  Quick\n brown', ' fox jumped'], 'quick BROWN fox')).toBe('Quick\n brown| fox')
  expect(marked(['The quick fox'], 'slow fox')).toBeNull()
  expect(marked(['The quick fox'], '  ')).toBeNull()
})

it('finds words that go on in the next line or paragraph', () => {
  // As <h2>Opening hours</h2><p>Nine to five</p> or a <br> has it, with nothing between them.
  expect(marked(['Opening hours', 'Nine to five'], 'opening hours nine to five')).toBe('Opening hours|Nine to five')
  // With the spaces as they are first, so "as is" isn't found inside "basis".
  expect(marked(['On that basis, sold as is.'], 'as is')).toBe('as is')
})

it('marks the right words after a Turkish İ', () => {
  expect(marked(['İstanbul ve İzmir güzel'], 'güzel')).toBe('güzel')
  expect(marked(['Yaz: İSTANBUL güzel'], 'İstanbul Güzel')).toBe('İSTANBUL güzel')
})
