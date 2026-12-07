import { describe, expect, it, vi } from 'vitest'

const page = vi.hoisted(() => ({ finish: (_text: string) => undefined as void }))

vi.mock('electron', () => ({ net: { isOnline: () => true }, Notification: { isSupported: () => false } }))
// A page still loading out of sight, finished by the test.
vi.mock('./hiddenPage', () => ({ withHiddenPage: () => new Promise<string>((resolve) => (page.finish = resolve)) }))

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
})
