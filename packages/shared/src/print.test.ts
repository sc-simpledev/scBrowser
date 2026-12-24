import { describe, expect, it } from 'vitest'
import { bookEdge, flipHint, isPrintChoice, isPrintDocument, pagesIn, parsePageRanges, sheetsOf } from './print'

describe('page ranges', () => {
  it('reads lists and ranges, and treats empty as every page', () => {
    expect(parsePageRanges('', 4)).toEqual([{ from: 1, to: 4 }])
    expect(parsePageRanges('1-2, 4', 4)).toEqual([{ from: 1, to: 2 }, { from: 4, to: 4 }])
    expect(pagesIn(parsePageRanges('3, 1-2, 2', 4)!)).toEqual([1, 2, 3])
  })

  it('refuses pages that are out of range or backwards', () => {
    expect(parsePageRanges('5', 4)).toBeNull()
    expect(parsePageRanges('3-1', 4)).toBeNull()
    expect(parsePageRanges('0', 4)).toBeNull()
    expect(parsePageRanges('a', 4)).toBeNull()
  })

  it('checks a choice from a page', () => {
    expect(isPrintChoice({ destination: 'pdf', copies: 1, color: true, sides: 'one' })).toBe(true)
    expect(isPrintChoice({ destination: 'pdf', copies: 0, color: true, sides: 'one' })).toBe(false)
    expect(isPrintChoice({ destination: 'pdf', copies: 1, color: true, sides: 'both' })).toBe(false)
  })

  it('checks a document from a page', () => {
    expect(isPrintDocument({ bytes: new Uint8Array(3), pages: 2 })).toBe(true)
    expect(isPrintDocument({ bytes: new Uint8Array(0), pages: 2 })).toBe(false)
    expect(isPrintDocument({ bytes: 'abc', pages: 2 })).toBe(false)
    expect(isPrintDocument({ bytes: new Uint8Array(3), pages: 0 })).toBe(false)
  })
})

describe('both sides of the paper', () => {
  it('turns like a book on the long edge, or on the short one when the pages are wide', () => {
    expect(bookEdge(false)).toBe('long')
    expect(bookEdge(true)).toBe('short')
    expect(flipHint('long', false)).toBe('Pages turn like a book.')
    expect(flipHint('short', false)).toBe('Pages turn up, like a notepad.')
    expect(flipHint('long', true)).toBe('Pages turn up, like a notepad.')
    expect(flipHint('short', true)).toBe('Pages turn like a book.')
  })

  it('counts paper by the copy, as no copy starts on the back of another', () => {
    expect(sheetsOf(5, 1, 'one')).toBe(5)
    expect(sheetsOf(5, 1, 'long')).toBe(3)
    expect(sheetsOf(3, 2, 'short')).toBe(4)
  })
})
