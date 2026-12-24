import { expect, it } from 'vitest'
import { smallInPlace } from './markFound'

it('keeps every letter in its place, so a word found is the word marked', () => {
  const text = 'İSTANBUL Güzel'
  expect(text.toLowerCase().indexOf('güzel')).not.toBe(9)
  expect(smallInPlace(text).indexOf('güzel')).toBe(9)
  expect(smallInPlace(text)).toHaveLength(text.length)
  expect(smallInPlace('Straße 😀 ABC')).toBe('straße 😀 abc')
})
