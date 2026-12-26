import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('What’s New for 1.0.6', () => {
  it('has the leftover fixes from 1.0.5’s scan, just before 1.0.5', () => {
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.0.6')
    expect(WHATS_NEW[at]!.items.some((item) => item.includes('permission question'))).toBe(true)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.0.5')
  })
})
