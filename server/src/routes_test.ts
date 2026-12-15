import { assertEquals, assertRejects, assertThrows } from 'jsr:@std/assert@1'
import { loadRoutes, shuffleByWeight, type Route } from './routes.ts'
import { createRouteUpstream, createRouter, NoVisionError, type Upstream, type UpstreamEvent, type UpstreamRequest } from './upstream.ts'

const fromEnv = (values: Record<string, string>) => (name: string) => values[name]

const route = (id: number, weight = 1, vision = false): Route => ({ id, apiKey: `k${id}`, model: `m${id}`, format: 'openai', weight, vision })

const request = { system: '', messages: [{ role: 'user' as const, content: 'Hi' }], maxTokens: 10 }

const collect = async (upstream: Upstream, sent: UpstreamRequest = request) => {
  const events: UpstreamEvent[] = []
  for await (const event of upstream.stream(sent, new AbortController().signal)) events.push(event)
  return events
}

const PICTURE = { mediaType: 'image/png' as const, data: 'iVBORw0KGgo=' }
const withPicture = { ...request, messages: [{ role: 'user' as const, content: 'What is this?', images: [PICTURE] }] }

const named = (text: string): Upstream => ({
  async *stream() {
    yield { type: 'text', text }
    yield { type: 'done', inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }
  }
})

const broken: Upstream = {
  // deno-lint-ignore require-yield
  async *stream() {
    throw new Error('rate limited')
  }
}

Deno.test('reads numbered routes with gaps and defaults', () => {
  const routes = loadRoutes(fromEnv({
    API_KEY_1: 'a',
    MODEL_1: 'claude-opus-5-5',
    REASONING_1: 'low',
    API_KEY_3: 'b',
    MODEL_3: 'gpt',
    BASE_URL_3: 'https://gateway.dev/v1',
    WEIGHTING_3: '4'
  }))
  assertEquals(routes, [
    { id: 1, apiKey: 'a', model: 'claude-opus-5-5', format: 'anthropic', weight: 1, vision: true, reasoning: 'low' },
    { id: 3, apiKey: 'b', model: 'gpt', format: 'openai', weight: 4, vision: false, baseUrl: 'https://gateway.dev/v1' }
  ])
})

Deno.test('a route takes pictures if its model is Claude, or VISION_n says so', () => {
  const routes = loadRoutes(fromEnv({ API_KEY_1: 'a', MODEL_1: 'claude', API_KEY_2: 'b', MODEL_2: 'gpt', BASE_URL_2: 'https://gw.dev/v1', VISION_2: 'true', API_KEY_3: 'c', MODEL_3: 'claude', VISION_3: 'false' }))
  assertEquals(routes.map((r) => r.vision), [true, true, false])
  assertThrows(() => loadRoutes(fromEnv({ API_KEY_1: 'a', MODEL_1: 'm', VISION_1: 'yes' })), Error, 'VISION_1')
})

Deno.test('a request with pictures only goes to routes that see them, and fails if none does', async () => {
  const router = createRouter([route(1, 100), route(2, 1, true)], (r) => named(`route ${r.id}`), () => 0)
  assertEquals(router.vision, true)
  assertEquals((await collect(router, withPicture))[0], { type: 'text', text: 'route 2' })
  assertEquals((await collect(router))[0], { type: 'text', text: 'route 1' })
  const blind = createRouter([route(1), route(2)], (r) => named(`route ${r.id}`))
  assertEquals(blind.vision, false)
  await assertRejects(() => collect(blind, withPicture), NoVisionError)
})

