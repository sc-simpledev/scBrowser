import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('1.2.2', () => {
  it('has What’s New first, before 1.2.1', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.2.2')
    expect(WHATS_NEW[1]!.version).toBe('1.2.1')
  })

  it('leads with what was asked for, which is all Settings shows until the rest is opened', () => {
    const [printing, dropping, retrying, screensaver, menus] = WHATS_NEW[0]!.items
    expect(printing).toContain('only the pages you choose')
    expect(printing).toContain('long or short')
    expect(dropping).toContain('on the bookmarks')
    expect(retrying).toContain('up to three times')
    expect(screensaver).toContain('Screensaver at sc://flags')
    expect(menus).toContain('New tab sits under your tabs')
  })

  it('says what was fixed', () => {
    const all = WHATS_NEW[0]!.items.join(' ')
    for (const said of ['Stay signed in after closing', 'Fixed, privacy', 'Fixed, PDFs', 'Restart brings scTerra back on Linux', 'no empty tab', 'nas:5000', 'Focus Mode starts', 'older than the newest 200', 'side panel and in a tab', 'Fixed, Terra Code']) expect(all).toContain(said)
  })
})
