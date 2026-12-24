import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))
const { isAssistantRequest, isTurns } = await import('./ipc')

const request = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ messages: [{ role: 'user', content: 'Tidy my tabs' }], tabId: null, includePage: false, extraTabIds: [], selection: null, ...extra })

describe('the assistant’s request, as the main process checks it', () => {
  it('keeps a known permission and reads anything else as Ask first', () => {
    for (const permission of ['ask', 'edits', 'auto']) {
      const sent = request({ permission })
      expect(isAssistantRequest(sent)).toBe(true)
      expect(sent.permission).toBe(permission)
    }
    for (const permission of [undefined, 'everything', 'AUTO', 3, null, { mode: 'auto' }]) {
      const sent = request(permission === undefined ? {} : { permission })
      expect(isAssistantRequest(sent), String(permission)).toBe(true)
      expect(sent.permission).toBe('ask')
    }
  })

  it('keeps Full auto, and a model for one reply only when it is well formed (1.1.7)', () => {
    const sent = request({ permission: 'full' })
    expect(isAssistantRequest(sent)).toBe(true)
    expect(sent.permission).toBe('full')
    expect(isAssistantRequest(request({ model: { providerId: 'p', model: 'gpt-x' } }))).toBe(true)
    for (const model of [{ providerId: 'p' }, { providerId: 'p', model: '  ' }, 'gpt-x', { providerId: 'p'.repeat(65), model: 'm' }, null]) expect(isAssistantRequest(request({ model })), JSON.stringify(model)).toBe(false)
  })

  it('still turns down a request that is wrong in other ways', () => {
    expect(isAssistantRequest(request({ messages: [], permission: 'auto' }))).toBe(false)
    expect(isAssistantRequest(request({ tabId: 'one', permission: 'auto' }))).toBe(false)
  })

  it('takes a known thinking level and nothing else', () => {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) expect(isAssistantRequest(request({ effort }))).toBe(true)
    for (const effort of ['turbo', 'HIGH', 3, null]) expect(isAssistantRequest(request({ effort })), String(effort)).toBe(false)
  })

  it('takes at most six photos in all, and only on the person’s messages', () => {
    const photo = 'data:image/png;base64,iVBORw0KGgo='
    expect(isAssistantRequest(request({ messages: [{ role: 'user', content: 'What is this?', images: Array(6).fill(photo) }] }))).toBe(true)
    expect(isAssistantRequest(request({ messages: [{ role: 'user', content: 'What is this?', images: Array(7).fill(photo) }] }))).toBe(false)
    expect(isAssistantRequest(request({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', images: [photo] }, { role: 'user', content: 'c' }] }))).toBe(false)
    expect(isAssistantRequest(request({ messages: [{ role: 'user', content: 'a', images: ['data:image/svg+xml;base64,PHN2Zz4='] }] }))).toBe(false)
  })
})

describe('a long chat still saves and answers (bug scan after 1.1.3)', () => {
  const turns = (count: number, content = 'A short message') => Array.from({ length: count }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content }))

  it('takes far more than the old 500 messages, to save and to send', () => {
    expect(isTurns(turns(600))).toBe(true)
    expect(isAssistantRequest(request({ messages: turns(601) }))).toBe(true)
    expect(isTurns(turns(2000))).toBe(true)
  })

  it('saves a reply given every tab it takes and a web search’s pages too', () => {
    const sources = Array.from({ length: 14 }, (_, index) => ({ n: index + 1, tabId: index < 9 ? index + 1 : null, title: `Page ${index + 1}`, url: `https://example.com/${index + 1}`, kind: 'page' }))
    expect(isTurns([{ role: 'user', content: 'Compare these' }, { role: 'assistant', content: 'They differ [1][14].', sources }])).toBe(true)
  })

  it('still has a bound, on the count and on everything the messages carry together', () => {
    expect(isTurns(turns(2001))).toBe(false)
    expect(isAssistantRequest(request({ messages: turns(2001) }))).toBe(false)
    const long = 'x'.repeat(1_500_000)
    expect(isTurns(turns(13, long))).toBe(true)
    expect(isTurns(turns(14, long))).toBe(false)
    expect(isAssistantRequest(request({ messages: turns(15, long) }))).toBe(false)
  })
})
