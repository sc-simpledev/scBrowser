import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface RecordedRequest {
  url: string
  headers: IncomingHttpHeaders
  body: { messages?: { role: string; content: string }[]; tools?: { function?: { name?: string } }[] }
}

export interface AiMock {
  url: string
  requests: RecordedRequest[]
  /** Hits on any path that isn't part of the API, e.g. an image a reply tried to load. */
  strayHits: string[]
  reply: string[]
  /** Replies to use first, one per request. */
  queue: string[]
  /** Reasoning to send before a reply, one per request, as DeepSeek-style gateways do. */
  thinking: string[]
  status: number
  /** What goes wrong with the next requests, one each: a status with the server's words, or the connection dropped after the first piece of the reply. Null lets one through. */
  failures: ({ status: number; said?: string; retryAfter?: number } | 'break' | null)[]
  /** Reports to write as a tool call, one per request that offers tools: the call's arguments, in pieces. */
  toolQueue: string[][]
  /** Which offered tool each of `toolQueue` calls, by name; the first offered when there's none. */
  toolNames: string[]
  /** Words sent before each tool call; none when empty. */
  toolText: string
  /** The one model it lists. */
  model: string
  /** What `/models` says the server can do, as scTerra AI's server does from 1.1.6; null leaves it out, as older ones do. */
  capabilities: { tools: boolean; vision: boolean } | null
  /** Turn down any request that offers tools, as a model without tool support does. */
  rejectTools: boolean
  /** Why each reply ends, one per request, for replies that hit their length limit. */
  finish: string[]
  /** Stop after the first chunk and hold the connection open. */
  hang: boolean
  /** While it's set, a request is answered once it's done; one already waiting keeps the one it came with. */
  hold: Promise<void> | null
  /** Awaited before each piece of a reply, to take a picture between them. */
  pace: ((piece: string) => Promise<void>) | null
  /** Recordings sent to /v1/audio/transcriptions, by size, answered with `transcript`. */
  audio: number[]
  transcript: string
  server: Server
}

const sse = (...events: unknown[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')

const anthropicEvent = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`

/** Speaks both the OpenAI and Anthropic streaming formats. */
export async function startAiMock(): Promise<AiMock> {
  const mock: AiMock = { url: '', requests: [], strayHits: [], reply: ['Hello ', 'there'], queue: [], thinking: [], toolQueue: [], toolNames: [], hold: null, pace: null, toolText: 'Here is your report.', model: 'mock-model', capabilities: null, rejectTools: false, finish: [], failures: [], status: 200, hang: false, audio: [], transcript: 'hello from the microphone', server: null! }

  mock.server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', async () => {
      const url = req.url ?? ''
      const path = url.split('?')[0] ?? ''
      if (path.endsWith('/models')) {
        res.writeHead(mock.status === 200 ? 200 : mock.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: mock.model, type: 'model', display_name: 'Mock', created_at: '2026-01-01T00:00:00Z', ...(mock.capabilities ? { capabilities: mock.capabilities } : {}) }], has_more: false }))
        return
      }
      // A Whisper-style server, for the assistant's microphone.
      if (path === '/v1/audio/transcriptions') {
        mock.audio.push(Buffer.concat(chunks).length)
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text: mock.transcript }))
        return
      }
      if (path !== '/v1/chat/completions' && path !== '/v1/messages') {
        mock.strayHits.push(url)
        res.writeHead(404).end()
        return
      }
      const body = JSON.parse(Buffer.concat(chunks).toString()) as RecordedRequest['body']
      mock.requests.push({ url, headers: req.headers, body })
      if (mock.hold) await mock.hold
      if (mock.rejectTools && body.tools?.length) {
        res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"this model does not support tools"}}')
        return
      }
      const failure = mock.failures.shift() ?? null
      if (failure === 'break') {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(sse({ choices: [{ delta: { content: mock.reply[0] } }] }))
        setTimeout(() => res.destroy(), 50)
        return
      }
      if (failure) {
        res.writeHead(failure.status, { 'content-type': 'application/json', ...(failure.retryAfter !== undefined ? { 'retry-after': String(failure.retryAfter) } : {}) })
        res.end(JSON.stringify({ error: { message: failure.said ?? 'nope' } }))
        return
      }
      if (mock.status !== 200) {
        res.writeHead(mock.status, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"x","message":"nope"}}')
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      if (path === '/v1/chat/completions') {
        const call = body.tools?.length ? mock.toolQueue.shift() : undefined
        if (call) {
          const name = mock.toolNames.shift() ?? body.tools![0]!.function?.name
          res.write(sse(...(mock.toolText ? [{ choices: [{ delta: { content: mock.toolText } }] }] : []), { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name, arguments: '' } }] } }] }))
          res.write(sse(...call.map((piece) => ({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: piece } }] } }] }))))
          res.end(`${sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }, { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } })}data: [DONE]\n\n`)
          return
        }
        const thought = mock.thinking.shift()
        if (thought) res.write(sse({ choices: [{ delta: { reasoning_content: thought } }] }))
        const queued = mock.queue.shift()
        const parts = queued !== undefined ? [queued] : mock.hang ? mock.reply.slice(0, 1) : mock.reply
        for (const content of parts) {
          if (mock.pace) await mock.pace(content)
          res.write(sse({ choices: [{ delta: { content } }] }))
        }
        if (mock.hang) return
        res.end(`${sse({ choices: [{ delta: {}, finish_reason: mock.finish.shift() ?? 'stop' }] }, { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } })}data: [DONE]\n\n`)
        return
      }
      res.end(
        anthropicEvent('message_start', {
          message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], model: 'mock-model', stop_reason: null, stop_sequence: null, usage: { input_tokens: 11, output_tokens: 1 } }
        }) +
          anthropicEvent('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
          mock.reply.map((text) => anthropicEvent('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })).join('') +
          anthropicEvent('content_block_stop', { index: 0 }) +
          anthropicEvent('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }) +
          anthropicEvent('message_stop', {})
      )
    })
  })
  await new Promise<void>((r) => mock.server.listen(0, '127.0.0.1', r))
  mock.url = `http://127.0.0.1:${(mock.server.address() as AddressInfo).port}`
  return mock
}
