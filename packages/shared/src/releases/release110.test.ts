import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('What’s New for 1.1.0', () => {
  it('has the new page headers, just ahead of 1.0.7', () => {
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.0')
    const notes = WHATS_NEW[at]!
    expect(notes.items.some((item) => item.includes('its buttons to the right of the name'))).toBe(true)
    expect(notes.items[0]).toContain('Restart page')
    expect(notes.items.some((item) => item.includes('remember admin rights'))).toBe(true)
    expect(notes.items.some((item) => item.includes('Use system menus in sc://flags'))).toBe(true)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.0.7')
  })
})
