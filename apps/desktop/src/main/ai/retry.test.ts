import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiError, errorForStatus, errorInStream, retryAfterSeconds } from '@scbrowser/ai'
import { isTemporary, pause, retryIn, retryReason, retryWaits, withRetries } from './retry'

afterEach(() => vi.unstubAllEnvs())

const WAITS = [1, 3, 8]

describe('which failures are worth another go', () => {
  it('tries again when a server is busy, broken or out of reach', () => {
    for (const error of [errorForStatus(500, 'X'), errorForStatus(502, 'X'), errorForStatus(529, 'X'), errorForStatus(408, 'X'), errorForStatus(429, 'X'), new AiError('network', 'x'), new Error('net::ERR_CONNECTION_RESET'), new Error('terminated')]) expect(isTemporary(error), error.message).toBe(true)
  })

  it('doesn’t where the answer would be the same', () => {
    for (const error of [errorForStatus(401, 'X'), errorForStatus(404, 'X'), errorForStatus(400, 'X'), errorForStatus(501, 'X'), new Error('Something else')]) expect(isTemporary(error), error.message).toBe(false)
    // Out of credit comes with the same number as busy.
    expect(isTemporary(errorForStatus(429, 'X', false, 'You exceeded your current quota, please check your plan and billing details.'))).toBe(false)
    expect(isTemporary(errorForStatus(503, 'scTerra AI', true))).toBe(false)
    expect(isTemporary(errorInStream('X', 'Overloaded'))).toBe(true)
    expect(isTemporary(errorInStream('X', 'This model’s maximum context length is 8192 tokens'))).toBe(false)
  })

  it('a plain rate limit counts, though its own words mention credit', () => {
    // The words shown to the person say "or the account is out of credit": reading those back made it look lasting.
    expect(errorForStatus(429, 'X').message).toMatch(/credit/)
    expect(retryIn(errorForStatus(429, 'X', false, 'Rate limit reached for requests'), 0, WAITS)).toBe(1)
  })

  it('waits as long as the server asks, unless that’s too long to sit through', () => {
    expect([0, 1, 2, 3].map((tried) => retryIn(errorForStatus(500, 'X'), tried, WAITS))).toEqual([1, 3, 8, null])
    expect(retryIn(errorForStatus(429, 'X', false, '', 20), 0, WAITS)).toBe(20)
    expect(retryIn(errorForStatus(429, 'X', false, '', 2), 1, WAITS)).toBe(3)
    // scTerra AI's daily limit is over tomorrow; its limit a minute, in seconds.
    expect(retryIn(errorForStatus(429, 'scTerra AI', true, '', 40_000), 0, WAITS)).toBeNull()
    expect(retryIn(errorForStatus(429, 'scTerra AI', true, '', 5), 0, WAITS)).toBe(5)
  })

  it('reads Retry-After as seconds or a date', () => {
    const now = Date.parse('2026-12-24T10:00:00Z')
    expect(retryAfterSeconds('12', now)).toBe(12)
    expect(retryAfterSeconds('Thu, 24 Dec 2026 10:00:30 GMT', now)).toBe(30)
    expect(retryAfterSeconds('Thu, 24 Dec 2026 09:00:00 GMT', now)).toBe(0)
    expect(retryAfterSeconds('soon', now)).toBeNull()
    expect(retryAfterSeconds(null, now)).toBeNull()
    expect(retryAfterSeconds('', now)).toBeNull()
  })

  it('says why in a few words', () => {
    expect(retryReason(errorForStatus(500, 'X'), 'Fake')).toBe('Fake had a problem')
    expect(retryReason(errorForStatus(429, 'X'), 'Fake')).toBe('Fake is busy')
    expect(retryReason(new Error('net::ERR_FAILED'), 'Fake')).toBe('Couldn’t reach Fake')
  })

  it('only tests can shorten the waits', () => {
    vi.stubEnv('SCB_AI_RETRY', '0.1,0.2')
    vi.stubEnv('SCB_E2E', '')
    expect(retryWaits()).toEqual([1, 3, 8])
    vi.stubEnv('SCB_E2E', '1')
    expect(retryWaits()).toEqual([0.1, 0.2])
  })
})

describe('doing it again', () => {
  it('stops at the first that works, and says each wait and each go', async () => {
    const heard: number[] = []
    let goes = 0
    const work = async () => {
      if (++goes < 3) throw errorForStatus(500, 'X')
      return 'done'
    }
    expect(await withRetries(work, undefined, (_, seconds) => heard.push(seconds), [0.001, 0.002, 0.003])).toBe('done')
    expect(goes).toBe(3)
    expect(heard).toEqual([0.001, 0, 0.002, 0])
  })

  it('gives up with the last error, and at once for a lasting one', async () => {
    let goes = 0
    await expect(withRetries(async () => (goes++, Promise.reject(errorForStatus(500, 'X'))), undefined, undefined, [0, 0])).rejects.toThrow('had a problem')
    expect(goes).toBe(3)
    goes = 0
    await expect(withRetries(async () => (goes++, Promise.reject(errorForStatus(401, 'X'))), undefined, undefined, [0, 0])).rejects.toThrow('API key')
    expect(goes).toBe(1)
  })

  it('a wait ends when it’s stopped, and leaves no listener behind', async () => {
    const stopper = new AbortController()
    const removed = vi.spyOn(stopper.signal, 'removeEventListener')
    await pause(0.001, stopper.signal)
    expect(removed).toHaveBeenCalledTimes(1)
    const started = Date.now()
    const waiting = pause(30, stopper.signal)
    stopper.abort()
    await waiting
    await pause(30, stopper.signal)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
