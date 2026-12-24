import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { errorForStatus, type ChatEvent, type ChatRequest, type ToolUse } from '@scbrowser/ai'
import { CONTINUE_PROMPT, takeBack, withDocuments, type AssistantEvent, type AssistantRequest, type ChatPermission } from '@scbrowser/shared'

/** What the fake model says, request by request, and every request it was sent. */
const model = vi.hoisted(() => ({ turns: [] as ((request: ChatRequest) => ChatEvent[])[], requests: [] as ChatRequest[], searched: [] as string[], searching: null as (() => unknown) | null }))

vi.mock('electron', () => ({}))
// PDFs are read in a utility process, which only Electron has.
vi.mock('./pdfText', () => ({ parsePdf: async () => null, readPdf: async () => null }))
// Searches stay on this computer: the fake records what was asked.
vi.mock('./webSearch', () => ({ webContext: async (query: string) => (model.searched.push(query), await model.searching?.(), []), readResult: async () => null }))
vi.mock('@scbrowser/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@scbrowser/ai')>()),
  createProvider: () => ({
    listModels: async () => [],
    async *chat(request: ChatRequest): AsyncGenerator<ChatEvent> {
      model.requests.push({ ...request, messages: [...request.messages] })
      // A loop that never ends fails the test instead of hanging it.
      if (model.requests.length > 200) throw new Error('The model was asked too many times.')
      if (request.signal?.aborted) throw new DOMException('Stopped', 'AbortError')
      const turn = model.turns.shift() ?? (() => [{ type: 'text', text: 'Done.' }, { type: 'stop', reason: 'end_turn' }] as ChatEvent[])
      for (const event of turn(request)) yield event
    }
  })
}))

const { AiService } = await import('./service')
const { MAX_CHAT_TOOL_ROUNDS, MAX_CHAT_TOOL_ROUNDS_EVER, ROUND_LIMIT_NOTE, LAST_ROUND_NOTE } = await import('./chatTools')

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'chat-service-'))
  model.turns = []
  model.requests = []
  model.searched = []
  model.searching = null
})
afterEach(() => rm(dir, { recursive: true, force: true }))

let calls = 0
const call = (name: string, input: unknown): ChatEvent[] => [
  { type: 'tool', use: { id: `call-${++calls}`, name, input } satisfies ToolUse },
  { type: 'stop', reason: 'tool_use' }
]

function service(mcp?: { name: string; readOnly: boolean; calls: string[] }, page?: unknown, extra: { apps?: unknown; model?: string; tools?: () => Promise<unknown>; hosted?: { tools: boolean; vision: boolean; maxTools?: number } } = {}) {
  const tabs = [{ id: 1, title: 'News', url: 'https://news.example/', active: true, group: null, pinned: false }]
  const store = {
    roles: () => ({ chat: { providerId: 'p', model: extra.model ?? 'm' } }),
    provider: () => ({ id: 'p', name: 'Fake', protocol: 'openai', baseUrl: 'http://127.0.0.1:9/v1', models: [], firstParty: false, ...(extra.hosted ? { hosted: true } : {}) }),
    hostedFeatures: () => extra.hosted ?? null,
    hostedFeaturesFresh: async () => extra.hosted ?? null,
    secret: async () => ({ apiKey: '', headers: {} }),
    disabledHosts: () => [],
    addUsage: () => undefined,
    memory: () => []
  }
  const ai = new AiService(store as never, () => undefined, () => null, {
    dir,
    keep: () => false,
    ...(extra.apps ? { apps: extra.apps as never } : {}),
    ...(extra.tools ? { mcp: { tools: extra.tools as never, call: extra.tools as never } } : {}),
    ...(mcp
      ? {
          mcp: {
            tools: async () => [{ server: 'notes', readOnly: mcp.readOnly, spec: { name: mcp.name, description: '', parameters: {} } }],
            call: async (_folder: string, name: string) => (mcp.calls.push(name), { ok: true, output: 'Saved.', images: [] })
          }
        }
      : {}),
    chatBrowser: {
      tabs: () => tabs,
      open: (url: string) => (tabs.push({ id: 2, title: '', url, active: false, group: null, pinned: false }), 2),
      activate: () => undefined,
      close: () => undefined,
      group: () => undefined,
      bookmark: () => true,
      readLater: () => true,
      page: async () => page as never
    }
  })
  return { ai, tabs }
}

