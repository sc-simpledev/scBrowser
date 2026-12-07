import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from './updates'

describe('What’s New for 1.1.0', () => {
  it('leads the list, with the new page headers, ahead of 1.0.7', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.1.0')
    expect(WHATS_NEW[0]!.items.some((item) => item.includes('its buttons to the right of the name'))).toBe(true)
    expect(WHATS_NEW[0]!.items[0]).toContain('Restart page')
    expect(WHATS_NEW[0]!.items.some((item) => item.includes('remember admin rights'))).toBe(true)
    expect(WHATS_NEW[0]!.items.some((item) => item.includes('Use system menus in sc://flags'))).toBe(true)
    expect(WHATS_NEW[1]!.version).toBe('1.0.7')
  })
})
