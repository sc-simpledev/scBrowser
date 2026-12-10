import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'

const parsed = vi.hoisted(() => ({ sizes: [] as number[] }))
vi.mock('electron', () => ({
  utilityProcess: {
    fork: () => {
      const handlers: Record<string, (message?: unknown) => void> = {}
      return {
        once: (event: string, handler: (message?: unknown) => void) => {
          handlers[event] = handler
          if (event === 'spawn') queueMicrotask(() => handler())
        },
        postMessage: (data: Uint8Array) => {
          parsed.sizes.push(data.length)
          queueMicrotask(() => handlers.message?.({ ok: true, title: 'Report', text: 'Words' }))
        },
        kill: () => true
      }
    }
  }
}))
vi.mock('./pdfWorker?modulePath', () => ({ default: 'pdfWorker.js' }))

import { readPdf } from './pdfText'

/** A tab whose session answers with these headers and a body made by `pull`. */
function tab(pull: (controller: ReadableStreamDefaultController<Uint8Array>) => void, headers: Record<string, string> = {}) {
  const fetch = async () => new Response(new ReadableStream<Uint8Array>({ pull }), { headers })
  return { session: { fetch } } as unknown as WebContents
}

describe('reading a tab’s PDF', () => {
  it('reads one that gives no length', async () => {
    let sent = 0
    const pdf = await readPdf(tab((controller) => (sent++ < 3 ? controller.enqueue(new Uint8Array(1024)) : controller.close())), 'https://example.com/a.pdf')
    expect(pdf).toEqual({ title: 'Report', text: 'Words' })
    expect(parsed.sizes.at(-1)).toBe(3 * 1024)
  })

  it('stops at the size limit when no length is given, rather than holding everything the site sends', async () => {
    // A site can send without end; this one stops at 100 MB so the test can't run out of memory.
    let sent = 0
    const huge = tab((controller) => {
      if (sent >= 100 * 1024 * 1024) return controller.close()
      sent += 1024 * 1024
      controller.enqueue(new Uint8Array(1024 * 1024))
    })
    expect(await readPdf(huge, 'https://example.com/huge.pdf')).toBeNull()
    expect(sent).toBeLessThanOrEqual(66 * 1024 * 1024)
  }, 10_000)
})
