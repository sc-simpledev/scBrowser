import type { Cookie, CookiesSetDetails, Session } from 'electron'
import { describe, expect, it } from 'vitest'
import { keepSessionCookies, persistent } from './sessionCookies'

const base = { name: 'sid', value: 'abc', path: '/', secure: true, httpOnly: true, session: true, sameSite: 'lax' as const }

describe('persistent', () => {
  it('keeps a host-only cookie on its own host', () => {
    const details = persistent({ ...base, domain: 'accounts.example.com', hostOnly: true }, 1_000_000)!
    expect(details.url).toBe('https://accounts.example.com/')
    expect(details).not.toHaveProperty('domain')
    expect(details.expirationDate).toBe(1000 + 30 * 86_400)
    expect(details.sameSite).toBe('lax')
  })

  it('keeps a domain cookie for the whole domain', () => {
    const details = persistent({ ...base, domain: '.example.com', hostOnly: false, secure: false, sameSite: 'unspecified' })!
    expect(details.url).toBe('http://example.com/')
    expect(details.domain).toBe('.example.com')
    expect(details).not.toHaveProperty('sameSite')
  })

  it('skips a cookie without a domain', () => {
    expect(persistent({ ...base, domain: '' })).toBeNull()
  })
})

describe('keeping sign-ins that have no end date', () => {
  /** A cookie store that holds one cookie a name, as Chromium's does, and tells of changes a moment later. */
  function store() {
    const held = new Map<string, Cookie>()
    let tell: (event: unknown, cookie: Cookie, cause: string, removed: boolean) => void = () => undefined
    const put = (cookie: Cookie | null, name: string) => {
      const before = held.get(name)
      if (before) tell({}, before, cookie ? 'overwrite' : 'explicit', true)
      if (cookie) held.set(name, cookie)
      else held.delete(name)
      if (cookie) tell({}, cookie, 'inserted', false)
    }
    const session = {
      cookies: {
        on: (_event: string, listener: typeof tell) => void (tell = listener),
        get: async ({ name }: { name: string }) => [...held.values()].filter((cookie) => cookie.name === name),
        set: async (details: CookiesSetDetails) => {
          const gone = (details.expirationDate ?? Infinity) < Date.now() / 1000
          put(gone ? null : ({ name: details.name!, value: details.value!, domain: 'a.example', hostOnly: true, path: '/', session: false, sameSite: 'lax' } as Cookie), details.name!)
        }
      }
    } as unknown as Session
    const site = (value: string | null) => put(value === null ? null : ({ name: 'sid', value, domain: 'a.example', hostOnly: true, path: '/', session: true, sameSite: 'lax' } as Cookie), 'sid')
    return { session, site, held }
  }
  const settle = () => new Promise((done) => setTimeout(done, 20))

  it('gives one a date, and lets the site take it away again', async () => {
    const { session, site, held } = store()
    keepSessionCookies(session, () => true)
    site('one')
    await settle()
    expect(held.get('sid')).toMatchObject({ value: 'one', session: false })
    site(null)
    await settle()
    expect(held.size).toBe(0)
  })

  it('keeps the new one when a site signs out and in again in one go', async () => {
    const { session, site, held } = store()
    keepSessionCookies(session, () => true)
    site('one')
    await settle()
    site(null)
    site('two')
    await settle()
    expect(held.get('sid')).toMatchObject({ value: 'two', session: false })
  })
})
