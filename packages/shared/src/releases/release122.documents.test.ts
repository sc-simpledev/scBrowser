import { describe, expect, it } from 'vitest'
import { SPEECH_PIECE } from '../briefs'
import { readingMinutes } from '../readingList'

const pieces = (text: string) => (text.match(SPEECH_PIECE) ?? []).map((piece) => piece.trim())

describe('reading aloud', () => {
  it('says whole words and numbers, a sentence at a time', () => {
    expect(pieces('The price is $3.50 today. Version 1.2.1 is out! Is it?\nYes')).toEqual(['The price is $3.50 today.', 'Version 1.2.1 is out!', 'Is it?', 'Yes'])
    const long = `${'government '.repeat(60)}ends here.`
    expect(pieces(long).every((piece) => piece.length <= 221 && piece.split(' ').every((word) => ['government', 'ends', 'here.'].includes(word)))).toBe(true)
    expect(pieces(long).join(' ')).toBe(long)
  })

  it('ends a sentence at 。 with no space after it, and cuts one with no spaces at all', () => {
    expect(pieces('これは文です。次の文！最後')).toEqual(['これは文です。', '次の文！', '最後'])
    expect(pieces('漢'.repeat(500)).map((piece) => piece.length)).toEqual([220, 220, 60])
  })
})

describe('minutes to read', () => {
  it('counts letters where words have no spaces between them', () => {
    expect(readingMinutes('word '.repeat(460))).toBe(2)
    expect(readingMinutes('これは日本語です。'.repeat(500))).toBeGreaterThan(6)
    expect(readingMinutes('')).toBe(1)
  })
})
