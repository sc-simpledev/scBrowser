import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { createHandler, PUBLIC_MODEL } from './app.ts'
import { loadConfig } from './config.ts'
import { clientAddress, Limiter, MemoryStore } from './limits.ts'
import type { Upstream } from './upstream.ts'

const replying = (log: unknown[] = []): Upstream => ({
  async *stream(request) {
    log.push(request)
    yield { type: 'text', text: 'Hello' }
    yield { type: 'done', inputTokens: 10, outputTokens: 5, stopReason: 'end_turn' }
  }
})

function setup(overrides: Record<string, string> = {}, upstream = replying(), now = () => 1_000_000) {
  const config = loadConfig((name) => overrides[name])
  const limiter = new Limiter(new MemoryStore(now), config, now)
  return { handle: createHandler({ config, limiter, upstream }), limiter }
}

const chat = (body: unknown = { messages: [{ role: 'user', content: 'Hi' }] }, headers: HeadersInit = {}) =>
  new Request('http://server/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify(body) })

Deno.test('streams a reply in OpenAI format', async () => {
  const { handle } = setup()
  const response = await handle(chat(), '1.1.1.1')
  assertEquals(response.status, 200)
  const body = await response.text()
  assertStringIncludes(body, '"content":"Hello"')
  assertStringIncludes(body, '"prompt_tokens":10')
  assert(body.trim().endsWith('data: [DONE]'))
})

Deno.test('lists only the public model', async () => {
  const { handle } = setup()
  const body = await (await handle(new Request('http://server/v1/models'), '1.1.1.1')).json()
  assertEquals(body.data.map((m: { id: string }) => m.id), [PUBLIC_MODEL])
})

Deno.test('ignores a client asking for a bigger reply or another model', async () => {
  const log: { maxTokens: number }[] = []
  const { handle } = setup({ MAX_OUTPUT_TOKENS: '100' }, replying(log))
  await (await handle(chat({ model: 'claude-fable-5-1', max_tokens: 999999, messages: [{ role: 'user', content: 'Hi' }] }), '1.1.1.1')).text()
  assertEquals(log[0]?.maxTokens, 100)
})

Deno.test('limits requests per minute, per address', async () => {
  const { handle } = setup({ REQUESTS_PER_MINUTE: '2' })
  await (await handle(chat(), '1.1.1.1')).text()
  await (await handle(chat(), '1.1.1.1')).text()
  const blocked = await handle(chat(), '1.1.1.1')
  assertEquals(blocked.status, 429)
  assertEquals(blocked.headers.get('retry-after'), '60')
  assertEquals((await handle(chat(), '2.2.2.2')).status, 200)
})

Deno.test('limits requests and tokens per day', async () => {
  const days = setup({ REQUESTS_PER_DAY: '1' })
  await (await days.handle(chat(), '1.1.1.1')).text()
  assertEquals(((await (await days.handle(chat(), '1.1.1.1')).json()) as { error: { code: string } }).error.code, 'daily_limit')

  const tokens = setup({ TOKENS_PER_DAY: '15' })
  await (await tokens.handle(chat(), '1.1.1.1')).text()
  await new Promise((r) => setTimeout(r, 0))
  assertEquals((await tokens.handle(chat(), '1.1.1.1')).status, 429)
})

Deno.test('a global budget stops everyone, returning 503', async () => {
  const { handle } = setup({ GLOBAL_TOKENS_PER_DAY: '15' })
  await (await handle(chat(), '1.1.1.1')).text()
  await new Promise((r) => setTimeout(r, 0))
  assertEquals((await handle(chat(), '9.9.9.9')).status, 503)
})

Deno.test('limits concurrent requests and frees the slot afterwards', async () => {
  let finish = () => {}
  const held = new Promise<void>((resolve) => (finish = resolve))
  const slow: Upstream = {
    async *stream() {
      await held
      yield { type: 'done', inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }
    }
  }
  const { handle } = setup({ CONCURRENT_PER_IP: '1' }, slow)
  const first = await handle(chat(), '1.1.1.1')
  assertEquals((await handle(chat(), '1.1.1.1')).status, 429)
  finish()
  await first.text()
  assertEquals((await handle(chat(), '1.1.1.1')).status, 200)
})

Deno.test('rejects oversized and malformed requests before spending anything', async () => {
  const log: unknown[] = []
  const { handle } = setup({ MAX_BODY_BYTES: '200', MAX_INPUT_CHARS: '50' }, replying(log))
  assertEquals((await handle(chat({ messages: [{ role: 'user', content: 'x'.repeat(500) }] }), '1.1.1.1')).status, 413)
  assertEquals((await handle(chat({ messages: [{ role: 'user', content: 'x'.repeat(60) }] }), '1.1.1.1')).status, 400)
  assertEquals((await handle(chat({ messages: [] }), '1.1.1.1')).status, 400)
  assertEquals((await handle(chat({ messages: [{ role: 'tool', content: 'x' }] }), '1.1.1.1')).status, 400)
  assertEquals((await handle(new Request('http://server/v1/chat/completions', { method: 'POST', body: '{' }), '1.1.1.1')).status, 400)
  assertEquals(log.length, 0)
})

Deno.test('never shows upstream errors', async () => {
  const failing: Upstream = {
    // deno-lint-ignore require-yield
    async *stream() {
      throw new Error('secret upstream detail')
    }
  }
  const { handle } = setup({}, failing)
  const body = await (await handle(chat(), '1.1.1.1')).text()
  assertStringIncludes(body, 'The AI service had a problem.')
  assert(!body.includes('secret'))
})

Deno.test('a cancelled reply still counts against the daily limit', async () => {
  const hanging: Upstream = {
    async *stream(_request, signal) {
      yield { type: 'text', text: 'Partial' }
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    }
  }
  const { handle } = setup({ TOKENS_PER_DAY: '100' }, hanging)
  const response = await handle(chat({ messages: [{ role: 'user', content: 'x'.repeat(1000) }] }), '1.1.1.1')
  const reader = response.body!.getReader()
  await reader.read()
  await reader.cancel()
  await new Promise((r) => setTimeout(r, 10))
  assertEquals((await handle(chat(), '1.1.1.1')).status, 429)
})

Deno.test('forged forwarding headers do not change the limited address', () => {
  const forged = new Request('http://server/', { headers: { 'x-forwarded-for': '6.6.6.6' } })
  assertEquals(clientAddress(forged, '1.1.1.1', 0), '1.1.1.1')
  const proxied = new Request('http://server/', { headers: { 'x-forwarded-for': '6.6.6.6, 7.7.7.7' } })
  assertEquals(clientAddress(proxied, '10.0.0.1', 1), '7.7.7.7')
})

Deno.test('groups IPv6 addresses by /64', () => {
  const request = new Request('http://server/')
  assertEquals(clientAddress(request, '2001:db8:1:2:aaaa::1', 0), clientAddress(request, '2001:db8:1:2:bbbb::9', 0))
  // Zeros in the block are often written as ::, which mustn't let each address count on its own.
  assertEquals(clientAddress(request, '2001:db8::abcd:1:2:3', 0), '2001:db8:0:0')
  assertEquals(clientAddress(request, '2001:db8::ef01:4:5:6', 0), '2001:db8:0:0')
  assertEquals(clientAddress(request, '2001:db8:0:0:1::', 0), '2001:db8:0:0')
  assertEquals(clientAddress(request, '::ffff:192.0.2.7', 0), '192.0.2.7')
})

Deno.test('charges an estimate when a route reports no usage', async () => {
  const silent: Upstream = {
    async *stream() {
      yield { type: 'text', text: 'Hi' }
      yield { type: 'done', inputTokens: 0, outputTokens: 0, stopReason: 'stop' }
    }
  }
  const { handle } = setup({ TOKENS_PER_DAY: '100' }, silent)
  await (await handle(chat({ messages: [{ role: 'user', content: 'x'.repeat(1000) }] }), '1.1.1.1')).text()
  await new Promise((r) => setTimeout(r, 0))
  assertEquals((await handle(chat(), '1.1.1.1')).status, 429)
})

const report = (body: unknown) => new Request('http://server/v1/reports', { method: 'POST', body: JSON.stringify(body) })
const environment = { version: '0.1.0', electron: '45.1.0', platform: 'linux', arch: 'x64' }

function reporting() {
  const config = loadConfig(() => undefined)
  const limiter = new Limiter(new MemoryStore(() => 1_000_000), config, () => 1_000_000)
  const log: unknown[] = []
  return { log, handle: createHandler({ config, limiter, upstream: replying() }, (entry) => log.push(entry), () => 1_000_000) }
}

Deno.test('keeps only the known fields of a report', async () => {
  const { handle, log } = reporting()
  const response = await handle(report({ type: 'crash', ...environment, kind: 'page', reason: 'crashed', url: 'https://secret', extra: 1 }), '1.1.1.1')
  assertEquals(response.status, 200)
  assertEquals(log, [{ type: 'crash', ...environment, kind: 'page', reason: 'crashed', stack: undefined }])
})

Deno.test('turns away invalid and excessive reports', async () => {
  const { handle, log } = reporting()
  assertEquals((await handle(report({ type: 'other' }), '1.1.1.1')).status, 400)
  assertEquals((await handle(report({ type: 'usage', ...environment, version: 'x'.repeat(99) }), '1.1.1.1')).status, 400)
  for (let i = 0; i < 30; i++) assertEquals((await handle(report({ type: 'usage', ...environment }), '1.1.1.1')).status, 200)
  assertEquals((await handle(report({ type: 'usage', ...environment }), '1.1.1.1')).status, 429)
  assertEquals(log.length, 30)
})

Deno.test('a slot that was never released frees itself after 15 minutes', async () => {
  let time = 1_000_000
  const config = loadConfig((name) => ({ CONCURRENT_PER_IP: '1' })[name])
  const limiter = new Limiter(new MemoryStore(() => time), config, () => time)
  assertEquals((await limiter.admit('1.1.1.1')).allowed, true)
  time += 60_000
  assertEquals((await limiter.admit('1.1.1.1')).allowed, false)
  time += 15 * 60_000
  assertEquals((await limiter.admit('1.1.1.1')).allowed, true)
})

Deno.test('passes tools through and streams tool calls back', async () => {
  const log: { tools?: unknown[]; messages: { toolCalls?: unknown; toolResults?: unknown }[] }[] = []
  const upstream: Upstream = {
    async *stream(request) {
      log.push(request as never)
      yield { type: 'tool', call: { id: 'c1', name: 'read', arguments: '{"path":"a"}' } }
      yield { type: 'done', inputTokens: 1, outputTokens: 1, stopReason: 'tool_use' }
    }
  }
  const { handle } = setup({}, upstream)
  const tools = [{ type: 'function', function: { name: 'read', description: 'd', parameters: { type: 'object' } } }]
  const messages = [
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c0', type: 'function', function: { name: 'list', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c0', content: 'files' }
  ]
  const response = await handle(chat({ messages, tools }), '1.1.1.1')
  assertEquals(response.status, 200)
  assertStringIncludes(await response.text(), '"tool_calls":[{"index":0,"id":"c1"')
  assertEquals(log[0]!.tools!.length, 1)
  assertEquals(log[0]!.messages[1]!.toolCalls, [{ id: 'c0', name: 'list', arguments: '{}' }])
  assertEquals(log[0]!.messages[2]!.toolResults, [{ id: 'c0', content: 'files' }])
})

Deno.test('refuses malformed tools', async () => {
  const { handle } = setup()
  const response = await handle(chat({ messages: [{ role: 'user', content: 'Hi' }], tools: [{ type: 'nope' }] }), '1.1.1.1')
  assertEquals(response.status, 400)
})
