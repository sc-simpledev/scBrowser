import { AiError } from '@scbrowser/ai'

/** Waits before asking a model again after it was busy or out of reach. */
const RETRY_SECONDS = [1, 3, 8]
/** Asked to wait longer than this by the server, it's better to say so than to sit there. */
const LONGEST_WAIT = 60

/** Tests can't wait that long for a mock that always fails. */
export const retryWaits = (): number[] => (process.env.SCB_E2E && process.env.SCB_AI_RETRY ? process.env.SCB_AI_RETRY.split(',').map(Number) : RETRY_SECONDS)

/** Failures where nothing got through at all, which is what a VPN can help with. */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof AiError) return error.kind === 'network'
  return error instanceof Error && /net::ERR_|fetch failed|Failed to fetch|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|^terminated$/i.test(error.message)
}

export function isTemporary(error: unknown): boolean {
  if (error instanceof AiError) return error.temporary
  if (isNetworkError(error)) return true
  const message = error instanceof Error ? error.message : ''
  if (/per day|daily|quota|billing|credit/i.test(message)) return false
  return /\b(429|500|502|503|504|529)\b|overloaded|rate.?limit|too many requests|try again|temporarily|stopped with an error/i.test(message)
}

/** Seconds to wait before another go after this many, or null when there have been enough or it wouldn't help. */
export function retryIn(error: unknown, tried: number, waits = retryWaits()): number | null {
  const seconds = waits[tried]
  if (seconds === undefined || !isTemporary(error)) return null
  const asked = error instanceof AiError ? (error.retryAfter ?? 0) : 0
  return asked > LONGEST_WAIT ? null : Math.max(seconds, asked)
}

/** What went wrong, short enough to stand before "Trying again in 3 s". */
export function retryReason(error: unknown, name: string): string {
  if (isNetworkError(error)) return `Couldn’t reach ${name}`
  return error instanceof AiError && error.kind === 'rate-limit' ? `${name} is busy` : `${name} had a problem`
}

/** Waits, or until it's stopped. */
export function pause(seconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, seconds * 1000)
    signal?.addEventListener('abort', done)
  })
}

/** Does the work again while its failure may pass. `onWait` hears why and how long before each wait, and 0 as the next go starts. */
export async function withRetries<T>(work: () => Promise<T>, signal: AbortSignal | undefined, onWait: (error: unknown, seconds: number) => void = () => undefined, waits = retryWaits()): Promise<T> {
  for (let tried = 0; ; tried++) {
    try {
      return await work()
    } catch (error) {
      const seconds = signal?.aborted ? null : retryIn(error, tried, waits)
      if (seconds === null) throw error
      onWait(error, seconds)
      await pause(seconds, signal)
      if (signal?.aborted) throw error
      onWait(error, 0)
    }
  }
}
