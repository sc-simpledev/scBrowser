import Anthropic from '@anthropic-ai/sdk'
import { AiError, errorForStatus, errorInStream, imageParts, retryAfterSeconds, serverReason, type ChatEvent, type ChatMessage, type ChatRequest, type Provider, type ProviderOptions } from './types'

/** Current models, which accept `output_config.effort` and refusal fallbacks. */
const SUPPORTS_FALLBACKS = /^claude-(opus-5|sonnet-5-5|fable-5-1)/
const SUPPORTS_EFFORT = /^claude-(opus-5|sonnet-5|haiku-5-5|fable-5)/
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

function toAiError(error: unknown, name: string): unknown {
  if (error instanceof Anthropic.APIUserAbortError) return error
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiError('network', `Couldn't reach ${name}. Check the address and your connection.`)
  }
  if (error instanceof Anthropic.APIError && error.status !== undefined) return errorForStatus(error.status, name, false, serverReason(error.error), retryAfterSeconds(error.headers?.get('retry-after')))
  // Sent in the middle of a reply ("Overloaded"), where there's no status any more.
  if (error instanceof Anthropic.APIError) return errorInStream(name, serverReason(error.error))
  return error
}

/** Plain turns stay plain; tool turns become the content blocks the API expects. */
export function toAnthropicMessages(messages: ChatMessage[]) {
  const pictures = (urls: string[]) =>
    urls.flatMap((url) => {
      const parts = imageParts(url)
      return parts ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: parts.mediaType, data: parts.data } }] : []
    })
  // Claude can end a turn with nothing to say. The API refuses an empty (or blank) assistant turn
  // anywhere but last, so one kept would fail every later request in that chat or saved session;
  // the person's turns either side of it are simply read as one.
  const sendable = messages.filter(({ role, content, toolUses, blocks }) => role !== 'assistant' || content.trim() || toolUses?.length || blocks?.length)
  return sendable.map(({ role, content, images, toolUses, toolResults, blocks }) => {
    // Its own record, thinking and all, goes back exactly as it came.
    if (role === 'assistant' && blocks?.length) return { role, content: blocks as Anthropic.Beta.BetaContentBlockParam[] }
    // A blank text block beside a tool call is refused too.
    const said = content.trim() ? [{ type: 'text' as const, text: content }] : []
    if (toolUses?.length) return { role, content: [...said, ...toolUses.map(({ id, name, input }) => ({ type: 'tool_use' as const, id, name, input: input ?? {} }))] }
    if (toolResults?.length) {
      return {
        role,
        content: [
          ...toolResults.map(({ id, output, images: shots }) => ({ type: 'tool_result' as const, tool_use_id: id, content: shots?.length ? [{ type: 'text' as const, text: output }, ...pictures(shots)] : output })),
          ...said
        ]
      }
    }
    const shown = role === 'user' ? pictures(images ?? []) : []
    return { role, content: shown.length ? [...said, ...shown] : content }
  })
}

/** A tool call's arguments, or null if they can't be read: the SDK parses them when first asked, and throws on ones that aren't JSON. */
function toolInput(block: { input: unknown }): unknown {
  try {
    return block.input
  } catch {
    return null
  }
}

/**
 * A reply that thought, as blocks to send back next time, or null when there's nothing to keep or
 * it holds something this can't replay faithfully (such as a fallback's boundary).
 */
