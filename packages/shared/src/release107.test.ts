import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from './updates'

describe('What’s New for 1.0.7', () => {
  it('comes first, with the new setup window', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.0.7')
    expect(WHATS_NEW[0]!.items.some((item) => item.includes('setup is scTerra’s own window'))).toBe(true)
    expect(WHATS_NEW.findIndex((notes) => notes.version === '1.0.6')).toBe(1)
  })
})
