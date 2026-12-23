import { describe, expect, it, vi } from 'vitest'

const page = vi.hoisted(() => ({ finish: (_text: string) => undefined as void, now: null as { text: string; status: number } | null }))

vi.mock('electron', () => ({ net: { isOnline: () => true }, Notification: { isSupported: () => false } }))
// A page still loading out of sight, finished by the test, or one that has come with `now`.
vi.mock('./hiddenPage', () => ({
  withHiddenPage: (_url: string, read: (contents: unknown, status: number) => Promise<string | null>) =>
    page.now ? read({ executeJavaScriptInIsolatedWorld: async () => page.now!.text }, page.now.status) : new Promise<string>((resolve) => (page.finish = resolve))
}))

const { PageWatcher } = await import('./pageWatch')

describe('PageWatcher', () => {
  it('leaves the database alone when a check comes back after quitting', async () => {
    let closed = false
    const store = new Map<string, unknown>([['watch:pages', [{ id: 'w', url: 'https://example.com/', title: 'Example', selector: null, everyMinutes: 60, lastText: 'old', lastCheckedAt: 1, changedAt: null, unseen: false, error: null, added: [], removed: [] }]]])
    const kv = {
      get: (key: string) => {
        if (closed) throw new Error('database is not open')
        return store.get(key)
      },
      set: (key: string, value: unknown) => {
        if (closed) throw new Error('database is not open')
        store.set(key, value)
      }
    }
    const watcher = new PageWatcher(kv as never, { onChange: () => undefined, openTab: () => undefined })
    const checking = watcher.check('w')
    await Promise.resolve()
    // scTerra quits while the page is loading: the watcher stops, then the database closes.
    watcher.destroy()
    closed = true
    page.finish('new')
    await expect(checking).resolves.toBeUndefined()
  })

  it('checks no more of the due pages once quitting', async () => {
    let closed = false
    const due = (id: string) => ({ id, url: `https://${id}.example/`, title: id, selector: null, everyMinutes: 60, lastText: 'old', lastCheckedAt: 1, changedAt: null, unseen: false, error: null, added: [], removed: [] })
    const store = new Map<string, unknown>([['watch:pages', [due('a'), due('b')]]])
    const kv = {
      get: (key: string) => {
        if (closed) throw new Error('database is not open')
        return store.get(key)
      },
      set: (key: string, value: unknown) => {
        if (closed) throw new Error('database is not open')
        store.set(key, value)
      }
    }
    const watcher = new PageWatcher(kv as never, { onChange: () => undefined, openTab: () => undefined })
    // The regular look for due pages, which goes through them one after another.
    const ticking = (watcher as unknown as { tick: () => Promise<void> }).tick()
    await Promise.resolve()
    watcher.destroy()
    closed = true
    page.finish('new')
    await expect(ticking).resolves.toBeUndefined()
  })
  it('takes a site that is down for a failed check, not for a change to the page', async () => {
    const store = new Map<string, unknown>()
    const watcher = new PageWatcher({ get: (key: string) => store.get(key), set: (key: string, value: unknown) => void store.set(key, value) } as never, { onChange: () => undefined, openTab: () => undefined })
    const check = async (text: string, status: number) => {
      page.now = { text, status }
      await watcher.check(id)
      return watcher.list()[0]!
    }
    page.now = { text: 'Price: $10', status: 200 }
    const { id } = await watcher.add('https://shop.example/', 'Shop', null)
    expect(await check('Service unavailable', 503)).toMatchObject({ lastText: 'Price: $10', unseen: false, changedAt: null, error: 'The site answered with an error (503).' })
    // Back as it was, nothing has changed, and a real change still counts.
    expect(await check('Price: $10', 200)).toMatchObject({ unseen: false, changedAt: null, error: null })
    expect(await check('Price: $8', 200)).toMatchObject({ unseen: true, added: ['Price: $8'], removed: ['Price: $10'] })
    expect(await check('Page not found', 404)).toMatchObject({ added: ['Page not found'] })
    watcher.destroy()
    page.now = null
  })
})