export function replayBlocks(content: Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlockParam[] | null {
  if (!content.some((block) => block.type === 'thinking' || block.type === 'redacted_thinking')) return null
  const out: Anthropic.Beta.BetaContentBlockParam[] = []
  for (const block of content) {
    if (block.type === 'thinking') out.push({ type: 'thinking', thinking: block.thinking, signature: block.signature })
    else if (block.type === 'redacted_thinking') out.push({ type: 'redacted_thinking', data: block.data })
    else if (block.type === 'text') out.push({ type: 'text', text: block.text })
    else if (block.type === 'tool_use') out.push({ type: 'tool_use', id: block.id, name: block.name, input: toolInput(block) ?? {} })
    else return null
  }
  return out
}

export function createAnthropicProvider({ config, secret, fetch }: ProviderOptions): Provider {
  const client = new Anthropic({
    apiKey: secret.apiKey,
    baseURL: config.baseUrl,
    defaultHeaders: secret.headers,
    fetch,
    maxRetries: 1
  })

  return {
    async listModels() {
      try {
        const models: string[] = []
        for await (const model of client.models.list()) models.push(model.id)
        return models
      } catch (error) {
        throw toAiError(error, config.name)
      }
    },

    async *chat({ model, system, messages, maxTokens, signal, tools, effort, reasoning }: ChatRequest): AsyncGenerator<ChatEvent> {
      // Gateways that imitate this API won't know Anthropic-only options, so they're limited to the real one.
      const fallbacks = config.firstParty && SUPPORTS_FALLBACKS.test(model)
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: maxTokens,
          system,
          messages: toAnthropicMessages(messages),
          ...(tools?.length ? { tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters as { type: 'object' } })) } : {}),
          ...(SUPPORTS_EFFORT.test(model) ? { output_config: { effort: effort ?? ('low' as const) } } : {}),
          // These models think either way; this only asks for a readable summary of it.
          ...(reasoning && SUPPORTS_EFFORT.test(model) ? { thinking: { type: 'adaptive' as const, display: 'summarized' as const } } : {}),
          ...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {})
        },
        { signal }
      )
      const calls = new Map<number, { id: string; name: string; json: string }>()
      // Thinking has to go back with the calls it led to, which only the SDK's own record can do.
      let thought = false
      try {
        // Blocks that arrived in full. A stream that breaks off leaves the last one without its stop.
        const finished = new Set<number>()
        for await (const event of stream) {
          if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') calls.set(event.index, { id: event.content_block.id, name: event.content_block.name, json: '' })
          if (event.type === 'content_block_start' && (event.content_block.type === 'thinking' || event.content_block.type === 'redacted_thinking')) thought = true
          if (event.type === 'content_block_stop') finished.add(event.index)
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            yield { type: 'text', text: event.delta.text }
          }
          if (event.type === 'content_block_delta' && event.delta.type === 'thinking_delta' && event.delta.thinking) {
            yield { type: 'reasoning', text: event.delta.thinking }
          }
          if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta' && calls.has(event.index) && event.delta.partial_json) {
            const call = calls.get(event.index)!
            call.json += event.delta.partial_json
            yield { type: 'tool-delta', index: event.index, name: call.name, text: event.delta.partial_json }
          }
        }
        const message = await stream.finalMessage()
        const replay = replayBlocks(message.content)
        if (replay) yield { type: 'blocks', blocks: replay }
        // The SDK fills in what it can of arguments that were cut off, which would run a call with
        // half its fields (some of a list of edits, a command without its options). Unreadable
        // arguments are null instead, as the OpenAI format gives, so the model is told to send it again.
        const last = message.content.length - 1
        const cut = (index: number) => !finished.has(index) || (message.stop_reason === 'max_tokens' && index === last)
        for (const [index, block] of message.content.entries()) if (block.type === 'tool_use') yield { type: 'tool', use: { id: block.id, name: block.name, input: cut(index) ? null : toolInput(block) } }
        yield { type: 'usage', inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens }
        yield { type: 'stop', reason: message.stop_reason }
      } catch (error) {
        // The SDK gives up on the whole reply when a call's arguments aren't JSON. What came before
        // has been shown already, so the calls go back with arguments it couldn't read, and the
        // model is told to send them again, as with the OpenAI format.
        if (!thought && calls.size > 0 && error instanceof Anthropic.AnthropicError && /Unable to parse tool parameter JSON/i.test(error.message) && !signal?.aborted) {
          for (const call of calls.values()) yield { type: 'tool', use: { id: call.id, name: call.name, input: parsedJson(call.json) } }
          yield { type: 'stop', reason: 'tool_use' }
          return
        }
        throw toAiError(error, config.name)
      }
    }
  }
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text || '{}')
  } catch {
    return null
  }
}
