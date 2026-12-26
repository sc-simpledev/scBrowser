import { describe, expect, it } from 'vitest'
import { BLOCKING_LANGUAGES, blockingLanguagesFor, isBlockingLanguage, PAGE_PARTS_MAX, pageParts, withoutTags } from './blocking'
import { sanitizeSettings } from './settings'

describe('lists for other languages', () => {
  it('go by the computer’s languages, whatever the country', () => {
    expect(blockingLanguagesFor(['de-AT', 'en-US', 'pt_BR'])).toEqual(['de', 'es'])
    expect(blockingLanguagesFor(['nb-NO', 'da'])).toEqual(['no'])
    expect(blockingLanguagesFor(['en-GB'])).toEqual([])
  })

  it('has one list for each language, and no language twice', () => {
    const codes = BLOCKING_LANGUAGES.flatMap((language) => language.codes)
    expect(new Set(codes).size).toBe(codes.length)
    expect(new Set(BLOCKING_LANGUAGES.map(({ list }) => list)).size).toBe(BLOCKING_LANGUAGES.length)
  })

  it('are kept in settings only if they exist', () => {
    expect(isBlockingLanguage('constructor')).toBe(false)
    expect(sanitizeSettings({ blockingLanguages: ['de', 'fr'] }).blockingLanguages).toEqual(['de', 'fr'])
    expect(sanitizeSettings({ blockingLanguages: ['toString'] })).not.toHaveProperty('blockingLanguages')
    expect(sanitizeSettings({ blockingRules: 'x'.repeat(60_000) })).not.toHaveProperty('blockingRules')
  })
})

describe('what a page says it has', () => {
  it('is only taken in the shape its preload sends, and only so much of it', () => {
    const parts = { classes: ['a'], ids: [], links: ['https://ads.example/'] }
    expect(pageParts(parts)).toEqual(parts)
    expect(pageParts({ ...parts, script: 'alert(1)' })).toEqual(parts)
    expect(pageParts(null)).toBeNull()
    expect(pageParts({ classes: 'a', ids: [], links: [] })).toBeNull()
    expect(pageParts({ classes: [1], ids: [], links: [] })).toBeNull()
    expect(pageParts({ ...parts, classes: Array(PAGE_PARTS_MAX.each + 1).fill('a') })).toBeNull()
    expect(pageParts({ ...parts, ids: ['a'.repeat(PAGE_PARTS_MAX.name + 1)] })).toBeNull()
  })
})

describe('taking listed tags off an address', () => {
  it('leaves the rest exactly as it was written', () => {
    const url = 'https://shop.example/a?sig=a%2Fb+c%3d&campaign=1&n=&flag#part?campaign=2'
    expect(withoutTags(url, 'https://shop.example/a?sig=a%2Fb+c%3D&n=&flag=')).toBe('https://shop.example/a?sig=a%2Fb+c%3d&n=&flag#part?campaign=2')
  })

  it('takes the question mark with the last one, and changes nothing when nothing went', () => {
    expect(withoutTags('https://shop.example/?campaign=1', 'https://shop.example/')).toBe('https://shop.example/')
    expect(withoutTags('https://shop.example/?a=1', 'https://shop.example/?a=1')).toBe('https://shop.example/?a=1')
    expect(withoutTags('not an address', 'https://shop.example/')).toBe('not an address')
  })
})