const request = (permission?: unknown): AssistantRequest => ({ messages: [{ role: 'user', content: 'Open a.example and tell me my tabs.' }], tabId: null, includePage: false, extraTabIds: [], selection: null, ...(permission === undefined ? {} : { permission: permission as ChatPermission }) })

/** Sends one message, answering every approval yes, and gives back what was shown. */
async function send(ai: InstanceType<typeof AiService>, body: AssistantRequest, onApproval?: (event: Extract<AssistantEvent, { type: 'approval' }>) => void): Promise<AssistantEvent[]> {
  const events: AssistantEvent[] = []
  await ai.send('stream', body, (event) => {
    events.push(event)
    if (event.type === 'approval') (onApproval ?? ((asked) => setTimeout(() => ai.answerApproval(asked.approvalId, true), 1)))(event)
  })
  return events
}

describe('retry with another model (1.1.7)', () => {
  it('answers this reply on the model it names, and the chat model otherwise', async () => {
    const { ai } = service()
    model.turns = [() => [{ type: 'text', text: 'Hi.' }, { type: 'stop', reason: 'end_turn' }], () => [{ type: 'text', text: 'Hi.' }, { type: 'stop', reason: 'end_turn' }]]
    await send(ai, { ...request('ask'), model: { providerId: 'p', model: 'other-model' } })
    await send(ai, request('ask'))
    expect(model.requests.map((one) => one.model)).toEqual(['other-model', 'm'])
  })

  it('runs every tool unasked under Full auto, and tells the model so', async () => {
    const { ai, tabs } = service()
    model.turns = [() => call('open_tab', { url: 'https://shop.example/checkout' }), () => call('close_tabs', { ids: [1] }), () => [{ type: 'text', text: 'Done.' }, { type: 'stop', reason: 'end_turn' }]]
    const events = await send(ai, request('full'))
    expect(events.filter((event) => event.type === 'approval')).toEqual([])
    expect(model.requests[0]!.system).toContain('The person chose Full auto')
    expect(tabs.map((tab) => tab.url)).toContain('https://shop.example/checkout')
  })
})

it('searches the web for the person’s own words, never for the text of a document sent with them', async () => {
  const { ai } = service()
  const question = { role: 'user' as const, content: withDocuments('Is this salary usual?', [{ name: 'payslip.pdf', text: 'Jane Doe, account 12345678' }]) }
  await send(ai, { ...request('ask'), webSearch: true, messages: [question] })
  // Asked to carry on after a cut-off reply, it's still the question that's looked up.
  await send(ai, { ...request('ask'), webSearch: true, messages: [question, { role: 'assistant', content: 'It is' }, { role: 'user', content: CONTINUE_PROMPT }] })
  expect(model.searched).toEqual(['Is this salary usual?', 'Is this salary usual?'])
  // The document still reaches the model, which was asked about it.
  expect(JSON.stringify(model.requests[0]!.messages)).toContain('account 12345678')
})

