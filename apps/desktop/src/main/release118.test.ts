import { describe, expect, it } from 'vitest'
import { parseAgentAction } from '@scbrowser/ai'

// Made as 1.1.8, which was never published; its notes are part of 1.2.0's (release120.test.ts).
describe('1.1.8', () => {
  it('reads the agent’s new steps', () => {
    expect(parseAgentAction('{"action":"key","key":"esc","reason":"close the menu"}')).toMatchObject({ action: 'key', key: 'Escape' })
    expect(parseAgentAction('{"action":"type","ref":"[2]","text":"maps","submit":true,"reason":"search"}')).toMatchObject({ action: 'type', ref: 2, submit: true })
    expect(parseAgentAction('{"action":"back","reason":"wrong page"}')).toMatchObject({ action: 'back' })
  })
})