Deno.test('OpenAI-format routes send pictures inline, and a tool’s pictures after its results', async () => {
  let body: { messages?: unknown[] } = {}
  const fake = ((_url: string, init: RequestInit) => {
    body = JSON.parse(init.body as string)
    return Promise.resolve(new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'))
  }) as typeof fetch
  const messages = [
    { role: 'user' as const, content: 'What is this?', images: [PICTURE] },
    { role: 'assistant' as const, content: '', toolCalls: [{ id: 'c1', name: 'use_app', arguments: '{"action":"look"}' }] },
    { role: 'user' as const, content: '(Pictures from the tool results above.)', images: [PICTURE], toolResults: [{ id: 'c1', content: 'Here it is.' }] }
  ]
  await collect(createRouteUpstream(route(1, 1, true), fake), { ...request, messages })
  const picture = { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }
  assertEquals(body.messages, [
    { role: 'user', content: [{ type: 'text', text: 'What is this?' }, picture] },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'use_app', arguments: '{"action":"look"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'Here it is.' },
    { role: 'user', content: [{ type: 'text', text: '(Pictures from the tool results above.)' }, picture] }
  ])
})

Deno.test('rejects bad setups at startup', () => {
  assertThrows(() => loadRoutes(fromEnv({})), Error, 'API_KEY_1')
  assertThrows(() => loadRoutes(fromEnv({ API_KEY_1: 'a' })), Error, 'MODEL_1')
  assertThrows(() => loadRoutes(fromEnv({ API_KEY_1: 'a', MODEL_1: 'm', WEIGHTING_1: '-1' })), Error, 'WEIGHTING_1')
  assertThrows(() => loadRoutes(fromEnv({ API_KEY_1: 'a', MODEL_1: 'm', FORMAT_1: 'x' })), Error, 'FORMAT_1')
})

Deno.test('a weight of zero switches a route off', () => {
  const routes = loadRoutes(fromEnv({ API_KEY_1: 'a', MODEL_1: 'm', WEIGHTING_1: '0', API_KEY_2: 'b', MODEL_2: 'n' }))
  assertEquals(routes.map((r) => r.id), [2])
})

Deno.test('picks routes in proportion to their weight', () => {
  const routes = [route(1, 1), route(2, 3)]
  const counts = { 1: 0, 2: 0 }
  let seed = 0
  const random = () => (seed = (seed * 16807 + 1) % 2147483647) / 2147483647
  for (let i = 0; i < 4000; i++) counts[shuffleByWeight(routes, random)[0]!.id as 1 | 2]++
  const share = counts[2] / 4000
  assertEquals(share > 0.7 && share < 0.8, true)
})

Deno.test('one route is used directly, without randomness', async () => {
  const router = createRouter([route(1)], () => named('only'), () => {
    throw new Error('random should not be called')
  })
  assertEquals((await collect(router))[0], { type: 'text', text: 'only' })
})

Deno.test('moves to the next route if one fails before any text', async () => {
  const router = createRouter([route(1), route(2)], (r) => (r.id === 1 ? broken : named('second')), () => 0)
  assertEquals((await collect(router))[0], { type: 'text', text: 'second' })
})

Deno.test('does not retry once text has been sent, or when all fail', async () => {
  const partial: Upstream = {
    async *stream() {
      yield { type: 'text', text: 'half' }
      throw new Error('dropped')
    }
  }
  await assertRejects(() => collect(createRouter([route(1), route(2)], (r) => (r.id === 1 ? partial : named('x')), () => 0)))
  await assertRejects(() => collect(createRouter([route(1), route(2)], () => broken)))
})

Deno.test('OpenAI-format routes send key, model and reasoning, and parse the stream', async () => {
  let sent: { url: string; body: Record<string, unknown>; auth: string | null } | undefined
  const fake = ((url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(init.body as string), auth: new Headers(init.headers).get('authorization') }
    return Promise.resolve(new Response(
      'data: {"choices":[{"delta":{"content":"He"}}]}\n\ndata: {"choices":[{"delta":{"content":"y"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":2,"completion_tokens":3}}\n\ndata: [DONE]\n\n'
    ))
  }) as typeof fetch
  const events = await collect(createRouteUpstream({ ...route(1), baseUrl: 'https://gw.dev/v1/', reasoning: 'high' }, fake))
  assertEquals(events, [
    { type: 'text', text: 'He' },
    { type: 'text', text: 'y' },
    { type: 'done', inputTokens: 2, outputTokens: 3, stopReason: 'stop' }
  ])
  assertEquals(sent?.url, 'https://gw.dev/v1/chat/completions')
  assertEquals(sent?.auth, 'Bearer k1')
  assertEquals(sent?.body.model, 'm1')
  assertEquals(sent?.body.reasoning_effort, 'high')
})