describe('trying again when the provider fails (1.2.2)', () => {
  beforeEach(() => {
    vi.stubEnv('SCB_E2E', '1')
    vi.stubEnv('SCB_AI_RETRY', '0.01,0.01,0.01')
  })
  afterEach(() => vi.unstubAllEnvs())

  const words = (...pieces: string[]): ChatEvent[] => [...pieces.map((text) => ({ type: 'text' as const, text })), { type: 'stop', reason: 'end_turn' }]
  /** A reply that says this much and then breaks off. */
  const breaking = (error: Error, ...events: ChatEvent[]) =>
    function* () {
      yield* events
      throw error
    } as unknown as () => ChatEvent[]
  /** What the chat shows once these have all come, as the page and the side panel work it out. */
  const shown = (events: AssistantEvent[]) =>
    events.reduce(
      (seen, event) => {
        if (event.type === 'text') return { ...seen, text: seen.text + event.text }
        if (event.type === 'reasoning') return { ...seen, thinking: seen.thinking + event.text }
        if (event.type === 'restart') return { text: takeBack(seen.text, event.dropText), thinking: takeBack(seen.thinking, event.dropReasoning) }
        return seen
      },
      { text: '', thinking: '' }
    )
  const kinds = (events: AssistantEvent[]) => events.map((event) => (event.type === 'retrying' ? `retrying:${event.seconds > 0 ? 'wait' : 'go'}` : event.type))

  it('asks again after a moment, saying why, and the reply comes as if nothing had happened', async () => {
    const { ai } = service()
    model.turns = [breaking(errorForStatus(500, 'Fake')), breaking(errorForStatus(429, 'Fake')), () => words('All ', 'well.')]
    const events = await send(ai, request('ask'))
    expect(kinds(events)).toEqual(['retrying:wait', 'retrying:go', 'retrying:wait', 'retrying:go', 'text', 'text', 'done'])
    expect(events.filter((event) => event.type === 'retrying').map((event) => (event as { why: string }).why)).toEqual(['Fake had a problem', 'Fake had a problem', 'Fake is busy', 'Fake is busy'])
    expect(shown(events).text).toBe('All well.')
  })

  it('a reply that breaks off part-way stays until the next one replaces it', async () => {
    const { ai } = service()
    model.turns = [
      breaking(new Error('net::ERR_CONNECTION_RESET'), { type: 'reasoning', text: 'Hmm, ' }, { type: 'text', text: 'The answer is for' }),
      // Fails before a word: what the first one said still stands.
      breaking(errorForStatus(502, 'Fake')),
      () => [{ type: 'reasoning', text: 'Right.' }, ...words('The answer is 42.')]
    ]
    const events = await send(ai, request('ask'))
    const second = events.findLastIndex((event) => event.type === 'retrying')
    expect(shown(events.slice(0, second + 1))).toEqual({ text: 'The answer is for', thinking: 'Hmm, ' })
    expect(shown(events)).toEqual({ text: 'The answer is 42.', thinking: 'Right.' })
    expect(events.at(-1)?.type).toBe('done')
  })

  it('takes back only the round that broke, and runs each tool once', async () => {
    const { ai, tabs } = service()
    model.turns = [
      () => [{ type: 'text', text: 'Opening it.' }, ...call('open_tab', { url: 'https://a.example/' })],
      breaking(errorForStatus(500, 'Fake'), { type: 'text', text: 'It’s op' }),
      // The next go says nothing first and uses a tool: the broken words go all the same.
      () => call('list_tabs', {}),
      () => words('Done.')
    ]
    const events = await send(ai, request('auto'))
    expect(tabs.filter((tab) => tab.url === 'https://a.example/')).toHaveLength(1)
    expect(shown(events).text).toBe('Opening it.\n\nDone.')
    // The broken words never reach the model.
    expect(JSON.stringify(model.requests.at(-1)!.messages)).not.toContain('It’s op')
  })

  it('gives up after three more goes, keeping what there was of the reply', async () => {
    const { ai } = service()
    model.turns = Array.from({ length: 4 }, (_, i) => breaking(errorForStatus(500, 'Fake'), ...(i === 0 ? [{ type: 'text' as const, text: 'Half a' }] : [])))
    const events = await send(ai, request('ask'))
    expect(model.requests).toHaveLength(4)
    expect(events.at(-1)).toMatchObject({ type: 'error', message: 'Fake had a problem. Try again in a moment.' })
    expect(shown(events).text).toBe('Half a')
  })

  it('doesn’t where it wouldn’t help', async () => {
    const { ai } = service()
    model.turns = [breaking(errorForStatus(401, 'Fake'))]
    const events = await send(ai, request('ask'))
    expect(model.requests).toHaveLength(1)
    expect(kinds(events)).toEqual(['error'])
  })

  it('a reply with nothing in it gets one more go', async () => {
    const { ai } = service()
    const nothing = (reason: string) => () => [{ type: 'stop', reason }] as ChatEvent[]
    model.turns = [nothing('end_turn'), () => words('Here.')]
    expect(shown(await send(ai, request('ask'))).text).toBe('Here.')
    model.requests = []
    model.turns = [nothing('end_turn'), nothing('end_turn')]
    expect((await send(ai, request('ask'))).at(-1)).toMatchObject({ type: 'done' })
    expect(model.requests).toHaveLength(2)
    // Out of room: the same again would only cost the same again.
    model.requests = []
    model.turns = [nothing('max_tokens')]
    await send(ai, request('ask'))
    expect(model.requests).toHaveLength(1)
  })

  it('Stop ends the wait', async () => {
    vi.stubEnv('SCB_AI_RETRY', '30')
    const { ai } = service()
    model.turns = [breaking(errorForStatus(500, 'Fake'))]
    const events: AssistantEvent[] = []
    const started = Date.now()
    await ai.send('stream', request('ask'), (event) => {
      events.push(event)
      if (event.type === 'retrying') setTimeout(() => ai.cancel('stream'), 5)
    })
    expect(Date.now() - started).toBeLessThan(5000)
    expect(kinds(events)).toEqual(['retrying:wait', 'done'])
    expect(events.at(-1)).toMatchObject({ stopReason: 'cancelled' })
    expect(model.requests).toHaveLength(1)
  })
})

