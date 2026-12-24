import type { AssistantMessage, ProviderConfig } from '@scbrowser/shared'

export type FetchLike = typeof fetch

/** A tool offered to the model through the provider's own tool calling. `parameters` is JSON Schema. */
export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ToolUse {
  id: string
  name: string
  /** What the model sent. Null when its arguments couldn't be read, such as a reply cut off by its length limit. */
  input: unknown
}

export interface ToolOutput {
  id: string
  tool: string
  output: string
  /** Pictures the tool returned, such as a screenshot, as data addresses. */
  images?: string[]
}

/** A conversation turn, which may carry pictures (data addresses) and the provider-native tool calls and their results. */
export type ChatMessage = AssistantMessage & {
  images?: string[]
  toolUses?: ToolUse[]
  toolResults?: ToolOutput[]
  /**
   * The provider's own record of an assistant turn, replayed unchanged on the next request. Claude
   * needs its thinking blocks (with their signatures) sent back with the tool calls they led to.
   */
  blocks?: unknown[]
}

/** How hard a model that can think should think. Only sent where the model takes it. */
export type ChatEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** A data address split into what the APIs want, or null if it isn't a base64 picture. */
export function imageParts(url: string): { mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'; data: string } | null {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url)
  return match ? { mediaType: match[1] as 'image/png', data: match[2]! } : null
}

export interface ChatRequest {
  model: string
  system: string
  messages: ChatMessage[]
  maxTokens: number
  signal?: AbortSignal
  tools?: ToolSpec[]
  effort?: ChatEffort
  /** Ask for the model's reasoning as readable text, where it can give it. */
  reasoning?: boolean
}

export type ChatEvent =
  | { type: 'text'; text: string }
  /** A piece of the model's reasoning, shown apart from its reply. */
  | { type: 'reasoning'; text: string }
  /** The whole reply in the provider's own form, for replaying it (see `ChatMessage.blocks`). */
  | { type: 'blocks'; blocks: unknown[] }
  | { type: 'tool'; use: ToolUse }
  /** A piece of a tool call's arguments as they arrive, for calls worth showing while they're written. */
  | { type: 'tool-delta'; index: number; name: string; text: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'stop'; reason: string | null }

export interface Provider {
  listModels(): Promise<string[]>
  chat(request: ChatRequest): AsyncIterable<ChatEvent>
}

export interface ProviderSecret {
  apiKey: string
  /** Extra request headers for proxies and gateways. */
  headers: Record<string, string>
}

export interface ProviderOptions {
  config: ProviderConfig
  secret: ProviderSecret
  fetch: FetchLike
}

export type AiErrorKind = 'auth' | 'rate-limit' | 'not-found' | 'bad-request' | 'server' | 'network'

/** A failure worded for people; provider responses are never shown verbatim as UI. */
export class AiError extends Error {
  /** Whether asking again in a moment may work. */
  readonly temporary: boolean
  /** Seconds the server asked to be left alone for, when it said. */
  readonly retryAfter: number | null

  constructor(
    readonly kind: AiErrorKind,
    message: string,
    { temporary = kind === 'network' || kind === 'server' || kind === 'rate-limit', retryAfter = null }: { temporary?: boolean; retryAfter?: number | null } = {}
  ) {
    super(message)
    this.name = 'AiError'
    this.temporary = temporary
    this.retryAfter = retryAfter
  }
}

/** Reasons that will be the same however often it's asked: out of credit, over a day's allowance, or a message the model can't take. */
const LASTING = /insufficient|quota|billing|credit|per day|daily|too long|context (length|window)|maximum context|unsupported|not supported|invalid/i

/** An error inside a reply that had begun, which only comes with words. */
export function errorInStream(name: string, said: string): AiError {
  return new AiError('server', said ? `${name} stopped with an error: ${said}` : `${name} stopped with an error.`, { temporary: !LASTING.test(said) })
}

/** Seconds from a Retry-After header, which gives them or a date, or null. */
export function retryAfterSeconds(header: string | null | undefined, now = Date.now()): number | null {
  if (!header?.trim()) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds)
  const at = Date.parse(header)
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000))
}

/**
 * The reason a server gave with an error, short enough to show: its JSON `error.message` (OpenAI,
 * Anthropic, scTerra AI; Gemini puts it in a list) or a short line of plain text. Never a web page.
 */
export function serverReason(body: unknown): string {
  let found: unknown = body
  if (typeof body === 'string') {
    const text = body.trim()
    if (!text || text.startsWith('<')) return ''
    try {
      found = JSON.parse(text)
    } catch {
      return text.length <= 200 && !text.includes('\n') ? text : ''
    }
  }
  if (Array.isArray(found)) found = found[0]
  const record = found && typeof found === 'object' ? (found as { error?: unknown; message?: unknown }) : null
  const inner = record?.error && typeof record.error === 'object' ? (record.error as { message?: unknown }).message : record?.error
  const message = typeof inner === 'string' ? inner : typeof record?.message === 'string' ? record.message : ''
  const line = message.replace(/\s+/g, ' ').trim()
  return line.length > 300 ? `${line.slice(0, 300)}…` : line
}

export function errorForStatus(status: number, name: string, hosted = false, said = '', retryAfter: number | null = null): AiError {
  if (hosted && status === 429) return new AiError('rate-limit', `You've reached the free ${name} limit for now. Add your own API key in AI setup to keep going.`, { retryAfter })
  if (hosted && status === 503) return new AiError('server', `${name} has reached its limit for today. Add your own API key in AI setup to keep going.`, { temporary: false })
  if (status === 401 || status === 403) return new AiError('auth', `${name} rejected the API key. Check it in AI setup.`)
  if (status === 404) return new AiError('not-found', `${name} couldn't find that model or address. Check AI setup.`)
  if (status === 429) return new AiError('rate-limit', `${name} is rate limiting requests, or the account is out of credit.`, { temporary: !LASTING.test(said), retryAfter })
  // Not a fault in the request, though its number says so: the server gave up waiting.
  if (status === 408 || status === 425) return new AiError('server', `${name} took too long to answer. Try again in a moment.`, { retryAfter })
  if (status >= 500) return new AiError('server', `${name} had a problem. Try again in a moment.`, { temporary: status !== 501, retryAfter })
  // What the server said is kept, so "too long for this model" or "can't see pictures" isn't lost (1.1.6).
  return new AiError('bad-request', `${name} rejected the request (error ${status}).${said ? ` It said: ${said}` : ''}`)
}
