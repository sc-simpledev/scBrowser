import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('What’s New for 1.0.7', () => {
  it('is there, with the new setup window, after 1.0.6’s place in the list', () => {
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.0.7')
    expect(at).toBeGreaterThanOrEqual(0)
    expect(WHATS_NEW[at]!.items.some((item) => item.includes('setup is scTerra’s own window'))).toBe(true)
    expect(WHATS_NEW.findIndex((notes) => notes.version === '1.0.6')).toBe(at + 1)
  })
})
