import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '@scbrowser/shared'
import { parseAgentAction } from '@scbrowser/ai'

describe('1.1.8', () => {
  it('has What’s New first, before 1.1.7', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.1.8')
    expect(WHATS_NEW[1]!.version).toBe('1.1.7')
  })

  it('says what the new look and the assistant page changed', () => {
    const all = WHATS_NEW[0]!.items.join(' ')
    for (const said of ['rounded card', 'soft grey frame', 'no lines between them', 'header like the rest of scTerra', 'Make a report', 'buttons with words', 'headed scAI', 'soft wash of your accent colour', 'one row a step']) expect(all).toContain(said)
  })

  it('says what Act on page can now do, and the fixes', () => {
    const all = WHATS_NEW[0]!.items.join(' ')
    for (const said of ['real mouse', 'real keyboard', 'web components', 'covers what it wants to press', 'Escape', 'scroll a list', 'go back a page', 'up to 30 steps', 'Stop', 'couldn’t be sent', 'bring the old vault back', 'allowed to notify', 'Open file']) expect(all).toContain(said)
  })

  it('reads the agent’s new steps', () => {
    expect(parseAgentAction('{"action":"key","key":"esc","reason":"close the menu"}')).toMatchObject({ action: 'key', key: 'Escape' })
    expect(parseAgentAction('{"action":"type","ref":"[2]","text":"maps","submit":true,"reason":"search"}')).toMatchObject({ action: 'type', ref: 2, submit: true })
    expect(parseAgentAction('{"action":"back","reason":"wrong page"}')).toMatchObject({ action: 'back' })
  })
})
