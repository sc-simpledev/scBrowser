import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('1.2.4', () => {
  const { items } = WHATS_NEW.find((notes) => notes.version === '1.2.4')!

  it('leads with what was asked for, which is all Settings shows until the rest is opened', () => {
    const [colours, playing, engines, logo, newTab] = items
    expect(colours).toContain('Site colours have moved into Settings › Appearance')
    expect(colours).toContain('the whole window can')
    expect(playing).toContain('what’s playing in your other tabs')
    expect(engines).toContain('Press the magnifying glass')
    expect(logo).toContain('new logo')
    expect(newTab).toContain('where the clock and date were')
    expect(items[5]).toContain('Fixed: the address bar')
  })
})
