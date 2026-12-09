import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))
const { isAssistantRequest } = await import('./ipc')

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
