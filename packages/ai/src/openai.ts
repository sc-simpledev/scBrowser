import { readServerEvents } from './sse'
import { AiError, errorForStatus, errorInStream, imageParts, retryAfterSeconds, serverReason, type ChatEffort, type ChatEvent, type ChatMessage, type ChatRequest, type Provider, type ProviderOptions } from './types'

interface CallPart {
  index?: number
  id?: string
  function?: { name?: string; arguments?: string }
}

/** Mistral's thinking models send their words as a list of parts, the thinking among them. */
type ContentPart = { type?: string; text?: string; thinking?: ContentPart[] | string }

interface ChatChunk {
  choices?: { delta?: { content?: string | ContentPart[] | null; reasoning_content?: string | null; reasoning?: string | null; tool_calls?: CallPart[] }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null
  error?: { message?: string }
}

/** Tool results are messages of their own in this format, one per call. */
export function toOpenAiMessages(messages: ChatMessage[]): unknown[] {
  const pictures = (urls: string[]) => urls.filter((url) => imageParts(url)).map((url) => ({ type: 'image_url', image_url: { url } }))
  return messages.flatMap(({ role, content, images, toolUses, toolResults }): unknown[] => {
    if (toolUses?.length) {
      return [{ role, content: content || null, tool_calls: toolUses.map(({ id, name, input }) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(input ?? {}) } })) }]
    }
    if (toolResults?.length) {
      // A tool message can only hold text, so pictures from tools follow as the person's turn.
      const shown = pictures(toolResults.flatMap((result) => result.images ?? []))
      return [
        ...toolResults.map(({ id, output }) => ({ role: 'tool', tool_call_id: id, content: output })),
        ...(shown.length ? [{ role: 'user', content: [{ type: 'text', text: '(Pictures from the tool results above.)' }, ...shown] }] : []),
        ...(content ? [{ role, content }] : [])
      ]
    }
    const shown = role === 'user' ? pictures(images ?? []) : []
    return [shown.length ? { role, content: [...(content ? [{ type: 'text', text: content }] : []), ...shown] } : { role, content }]
  })
}

/** Only models that think take a reasoning effort; others would turn the request down. */
const TAKES_EFFORT = /(^|\/)(o\d|gpt-5)/i

/**
 * What the most to write goes by. OpenAI's thinking models turn down any request that says
 * `max_tokens`, its older name, which is still the only one many other servers of this format know.
 */
const limitName = (model: string, hosted = false) => (!hosted && TAKES_EFFORT.test(model) ? 'max_completion_tokens' : 'max_tokens')

/** This format only knows three levels, so the two above high ask for high. */
export const openAiEffort = (effort: ChatEffort) => (effort === 'xhigh' || effort === 'max' ? 'high' : effort)

function parsedArguments(text: string): unknown {
  try {
    return JSON.parse(text || '{}')
  } catch {
    return null
  }
}

/** The words in a piece of content, or its thinking, whichever way they came. */
function wordsIn(content: string | ContentPart[] | null | undefined, kind: 'text' | 'thinking'): string {
  if (typeof content === 'string') return kind === 'text' ? content : ''
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (kind === 'text') return part?.type === 'text' && typeof part.text === 'string' ? part.text : ''
      return part?.type !== 'thinking' ? '' : typeof part.thinking === 'string' ? part.thinking : wordsIn(part.thinking, 'text')
    })
    .join('')
}

/** Which call a piece belongs to when the gateway doesn't number them: the one with its id, the last one, or a new one. */
function unnumbered(part: CallPart, calls: Map<number, { id: string }>): number {
  const same = part.id && [...calls].find(([, call]) => call.id === part.id)
  if (same) return same[0]
  return !part.id && !part.function?.name && calls.size > 0 ? Math.max(...calls.keys()) : calls.size
}

