import { createAnthropicProvider } from './anthropic'
import { createOpenAiProvider } from './openai'
import type { FetchLike, Provider, ProviderOptions } from './types'

export * from './context'
export * from './tasks'
export * from './types'

/**
 * Half of a letter, as a page, document or tool result cut to length can end on (an emoji is two), is
 * written into JSON as an escape that Claude's API and others turn down as invalid. In a document it
 * would stay in the chat and fail every message after it, so it's sent as the usual stand-in instead.
 */
const wholeLetters =
  (fetch: FetchLike): FetchLike =>
  (input, init) =>
    fetch(input, typeof init?.body === 'string' ? { ...init, body: init.body.replace(/\\(?:ud[89a-f][0-9a-f]{2}|[^])/g, (escape) => (escape.startsWith('\\ud') ? '\\ufffd' : escape)) } : init)

export function createProvider(options: ProviderOptions): Provider {
  const whole = { ...options, fetch: wholeLetters(options.fetch) }
  return options.config.protocol === 'anthropic' ? createAnthropicProvider(whole) : createOpenAiProvider(whole)
}
export * from './coder'
