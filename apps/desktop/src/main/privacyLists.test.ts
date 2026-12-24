import { mkdtempSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const userData = mkdtempSync(join(tmpdir(), 'scb-lists-'))
vi.mock('electron', () => ({ app: { getPath: () => userData } }))
/** The lists as the server has them just now, and how often they were asked for. */
let served = 'first'
let fetched = 0
vi.mock('@ghostery/adblocker', () => {
  class FiltersEngine {
    constructor(readonly rules: string) {}
    /** As the library does it: what's kept is used if it can be read, whatever its age. */
    static async fromPrebuiltAdsAndTracking(fetch: (address: string) => Promise<unknown>, { path, read, write }: { path: string; read: (path: string) => Promise<Uint8Array>; write: (path: string, data: Uint8Array) => Promise<void> }) {
      try {
        return new FiltersEngine(new TextDecoder().decode(await read(path)))
      } catch {
        fetched++
        await fetch('https://lists.example/')
        if (served === 'offline') throw new Error('offline')
        await write(path, new TextEncoder().encode(served))
        return new FiltersEngine(served)
      }
    }
  }
  return { FiltersEngine, Request: {} }
})

const { PrivacyService } = await import('./privacy/service')

afterEach(() => rmSync(userData, { recursive: true, force: true }))

it('fetches the lists of trackers again once they’re old, and keeps the ones it has until then', async () => {
  const settings = { get: () => ({ trackingProtection: 'standard' }), subscribe: () => undefined }
  // The browser's own way out, which knows of the VPN.
  const asked: string[] = []
  const fetch = async (address: string) => void asked.push(address)
  const start = async () => {
    const privacy = new PrivacyService(settings as never, { get: () => undefined } as never, { fetch } as never)
    const rules = () => (privacy as unknown as { engine: { rules: string } | null }).engine?.rules
    await vi.waitFor(() => expect(rules()).toBeDefined())
    await new Promise((done) => setTimeout(done, 50))
    return { privacy, rules }
  }
  await start()
  served = 'second'
  expect((await start()).rules()).toBe('first')
  expect(fetched).toBe(1)

  const old = new Date(Date.now() - 5 * 86_400_000)
  utimesSync(join(userData, 'filters-standard.bin'), old, old)
  served = 'offline'
  const later = await start()
  expect([later.rules(), fetched]).toEqual(['first', 2])
  served = 'second'
  await later.privacy.renewLists()
  expect([later.rules(), fetched]).toEqual(['second', 3])
  expect((await start()).rules()).toBe('second')
  expect(fetched).toBe(3)
  expect(asked).toHaveLength(3)
})
