import { describe, expect, it } from 'vitest'
import { createAnthropicProvider } from './anthropic'
import { createOpenAiProvider } from './openai'
import type { ChatEvent, ToolUse } from './types'

const collect = async <T>(items: AsyncIterable<T>) => {
  const out: T[] = []
  for await (const item of items) out.push(item)
  return out
}

const uses = (events: ChatEvent[]): ToolUse[] => events.flatMap((event) => (event.type === 'tool' ? [event.use] : []))

describe('tool calls from Claude', () => {
  const sse = (events: object[]) => new Response(events.map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
  const start = { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } } }
  const tool = (index: number, id: string, name: string, json: string[], stop = true) => [
    { type: 'content_block_start', index, content_block: { type: 'tool_use', id, name, input: {} } },
    ...json.map((partial_json) => ({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json } })),
    ...(stop ? [{ type: 'content_block_stop', index }] : [])
  ]
  const end = (reason: string) => [{ type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 9 } }, { type: 'message_stop' }]
  const reply = (events: object[]) =>
    createAnthropicProvider({
      config: { id: 'a', name: 'Claude', protocol: 'anthropic', baseUrl: 'https://claude.test', models: [], firstParty: false },
      secret: { apiKey: 'k', headers: {} },
      fetch: (async () => sse(events)) as typeof fetch
    }).chat({ model: 'claude-x', system: 's', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100 })

  it('gives a call cut off by the length limit no arguments, rather than the half that arrived', async () => {
    const events = await collect(reply([start, ...tool(0, 't1', 'list_tabs', ['{}']), ...tool(1, 't2', 'edit', ['{"path":"a.ts","edits":[{"find":"x","replace":"y"},', '{"find":"z","repl']), ...end('max_tokens')]))
    expect(uses(events)).toEqual([
      { id: 't1', name: 'list_tabs', input: {} },
      { id: 't2', name: 'edit', input: null }
    ])
  })

  it('reads arguments that aren’t JSON as none, rather than failing the whole reply', async () => {
    const events = await collect(reply([start, ...tool(0, 't1', 'web_search', ['not json{']), ...end('tool_use')]))
    expect(uses(events)).toEqual([{ id: 't1', name: 'web_search', input: null }])
    expect(events.at(-1)).toEqual({ type: 'stop', reason: 'tool_use' })
  })

  it('keeps whole calls as they came', async () => {
    const events = await collect(reply([start, ...tool(0, 't1', 'open_tab', ['{"url":"https://a', '.example/"}']), ...end('tool_use')]))
    expect(uses(events)).toEqual([{ id: 't1', name: 'open_tab', input: { url: 'https://a.example/' } }])
  })
})

describe('tool calls in the OpenAI format', () => {
  const chunk = (toolCalls: object[], finish: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: toolCalls }, finish_reason: finish }] })}\n\n`
  const reply = (body: string) =>
    createOpenAiProvider({
      config: { id: 'o', name: 'Gateway', protocol: 'openai', baseUrl: 'https://ai.test/v1', models: [], firstParty: false },
      secret: { apiKey: 'k', headers: {} },
      fetch: (async () => new Response(body)) as typeof fetch
    }).chat({ model: 'm', system: 's', messages: [{ role: 'user', content: 'hi' }], maxTokens: 10 })

  it('keeps two calls apart when a gateway numbers both 0', async () => {
    const body =
      chunk([{ index: 0, id: 'a', function: { name: 'web_search', arguments: '{"query":' } }]) +
      chunk([{ index: 0, function: { arguments: '"cats"}' } }]) +
      chunk([{ index: 0, id: 'b', function: { name: 'read_url', arguments: '{"url":"https://a.example/"' } }]) +
      chunk([{ index: 0, function: { arguments: '}' } }], 'tool_calls') +
      'data: [DONE]\n\n'
    expect(uses(await collect(reply(body)))).toEqual([
      { id: 'a', name: 'web_search', input: { query: 'cats' } },
      { id: 'b', name: 'read_url', input: { url: 'https://a.example/' } }
    ])
  })

  it('still joins the pieces of one call, and numbers calls that come without ids', async () => {
    const body = chunk([{ index: 0, id: 'a', function: { name: 'list_tabs', arguments: '{' } }]) + chunk([{ index: 0, id: 'a', function: { arguments: '}' } }]) + chunk([{ index: 1, function: { name: 'look_at_page', arguments: '{}' } }]) + 'data: [DONE]\n\n'
    expect(uses(await collect(reply(body)))).toEqual([
      { id: 'a', name: 'list_tabs', input: {} },
      { id: 'call_1', name: 'look_at_page', input: {} }
    ])
  })
})
