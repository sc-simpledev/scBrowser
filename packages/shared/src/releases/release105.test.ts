import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('What’s New for 1.0.5', () => {
  it('has the installer', () => {
    expect(WHATS_NEW.find((notes) => notes.version === '1.0.5')!.items.some((item) => item.includes('~/Applications'))).toBe(true)
  })
})