it('sends scTerra AI no more tools than its server takes, or it would turn the request down and the model go without any', async () => {
  const tools = async () => Array.from({ length: 40 }, (_, index) => ({ server: 'files', readOnly: true, spec: { name: `mcp__files__${index}`, description: '', parameters: {} } }))
  const names = async (hosted: { tools: boolean; vision: boolean; maxTools?: number }) => {
    model.requests = []
    await send(service(undefined, undefined, { tools, hosted }).ai, request('ask'))
    return model.requests[0]!.tools!.map((tool) => tool.name)
  }
  const old = await names({ tools: true, vision: false })
  expect(old).toHaveLength(32)
  expect(old).toEqual(expect.arrayContaining(['write_report', 'web_search', 'act_on_page', 'mcp__files__0']))
  expect((await names({ tools: true, vision: false, maxTools: 128 })).filter((name) => name.startsWith('mcp__'))).toHaveLength(40)
})

describe('stopping before the model is asked (debug pass)', () => {
  it('still ends with done when Stop is pressed while the web is searched, so the chat isn’t left streaming', async () => {
    const { ai } = service()
    model.searching = () => ai.cancel('stream')
    const events = await send(ai, { ...request('ask'), webSearch: true })
    expect(model.searched).toHaveLength(1)
    expect(model.requests).toEqual([])
    expect(events.at(-1)).toEqual({ streamId: 'stream', type: 'done', stopReason: 'cancelled' })
  })

  it('stops at once while a page is still being read or the web searched, however long that takes', async () => {
    const { ai } = service()
    model.searching = () => new Promise<never>(() => undefined)
    setTimeout(() => ai.cancel('stream'), 5)
    const events = await send(ai, { ...request('ask'), webSearch: true })
    expect(events).toEqual([{ streamId: 'stream', type: 'done', stopReason: 'cancelled' }])
    expect(model.requests).toEqual([])
  })

  it('stops at once while an MCP server is still starting, or a tool is still looking something up', async () => {
    const forever = new Promise<never>(() => undefined)
    const { ai } = service(undefined, undefined, { tools: () => forever })
    const starting = send(ai, request('ask'))
    setTimeout(() => ai.cancel('stream'), 5)
    expect(await starting).toEqual([{ streamId: 'stream', type: 'done', stopReason: 'cancelled' }])
    expect(model.requests).toEqual([])

    const { ai: other } = service()
    model.searching = () => (setTimeout(() => other.cancel('stream'), 5), forever)
    model.turns = [() => call('web_search', { query: 'opening hours' })]
    expect((await send(other, request('ask'))).at(-1)).toEqual({ streamId: 'stream', type: 'done', stopReason: 'cancelled' })
    expect(model.requests).toHaveLength(1)
  })

  it('stops at once when Stop is pressed while tabs to read are still waking, and asks the model nothing', async () => {
    const { ai } = service()
    const events: AssistantEvent[] = []
    // A sleeping tab can take up to 15 seconds to load; Stop has to count from the moment it's pressed.
    const waking = new Promise<void>(() => undefined)
    const sending = ai.send('stream', request('full'), (event) => events.push(event), { before: () => waking })
    await new Promise((resolve) => setTimeout(resolve, 5))
    ai.cancel('stream')
    await sending
    expect(model.requests).toEqual([])
    expect(events).toEqual([{ streamId: 'stream', type: 'done', stopReason: 'cancelled' }])
  })
})

