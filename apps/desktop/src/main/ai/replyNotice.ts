import type { AssistantEvent } from '@scbrowser/shared'

/**
 * What a desktop notification says about a chat reply while the person is elsewhere (1.1.7), as
 * Claude's desktop app tells when a reply is done or waiting: a question waiting for a yes, the
 * reply ready, or why it stopped. Null for anything else. `said` is the reply's words so far.
 */
export function replyNotice(event: AssistantEvent, said: string): { body: string; urgent: boolean } | null {
  if (event.type === 'approval') return { body: `Waiting for your answer: ${event.text}`.slice(0, 200), urgent: true }
  if (event.type === 'error') return { body: `The reply stopped: ${event.message}`.slice(0, 200), urgent: false }
  // A reply stopped by the person, or by its tab closing, needs no word.
  if (event.type !== 'done' || event.stopReason === 'cancelled') return null
  return firstWords(said)
}

/** The reply's first line of words: not a fence's tag ("scterra-file index.html") or the code inside. */
function firstWords(said: string): { body: string; urgent: boolean } | null {
  let fenced = false
  for (const raw of said.replace(/<[^>]+>/g, ' ').split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const line = raw.replace(/^[#>*\-\s`]+/, '').trim()
    if (line) return { body: `Reply ready: ${line}`.slice(0, 200), urgent: false }
  }
  return null
}
