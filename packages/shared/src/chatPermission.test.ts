import { describe, expect, it } from 'vitest'
import { alwaysAsks, CHAT_PERMISSIONS, chatPermission, needsApproval, type ChatPermission, type ChatToolKind } from './ai'
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings'
import { LOCAL_SETTINGS } from './sync'

describe('the assistant’s permission modes', () => {
  it('offers Plan only, Ask first, Auto-edit and Auto, each with a hint', () => {
    expect(CHAT_PERMISSIONS.map((mode) => [mode.id, mode.label])).toEqual([
      ['plan', 'Plan only'],
      ['ask', 'Ask first'],
      ['edits', 'Auto-edit'],
      ['auto', 'Auto']
    ])
    for (const mode of CHAT_PERMISSIONS) expect(mode.hint).toMatch(/^[A-Z].*\.$/)
  })

  it('reads anything missing or unknown as Ask first', () => {
    expect(chatPermission('auto')).toBe('auto')
    expect(chatPermission('edits')).toBe('edits')
    expect(chatPermission('plan')).toBe('plan')
    for (const odd of [undefined, null, '', 'yolo', 'AUTO', 1, {}, ['auto']]) expect(chatPermission(odd)).toBe('ask')
  })

  it('is a setting of its own, Ask first to start with, kept on this computer', () => {
    expect(DEFAULT_SETTINGS.assistantPermission).toBe('ask')
    expect(sanitizeSettings({ assistantPermission: 'auto' })).toEqual({ assistantPermission: 'auto' })
    expect(sanitizeSettings({ assistantPermission: 'everything' })).toEqual({})
    expect(LOCAL_SETTINGS).toContain('assistantPermission')
  })
})

describe('whether a chat tool asks first', () => {
  const kinds: ChatToolKind[] = ['read', 'arrange', 'change']
  const modes: ChatPermission[] = ['ask', 'edits', 'auto']

  it('follows the table for every kind, mode and detail', () => {
    // [kind, mode, plain detail asks, always-ask detail asks]
    const table: [ChatToolKind, ChatPermission, boolean, boolean][] = [
      ['read', 'ask', false, false],
      ['read', 'edits', false, false],
      ['read', 'auto', false, false],
      ['arrange', 'ask', true, true],
      ['arrange', 'edits', false, true],
      ['arrange', 'auto', false, true],
      ['change', 'ask', true, true],
      ['change', 'edits', true, true],
      ['change', 'auto', false, true]
    ]
    expect(table).toHaveLength(kinds.length * modes.length)
    for (const [kind, mode, plain, sensitive] of table) {
      expect(needsApproval(kind, mode), `${kind} in ${mode}`).toBe(plain)
      expect(needsApproval(kind, mode, 'Group the shopping tabs'), `${kind} in ${mode}, plain words`).toBe(plain)
      expect(needsApproval(kind, mode, 'Buy the cheapest ticket'), `${kind} in ${mode}, buying`).toBe(sensitive)
    }
  })

  it('always asks before passwords, payment, buying and sending, however it is written', () => {
    for (const detail of [
      'Log in to my bank and check the balance',
      'type {"element":"Password field","text":"hunter2"}',
      'Enter my card number at checkout',
      'buy {"item":"socks"}',
      'Order a pizza',
      'Book a table for two on Friday',
      'send_email {"to":"sam@example.com"}',
      'sendMessage {"text":"hi"}',
      'post_to_channel {"channel":"general"}',
      'Reply to Alex saying yes',
      'Submit the contact form',
      'Fill in the 2FA code',
      'Paste my API key into the settings form',
      'Enter my SSN'
    ]) {
      expect(alwaysAsks(detail), detail).toBe(true)
      for (const mode of modes) expect(needsApproval('change', mode, detail), `${detail} in ${mode}`).toBe(true)
    }
  })

  it('leaves ordinary jobs to the mode', () => {
    for (const detail of ['Scroll down in order to find the opening hours', 'Find the cheapest flight and tell me its price', 'save_note {"title":"Ideas"}', 'Open the bookmarks page', 'Read the latest blog post']) {
      expect(alwaysAsks(detail), detail).toBe(false)
      expect(needsApproval('change', 'auto', detail), detail).toBe(false)
    }
  })
})