describe('the assistant acting in the browser', () => {
  for (const [permission, approvals] of [[undefined, 1], ['ask', 1], ['edits', 0], ['auto', 0], ['everything', 1]] as const) {
    it(`opens a tab and lists the tabs, asking ${approvals ? 'first' : 'nothing'} in ${permission ?? 'the default'} mode`, async () => {
      const { ai, tabs } = service()
      model.turns = [() => call('open_tab', { url: 'https://a.example/' }), () => call('list_tabs', {}), () => [{ type: 'text', text: 'Opened it.' }, { type: 'stop', reason: 'end_turn' }]]
      const events = await send(ai, request(permission))
      expect(events.filter((event) => event.type === 'approval')).toHaveLength(approvals)
      expect(tabs.map((tab) => tab.url)).toEqual(['https://news.example/', 'https://a.example/'])
      const listed = model.requests[2]!.messages.at(-1)!.toolResults![0]!
      expect(listed.output).toContain('- id 2 | (no title) | https://a.example/')
      expect(model.requests[0]!.tools!.map((tool) => tool.name)).toContain('act_on_page')
      expect(model.requests[0]!.system).toContain(permission === 'auto' ? 'The person chose Auto:' : permission === 'edits' ? 'The person chose Auto-edit' : 'The person chose Ask first')
      expect(events.at(-1)).toEqual({ streamId: 'stream', type: 'done', stopReason: 'end_turn' })
    })
  }

  it('ends with a plain message once every round of tools is used, rather than going on or stopping silently', async () => {
    const { ai } = service()
    model.turns = Array.from({ length: 40 }, (_, round) => () => call('web_search', { query: `round ${round}` }))
    // At the limit it asks whether to keep going (1.1.7); a no ends it as before.
    const events = await send(ai, request('auto'), (asked) => setTimeout(() => ai.answerApproval(asked.approvalId, false), 1))
    expect(events.filter((event) => event.type === 'approval').map((event) => (event as { text: string }).text)).toEqual([`Keep going? It has taken ${MAX_CHAT_TOOL_ROUNDS} rounds of tools on this so far.`])
    expect(model.requests).toHaveLength(MAX_CHAT_TOOL_ROUNDS + 1)
    // The last round with tools tells the model so; the round after offers none of them.
    expect(model.requests[MAX_CHAT_TOOL_ROUNDS]!.messages.at(-1)!.content).toBe(LAST_ROUND_NOTE)
    expect(model.requests[MAX_CHAT_TOOL_ROUNDS]!.tools!.map((tool) => tool.name)).not.toContain('web_search')
    expect(model.searched).toHaveLength(MAX_CHAT_TOOL_ROUNDS)
    const said = events.filter((event): event is Extract<AssistantEvent, { type: 'text' }> => event.type === 'text').map((event) => event.text).join('')
    expect(said).toBe(ROUND_LIMIT_NOTE)
    expect(events.at(-1)).toMatchObject({ type: 'done' })
  })

  it('keeps going past the limit after a yes, and by itself under Full auto, up to the most ever (1.1.7)', async () => {
    const { ai } = service()
    model.turns = [...Array.from({ length: MAX_CHAT_TOOL_ROUNDS + 5 }, (_, round) => () => call('web_search', { query: `round ${round}` })), () => [{ type: 'text', text: 'Found it.' }, { type: 'stop', reason: 'end_turn' }]]
    const events = await send(ai, request('auto'))
    expect(events.filter((event) => event.type === 'approval')).toHaveLength(1)
    expect(model.searched).toHaveLength(MAX_CHAT_TOOL_ROUNDS + 5)
    expect(events.filter((event) => event.type === 'text').map((event) => (event as { text: string }).text).join('')).toBe('Found it.')
    model.searched = []
    model.requests = []
    model.turns = Array.from({ length: MAX_CHAT_TOOL_ROUNDS_EVER + 10 }, (_, round) => () => call('web_search', { query: `again ${round}` }))
    const full = await send(ai, request('full'))
    expect(full.filter((event) => event.type === 'approval')).toEqual([])
    expect(model.searched).toHaveLength(MAX_CHAT_TOOL_ROUNDS_EVER)
  })

  it('never asks to keep going in Plan only, which quick answers in the address bar and New Tab use: it ends as before (1.1.7)', async () => {
    const { ai } = service()
    model.turns = Array.from({ length: 40 }, (_, round) => () => call('web_search', { query: `round ${round}` }))
    const events = await send(ai, request('plan'))
    expect(events.filter((event) => event.type === 'approval')).toEqual([])
    expect(model.searched).toHaveLength(MAX_CHAT_TOOL_ROUNDS)
    expect(events.at(-1)).toMatchObject({ type: 'done' })
  })

  it('stops cleanly when stopped while asking: nothing else runs and no question is left waiting', async () => {
    const saved: string[] = []
    const { ai } = service({ name: 'mcp__notes__save', readOnly: false, calls: saved })
    model.turns = [() => [{ type: 'tool', use: { id: 'a', name: 'mcp__notes__save', input: { text: 'hi' } } }, { type: 'tool', use: { id: 'b', name: 'web_search', input: { query: 'after' } } }, { type: 'stop', reason: 'tool_use' }]]
    let asked = ''
    const events = await send(ai, request('ask'), (event) => {
      asked = event.approvalId
      setTimeout(() => ai.cancel('stream'), 1)
    })
    expect(events.map((event) => event.type)).toEqual(['approval', 'done'])
    expect(events.at(-1)).toMatchObject({ stopReason: 'cancelled' })
    expect(model.searched).toEqual([])
    expect(saved).toEqual([])
    // A late answer to the card finds nothing waiting.
    ai.answerApproval(asked, true)
    expect(saved).toEqual([])
    expect(model.requests).toHaveLength(1)
  })

  it('acts on a page through agent mode, clicking on its own in Auto, as the owner chose', async () => {
    const clicked: string[] = []
    const page = {
      isDestroyed: () => false,
      getURL: () => 'https://news.example/',
      getTitle: () => 'News',
      loadURL: async () => undefined,
      // The agent clicks with the real mouse, aimed by a script, then asks the page whether it got it (1.1.8).
      sendInputEvent: (event: { type: string }) => void (event.type === 'mouseDown' && clicked.push('click')),
      executeJavaScriptInIsolatedWorld: async (_world: number, scripts: { code: string }[]) => {
        if (scripts[0]!.code.includes('__scbElements = elements')) return { title: 'News', url: 'https://news.example/', text: 'Welcome', elements: [{ ref: 1, tag: 'a', type: '', name: 'Opening hours', sensitive: false }] }
        if (scripts[0]!.code.includes("why: 'gone'")) return { ok: true, x: 20, y: 10 }
        return true
      }
    }
    const { ai } = service(undefined, page)
    model.turns = [
      () => call('act_on_page', { task: 'Find the opening hours' }),
      () => [{ type: 'text', text: '{"action":"click","ref":1,"reason":"The hours are behind this link"}' }],
      () => [{ type: 'text', text: '{"action":"done","summary":"Open 9 to 5 on weekdays."}' }],
      () => [{ type: 'text', text: 'It’s open 9 to 5 on weekdays.' }, { type: 'stop', reason: 'end_turn' }]
    ]
    const events = await send(ai, request('auto'))
    // Nothing here always asks (no buying, sending or private details), so Auto doesn't stop to ask.
    expect(events.filter((event) => event.type === 'approval')).toEqual([])
    expect(clicked).toEqual(['click'])
    expect(model.requests[3]!.messages.at(-1)!.toolResults![0]!.output).toBe('Open 9 to 5 on weekdays.')
    const said = events.filter((event): event is Extract<AssistantEvent, { type: 'text' }> => event.type === 'text').map((event) => event.text).join('')
    expect(said).toBe('It’s open 9 to 5 on weekdays.')
    expect(events.filter((event) => event.type === 'step').map((event) => (event as { text: string }).text)).toEqual(['Acting on “News”', 'Click "Opening hours"'])
  })

  it('tells the model when a tool’s arguments came back unreadable, so it can send them again', async () => {
    const { ai, tabs } = service()
    model.turns = [() => call('open_tab', null), () => call('open_tab', { url: 'https://a.example/' })]
    await send(ai, request('auto'))
    expect(model.requests[1]!.messages.at(-1)!.toolResults![0]!.output).toMatch(/arguments for open_tab couldn't be read/)
    expect(tabs).toHaveLength(2)
  })
})

describe('apps, and why they aren’t there (bug scan after 1.1.3)', () => {
  const appsFake = (unavailable: string | null) => {
    const opened: { name: unknown; handOver: boolean }[] = []
    const apps = {
      unavailable: () => unavailable,
      open: async (name: unknown, context: { handOver?: boolean }) => (opened.push({ name, handOver: !!context.handOver }), { output: 'Calculator is starting.' }),
      use: async () => ({ output: 'used' }),
      end: () => undefined
    }
    return { apps, opened }
  }
  const ask = (content: string): AssistantRequest => ({ messages: [{ role: 'user', content }], tabId: null, includePage: false, extraTabIds: [], selection: null, permission: 'auto' })

  it('tells the model why when apps are off, so it says how to turn them on', async () => {
    const { apps } = appsFake('Using apps is turned off. The person can turn it on in Settings › AI › Let it use apps.')
    const { ai } = service(undefined, undefined, { apps })
    await send(ai, ask('Open Calculator.'))
    expect(model.requests[0]!.tools!.map((tool) => tool.name)).not.toContain('open_app')
    expect(model.requests[0]!.system).toContain('isn\'t available in this reply. Using apps is turned off. The person can turn it on in Settings › AI › Let it use apps.')
  })

  it('says nothing of the kind when apps can be used', async () => {
    const { apps } = appsFake(null)
    const { ai } = service(undefined, undefined, { apps, model: 'gpt-4o' })
    await send(ai, ask('Open Calculator.'))
    expect(model.requests[0]!.tools!.map((tool) => tool.name)).toEqual(expect.arrayContaining(['open_app', 'use_app']))
    expect(model.requests[0]!.system).not.toContain('isn\'t available in this reply')
  })

  it('lets a model that reads only text open an app for the person, and nothing more', async () => {
    const { apps, opened } = appsFake(null)
    const { ai } = service(undefined, undefined, { apps, model: 'deepseek-chat' })
    model.turns = [() => call('open_app', { name: 'Calculator' }), () => call('use_app', { action: 'look' }), () => [{ type: 'text', text: 'It’s open.' }, { type: 'stop', reason: 'end_turn' }]]
    await send(ai, ask('Open Calculator.'))
    const names = model.requests[0]!.tools!.map((tool) => tool.name)
    expect(names).toContain('open_app')
    expect(names).not.toContain('use_app')
    expect(model.requests[0]!.system).toContain('You can\'t see or work in apps with this model')
    expect(opened).toEqual([{ name: 'Calculator', handOver: true }])
    // Called anyway, use_app doesn't run.
    expect(model.requests[2]!.messages.at(-1)!.toolResults![0]!.output).toContain('use_app isn\'t offered')
  })

  it('takes as many steps in an app as the task needs, past the rounds other tools get, keeping only the newest pictures (after 1.1.4)', async () => {
    const used: unknown[] = []
    const apps = {
      unavailable: () => null,
      open: async () => ({ output: 'Calculator is open.', images: ['data:image/jpeg;base64,AAAA'] }),
      use: async (input: unknown) => (used.push(input), { output: 'Done.', images: ['data:image/jpeg;base64,BBBB'] }),
      end: () => undefined
    }
    const { ai } = service(undefined, undefined, { apps, model: 'gpt-4o' })
    const steps = MAX_CHAT_TOOL_ROUNDS + 15
    model.turns = [() => call('open_app', { name: 'Calculator' }), ...Array.from({ length: steps }, () => () => call('use_app', { action: 'look' })), () => [{ type: 'text', text: 'Done it.' }, { type: 'stop', reason: 'end_turn' }]]
    const events = await send(ai, ask('Add these up in Calculator.'))
    expect(used).toHaveLength(steps)
    const said = events.filter((event): event is Extract<AssistantEvent, { type: 'text' }> => event.type === 'text').map((event) => event.text).join('')
    expect(said).toBe('Done it.')
    // The last request carries pictures from the three newest rounds only; older ones say they were left out.
    const last = model.requests.at(-1)!.messages
    const withPictures = last.filter((message) => message.toolResults?.some((result) => result.images?.length))
    expect(withPictures).toHaveLength(3)
    expect(last.filter((message) => message.toolResults?.some((result) => /left out to save room/.test(result.output))).length).toBe(steps + 1 - 3)
  })

  it('only goes without tools for the session once going without works (1.1.6)', async () => {
    const { AiError } = await import('@scbrowser/ai')
    const { apps } = appsFake(null)
    const { ai } = service(undefined, undefined, { apps, model: 'too-long' })
    // A 400 that isn't about tools: the retry without them fails too, so the next reply still offers them.
    const tooLong = () => {
      throw new AiError('bad-request', 'Rejected. It said: maximum context length exceeded')
    }
    model.turns = [tooLong, tooLong]
    await send(ai, ask('A very long question.'))
    expect(model.requests[0]!.tools?.length).toBeGreaterThan(0)
    expect(model.requests[1]!.tools).toBeUndefined()
    model.turns = []
    await send(ai, ask('A short one.'))
    expect(model.requests.at(-1)!.tools?.length).toBeGreaterThan(0)
  })

  it('tells a model that turned tools down why it can’t open apps', async () => {
    const { AiError } = await import('@scbrowser/ai')
    const { apps } = appsFake(null)
    const { ai } = service(undefined, undefined, { apps, model: 'tool-shy' })
    model.turns = [
      () => {
        throw new AiError('bad-request', 'tools are not supported')
      }
    ]
    await send(ai, ask('Open Calculator.'))
    expect(model.requests[1]!.tools).toBeUndefined()
    expect(model.requests[1]!.system).toContain('This model doesn’t take tools, which opening an app needs.')
  })
})