Deno.test('OpenAI-format routes skip a garbled line and read a last line with no newline', async () => {
  const fake = (() => Promise.resolve(new Response(
    'data: {"choices":[{"delta":{"content":"He"}}]}\n\ndata: {"choices":[{"delta":\n\ndata: {"choices":[{"delta":{"content":"y"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":2,"completion_tokens":3}}'
  ))) as typeof fetch
  assertEquals(await collect(createRouteUpstream(route(1), fake)), [
    { type: 'text', text: 'He' },
    { type: 'text', text: 'y' },
    { type: 'done', inputTokens: 2, outputTokens: 3, stopReason: 'stop' }
  ])
})

Deno.test('OpenAI-format routes keep apart two tool calls a gateway numbers 0 both times', async () => {
  const chunks = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'read', arguments: '{"path":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a"}' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'b', function: { name: 'read', arguments: '{"path":"b"}' } }] }, finish_reason: 'tool_calls' }] }
  ]
  const fake = (() => Promise.resolve(new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'))) as typeof fetch
  assertEquals(await collect(createRouteUpstream(route(1), fake)), [
    { type: 'tool', call: { id: 'a', name: 'read', arguments: '{"path":"a"}' } },
    { type: 'tool', call: { id: 'b', name: 'read', arguments: '{"path":"b"}' } },
    { type: 'done', inputTokens: 0, outputTokens: 0, stopReason: 'tool_calls' }
  ])
})

Deno.test('an error sent inside an OpenAI-format stream fails the route, so the next one is tried', async () => {
  const failing = (() => Promise.resolve(new Response('data: {"error":{"message":"overloaded","code":502}}\n\ndata: [DONE]\n\n'))) as typeof fetch
  await assertRejects(() => collect(createRouteUpstream(route(1), failing)))
  const router = createRouter([route(1), route(2)], (r) => (r.id === 1 ? createRouteUpstream(r, failing) : named('second')), () => 0)
  assertEquals((await collect(router))[0], { type: 'text', text: 'second' })
})

Deno.test('Claude routes leave out a turn where the model said nothing, which Claude refuses anywhere but last', async () => {
  let sent: { messages?: unknown } = {}
  const events = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: 'message_stop' }
  ]
  const real = globalThis.fetch
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent = JSON.parse(init.body as string)
    return Promise.resolve(new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } }))
  }) as typeof fetch
  try {
    const upstream = createRouteUpstream({ ...route(1), format: 'anthropic', baseUrl: 'https://claude.test' })
    const messages = [
      { role: 'user' as const, content: 'Fix it' },
      { role: 'assistant' as const, content: '' },
      { role: 'user' as const, content: 'Well?' },
      { role: 'assistant' as const, content: '\n\n', toolCalls: [{ id: 'c1', name: 'read', arguments: '{"path":"a"}' }] },
      { role: 'user' as const, content: '', toolResults: [{ id: 'c1', content: 'text' }], images: [PICTURE] },
      { role: 'assistant' as const, content: 'A chart.' },
      { role: 'user' as const, content: 'And this?', images: [PICTURE] }
    ]
    for await (const _ of upstream.stream({ ...request, messages }, new AbortController().signal)) {
      // Only the request matters here.
    }
  } finally {
    globalThis.fetch = real
  }
  assertEquals(sent.messages, [
    { role: 'user', content: 'Fix it' },
    { role: 'user', content: 'Well?' },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 'read', input: { path: 'a' } }] },
    // Pictures go as base64 blocks: in the results' own turn, after them, and beside the person's words.
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'text' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }] },
    { role: 'assistant', content: 'A chart.' },
    { role: 'user', content: [{ type: 'text', text: 'And this?' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }] }
  ])
})
