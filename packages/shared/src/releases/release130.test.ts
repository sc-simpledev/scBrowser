import { describe, expect, it } from 'vitest'
import { DEFAULT_LOOK, LOOK_PRESETS, MAX_SAVED_LOOKS } from '../design'
import { WHATS_NEW } from '../updates'

describe('1.3.0', () => {
  it('has What’s New first, before 1.2.4', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.3.0')
    expect(WHATS_NEW[1]!.version).toBe('1.2.4')
  })

  it('leads with what was asked for, and counts what there is', () => {
    const [design, looks, colour, moved, engines, menus] = WHATS_NEW[0]!.items
    expect(design).toContain('sc:design')
    expect(looks).toContain('Eight looks')
    expect(LOOK_PRESETS).toHaveLength(8)
    for (const { name } of LOOK_PRESETS) expect(looks).toContain(name)
    expect(looks).toContain('twelve of your own')
    expect(MAX_SAVED_LOOKS).toBe(12)
    expect(colour).toContain('seven more fonts')
    expect(moved).toContain('sc:appearance')
    expect(engines).toContain('its icon takes the glass’s place')
    expect(menus).toContain('keyboard')
  })

  it('looks as it did until someone changes it', () => {
    expect(LOOK_PRESETS[0]!.look).toEqual(DEFAULT_LOOK)
  })
})