/** Speaks the OpenAI chat format, which OpenRouter, Gemini, Ollama and most gateways also accept. */
export function createOpenAiProvider({ config, secret, fetch }: ProviderOptions): Provider {
  const base = config.baseUrl.replace(/\/+$/, '')
  const headers = {
    ...(secret.apiKey ? { authorization: `Bearer ${secret.apiKey}` } : {}),
    ...secret.headers
  }

  const send = async (path: string, init: RequestInit) => {
    let response: Response
    try {
      response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } })
    } catch (error) {
      if (init.signal?.aborted) throw error
      throw new AiError('network', `Couldn't reach ${config.name}. Check the address and your connection.`)
    }
    // The hosted server never answers with a web page or refuses outright, so either means a network
    // filter (a school, workplace or country blocking Cloudflare Workers) got there first.
    const page = (response.headers.get('content-type') ?? '').includes('text/html')
    if (config.hosted && (page || response.status === 403 || response.status === 451)) {
      throw new AiError('network', `Your network seems to be blocking ${config.name}.`)
    }
    if (!response.ok) throw errorForStatus(response.status, config.name, config.hosted, await response.text().then(serverReason, () => ''), retryAfterSeconds(response.headers.get('retry-after')))
    return response
  }

  return {
    async listModels() {
      const response = await send('/models', {})
      const body = (await response.json()) as { data?: { id?: unknown }[] }
      return (body.data ?? []).flatMap((m) => (typeof m.id === 'string' ? [m.id] : []))
    },

    async *chat({ model, system, messages, maxTokens, signal, tools, effort }: ChatRequest): AsyncGenerator<ChatEvent> {
      const response = await send('/chat/completions', {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: true,
          stream_options: { include_usage: true },
          [limitName(model, config.hosted)]: maxTokens,
          messages: [{ role: 'system', content: system }, ...toOpenAiMessages(messages)],
          ...(effort && TAKES_EFFORT.test(model) ? { reasoning_effort: openAiEffort(effort) } : {}),
          ...(tools?.length ? { tools: tools.map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })) } : {})
        })
      })
      if (!response.body) throw new AiError('server', `${config.name} sent an empty response.`)

      let stopReason: string | null = null
      // Some servers send a running total with every piece, so only the last one counts.
      let usage: ChatEvent | null = null
      const calls = new Map<number, { id: string; name: string; args: string }>()
      /** Where a gateway's call number now leads, once it has been used for a second call. */
      const moved = new Map<number, number>()
      for await (const event of readServerEvents(response.body)) {
        if (event === '[DONE]') break
        let chunk: ChatChunk
        try {
          chunk = JSON.parse(event) as ChatChunk
        } catch {
          continue
        }
        if (chunk.error) {
          // Say what the server said, when it said something short enough to show.
          const said = typeof chunk.error.message === 'string' ? chunk.error.message.trim().slice(0, 300) : ''
          throw errorInStream(config.name, said)
        }
        const choice = chunk.choices?.[0]
        // DeepSeek, Qwen and vLLM name it reasoning_content; OpenRouter and Ollama, reasoning.
        const thought = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning ?? wordsIn(choice?.delta?.content, 'thinking')
        if (typeof thought === 'string' && thought) yield { type: 'reasoning', text: thought }
        const words = wordsIn(choice?.delta?.content, 'text')
        if (words) yield { type: 'text', text: words }
        for (const part of choice?.delta?.tool_calls ?? []) {
          const given = part.index ?? unnumbered(part, calls)
          // Some gateways number every call 0. A different id there is the next call, not more of the
          // last one, whose arguments would otherwise run together into JSON that can't be read. The
          // next call starts with its name, though: older vLLM gives every piece of one call a new id.
          const current = calls.get(moved.get(given) ?? given)
          if (part.id && part.function?.name && current?.id && current.id !== part.id) moved.set(given, Math.max(...calls.keys()) + 1)
          const index = moved.get(given) ?? given
          const call = calls.get(index) ?? { id: '', name: '', args: '' }
          call.id ||= part.id ?? ''
          call.name ||= part.function?.name ?? ''
          call.args += part.function?.arguments ?? ''
          calls.set(index, call)
          if (call.name && part.function?.arguments) yield { type: 'tool-delta', index, name: call.name, text: part.function.arguments }
        }
        if (choice?.finish_reason) stopReason = choice.finish_reason
        if (chunk.usage) usage = { type: 'usage', inputTokens: chunk.usage.prompt_tokens ?? 0, outputTokens: chunk.usage.completion_tokens ?? 0 }
      }
      if (usage) yield usage
      // Some gateways leave the id out, and a result has to name the call it answers.
      for (const [index, call] of [...calls].sort(([a], [b]) => a - b)) if (call.name) yield { type: 'tool', use: { id: call.id || `call_${index}`, name: call.name, input: parsedArguments(call.args) } }
      yield { type: 'stop', reason: stopReason }
    }
  }
}
