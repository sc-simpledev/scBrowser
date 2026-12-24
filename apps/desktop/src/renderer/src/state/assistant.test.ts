import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiStatus, AssistantEvent, AssistantPrompt } from '@scbrowser/shared'

/** The side panel's store, with the main process stood in for. */
const calls: { channel: string; args: unknown[] }[] = []
const listeners = new Map<string, (payload: never) => void>()
const answers: Record<string, unknown> = {}
vi.stubGlobal('window', {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  scb: {
    invoke: async (channel: string, ...args: unknown[]) => (calls.push({ channel, args }), answers[channel]),
    on: (channel: string, listener: (payload: never) => void) => (listeners.set(channel, listener), () => undefined)
  }
})
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined }))

const { useAssistant, connectAssistant } = await import('./assistant')
const { useTabs } = await import('./tabs')
const start = useAssistant.getState()

const event = (one: AssistantEvent) => listeners.get('ai:event')!(one as never)
const menu = (prompt: Partial<AssistantPrompt>) => listeners.get('ui:assistant-prompt')!({ text: '', selection: null, includePage: false, ...prompt } as never)
const sent = () => calls.filter((call) => call.channel === 'ai:send' || call.channel === 'ai:agent-start')
const settled = () => new Promise((done) => setTimeout(done, 5))

beforeEach(async () => {
  calls.length = 0
  answers['ai:status'] = { ready: true, model: 'm', disabledHosts: [] } as unknown as AiStatus
  useAssistant.setState(start, true)
  useTabs.setState({ activeId: 1, tabs: [{ id: 1, url: 'https://example.com/a' }] as never })
  connectAssistant()
  await settled()
})
afterEach(() => vi.clearAllMocks())

describe('a prompt from a menu', () => {
  it('is a question about the selection, even with Act on page left on', () => {
    useAssistant.setState({ agentMode: true })
    menu({ text: 'Explain this', selection: 'a hard sentence' })
    expect(sent().map((call) => call.channel)).toEqual(['ai:send'])
    expect(sent()[0]!.args[1]).toMatchObject({ selection: 'a hard sentence' })
    // Act on page is still on for what's typed next.
    expect(useAssistant.getState().agentMode).toBe(true)
  })

  it('is asked once the reply under way is over, rather than dropped', async () => {
    useAssistant.getState().send('First')
    menu({ text: 'Explain this', selection: 'a hard sentence' })
    expect(sent()).toHaveLength(1)
    const { streamId } = useAssistant.getState()
    event({ type: 'text', streamId: streamId!, text: 'One' })
    event({ type: 'done', streamId: streamId!, stopReason: null } as AssistantEvent)
    await settled()
    expect(sent()).toHaveLength(2)
    expect(sent()[1]!.args[1]).toMatchObject({ selection: 'a hard sentence', messages: [{ content: 'First' }, { content: 'One' }, { content: 'Explain this' }] })
  })

  it('is let go when the person starts another chat first', async () => {
    useAssistant.getState().send('First')
    menu({ text: 'Explain this', selection: 'a hard sentence' })
    useAssistant.getState().reset()
    await settled()
    expect(sent()).toHaveLength(1)
    expect(useAssistant.getState().turns).toEqual([])
  })
})

it('says a note wasn’t kept when there’s no room for it, rather than that it was', async () => {
  useAssistant.setState({ turns: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }] })
  answers['memory:add'] = null
  useAssistant.getState().settleRemember(1, true, 'Likes short answers')
  await settled()
  expect(useAssistant.getState().turns[1]!.remembered).toBe('full')
  answers['memory:add'] = { id: 'n1', text: 'Likes short answers', createdAt: 1 }
  useAssistant.getState().settleRemember(1, true, 'Likes short answers')
  await settled()
  expect(useAssistant.getState().turns[1]!.remembered).toBe('kept')
})
