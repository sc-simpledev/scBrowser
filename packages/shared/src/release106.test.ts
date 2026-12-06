import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from './updates'

describe('What’s New for 1.0.6', () => {
  it('comes first, with the leftover fixes from 1.0.5’s scan', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.0.6')
    expect(WHATS_NEW[0]!.items.some((item) => item.includes('permission question'))).toBe(true)
    expect(WHATS_NEW.findIndex((notes) => notes.version === '1.0.5')).toBe(1)
  })
})
