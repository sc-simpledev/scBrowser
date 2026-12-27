import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('1.2.4', () => {
  it('has What’s New first, before 1.2.3', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.2.4')
    expect(WHATS_NEW[1]!.version).toBe('1.2.3')
  })

  it('leads with what was asked for, which is all Settings shows until the rest is opened', () => {
    const [colours, playing, engines, logo, newTab] = WHATS_NEW[0]!.items
    expect(colours).toContain('Site colours have moved into Settings › Appearance')
    expect(colours).toContain('the whole window can')
    expect(playing).toContain('what’s playing in your other tabs')
    expect(engines).toContain('Press the magnifying glass')
    expect(logo).toContain('new logo')
    expect(newTab).toContain('where the clock and date were')
    expect(WHATS_NEW[0]!.items[5]).toContain('Fixed: the address bar')
  })
})
