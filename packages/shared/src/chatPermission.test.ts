import { describe, expect, it } from 'vitest'
import { alwaysAsks, CHAT_PERMISSIONS, chatPermission, FULL_AUTO_WARNING, needsApproval, type ChatPermission, type ChatToolKind, privateData } from './ai'
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings'
import { LOCAL_SETTINGS } from './sync'

describe('the assistant’s permission modes', () => {
  it('offers Plan only, Ask first, Auto-edit, Auto and Full auto, each with a hint', () => {
    expect(CHAT_PERMISSIONS.map((mode) => [mode.id, mode.label])).toEqual([
      ['plan', 'Plan only'],
      ['ask', 'Ask first'],
      ['edits', 'Auto-edit'],
      ['auto', 'Auto'],
      ['full', 'Full auto']
    ])
    for (const mode of CHAT_PERMISSIONS) expect(mode.hint).toMatch(/^[A-Z].*\.$/)
  })

  it('reads anything missing or unknown as Ask first', () => {
    expect(chatPermission('auto')).toBe('auto')
    expect(chatPermission('edits')).toBe('edits')
    expect(chatPermission('plan')).toBe('plan')
    expect(chatPermission('full')).toBe('full')
    for (const odd of [undefined, null, '', 'yolo', 'AUTO', 1, {}, ['auto']]) expect(chatPermission(odd)).toBe('ask')
  })

  it('is a setting of its own, Ask first to start with, kept on this computer', () => {
    expect(DEFAULT_SETTINGS.assistantPermission).toBe('ask')
    expect(sanitizeSettings({ assistantPermission: 'auto' })).toEqual({ assistantPermission: 'auto' })
    expect(sanitizeSettings({ assistantPermission: 'full' })).toEqual({ assistantPermission: 'full' })
    expect(sanitizeSettings({ assistantPermission: 'everything' })).toEqual({})
    expect(LOCAL_SETTINGS).toContain('assistantPermission')
  })
})

describe('whether a chat tool asks first', () => {
  const kinds: ChatToolKind[] = ['read', 'arrange', 'change']
  const modes: ChatPermission[] = ['ask', 'edits', 'auto', 'full']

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
      ['change', 'auto', false, true],
      ['read', 'full', false, false],
      ['arrange', 'full', false, false],
      ['change', 'full', false, false]
    ]
    expect(table).toHaveLength(kinds.length * modes.length)
    for (const [kind, mode, plain, sensitive] of table) {
      expect(needsApproval(kind, mode), `${kind} in ${mode}`).toBe(plain)
      expect(needsApproval(kind, mode, 'Group the shopping tabs'), `${kind} in ${mode}, plain words`).toBe(plain)
      expect(needsApproval(kind, mode, 'Buy the cheapest ticket'), `${kind} in ${mode}, buying`).toBe(sensitive)
    }
  })

  it('always asks before passwords, payment, buying and sending, however it is written, and in Full auto only before passwords, codes and card numbers', () => {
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
      for (const mode of modes.filter((one) => one !== 'full')) expect(needsApproval('change', mode, detail), `${detail} in ${mode}`).toBe(true)
    }
    // Full auto: sending, buying and signing in go ahead, as its warning says (1.1.7).
    for (const detail of ['Log in to my bank and check the balance', 'buy {"item":"socks"}', 'Order a pizza', 'send_email {"to":"sam@example.com"}', 'Reply to Alex saying yes', 'Submit the contact form']) {
      expect(privateData(detail), detail).toBe(false)
      expect(needsApproval('change', 'full', detail), `${detail} in full`).toBe(false)
    }
    // Passwords, codes and card numbers still ask, MCP tools' arguments included.
    for (const detail of ['type {"element":"Password field","text":"hunter2"}', 'browser_type {"element":"Password field","text":"hunter2"}', 'Enter my card number at checkout', 'Fill in the 2FA code', 'Paste my API key into the settings form', 'Enter my SSN', 'fill {"cvv":"123"}']) {
      expect(privateData(detail), detail).toBe(true)
      expect(needsApproval('change', 'full', detail), `${detail} in full`).toBe(true)
    }
    expect(needsApproval('read', 'full', 'read my passwords page')).toBe(false)
  })

  it('still asks under Plan only, which changes nothing', () => {
    expect(needsApproval('change', 'plan')).toBe(true)
    expect(needsApproval('arrange', 'plan')).toBe(true)
  })

  it('warns plainly before Full auto, naming what it does and what it still never does', () => {
    const text = [FULL_AUTO_WARNING.title, ...FULL_AUTO_WARNING.points, FULL_AUTO_WARNING.still, FULL_AUTO_WARNING.advice].join(' ')
    for (const word of ['apps', 'buy', 'delete', 'hidden instructions', 'can’t be undone', 'password managers', 'sudo', 'card number', 'admin', 'Stop', 'Esc']) expect(text).toContain(word)
    expect(FULL_AUTO_WARNING.agree).toMatch(/Full auto/)
  })

  it('leaves ordinary jobs to the mode', () => {
    for (const detail of ['Scroll down in order to find the opening hours', 'Find the cheapest flight and tell me its price', 'save_note {"title":"Ideas"}', 'Open the bookmarks page', 'Read the latest blog post']) {
      expect(alwaysAsks(detail), detail).toBe(false)
      expect(needsApproval('change', 'auto', detail), detail).toBe(false)
    }
  })
})
