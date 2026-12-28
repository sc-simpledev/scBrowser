import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_SYNC, LOOK_PRESETS, type Settings } from '@scbrowser/shared'

vi.mock('electron', () => ({ nativeTheme: { themeSource: 'system' } }))

// Lets a test act while the sync file is being written, the one wait between reading and saving.
const writing = vi.hoisted(() => ({ during: null as (() => unknown) | null }))
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (...args: Parameters<typeof actual.rename>) => {
      await writing.during?.()
      return actual.rename(...args)
    }
  }
})

// Lets a test cut short the write of what was last shared, as a crash or a full disk would.
const base = vi.hoisted(() => ({ cutShort: false }))
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>()
  return {
    ...actual,
    writeFileSync: (...args: Parameters<typeof actual.writeFileSync>) => {
      if (!base.cutShort || !String(args[0]).includes('base.json')) return actual.writeFileSync(...args)
      actual.writeFileSync(args[0], String(args[1]).slice(0, 10))
      throw Object.assign(new Error('No space left on device'), { code: 'ENOSPC' })
    }
  }
})

import { SettingsStore } from './settings'
import { BookmarksRepo } from './storage/bookmarks'
import { migrate } from './storage/database'
import { HistoryRepo } from './storage/history'
import { KeyValueRepo } from './storage/kv'
import type { SentTab } from '@scbrowser/shared'
import { deriveKey, saltOf, seal, SyncService, unseal, type KeyVault } from './sync'

const salt = Buffer.alloc(16, 7)
const data = { ...EMPTY_SYNC, bookmarks: { 'https://a.example/': 'Private title' } }

describe('sync encryption', () => {
  it('round trips, and hides what it holds', async () => {
    const key = await deriveKey('correct horse', salt)
    const file = seal(data, key, salt)
    expect(file.includes('Private title')).toBe(false)
    expect(file.includes('a.example')).toBe(false)
    expect(saltOf(file)).toEqual(salt)
    expect(unseal(file, key)).toEqual(data)
  })

  it('refuses the wrong passphrase and any change to the file', async () => {
    const key = await deriveKey('correct horse', salt)
    const file = seal(data, key, salt)
    expect(() => unseal(file, Buffer.alloc(32))).toThrow()
    const changed = Buffer.from(file)
    changed[changed.length - 1]! ^= 1
    expect(() => unseal(changed, key)).toThrow()
  })
})

function device(folder: string, name = 'Laptop', vault: KeyVault = { encrypt: async (v) => v, decrypt: async (v) => v }) {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  const kv = new KeyValueRepo(db)
  const settings = new SettingsStore(kv)
  const history = new HistoryRepo(db)
  const bookmarks = new BookmarksRepo(db)
  const dir = mkdtempSync(join(tmpdir(), 'scb-sync-'))
  const deps = {
    kv,
    settings,
    history,
    bookmarks,
    vault,
    basePath: join(dir, 'base.json'),
    onBookmarksChanged: () => undefined,
    deviceName: () => name,
    openSent: (tabs: SentTab[]) => void opened.push(...tabs)
  }
  const sync = new SyncService(deps)
  const opened: SentTab[] = []
  /** The next start, with everything it had kept. */
  const restart = () => new SyncService(deps)
  return { sync, settings, history, bookmarks, folder, opened, db, restart, basePath: deps.basePath }
}

describe('SyncService', () => {
  const PASS = 'a long passphrase'
  const urls = (d: ReturnType<typeof device>) => d.bookmarks.list().map((b) => b.url).sort()

  it('carries bookmarks, history and settings between devices', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    one.bookmarks.toggle('https://one.example/', 'One')
    one.history.recordVisit('https://seen.example/', 'Seen')
    one.settings.set({ accent: 'iris', downloadDir: '/home/one' })
    two.bookmarks.toggle('https://two.example/', 'Two')

    expect((await one.sync.enable(folder, PASS)).error).toBeNull()
    expect((await two.sync.enable(folder, PASS)).error).toBeNull()
    await one.sync.run()

    expect(urls(one)).toEqual(['https://one.example/', 'https://two.example/'])
    expect(urls(two)).toEqual(['https://one.example/', 'https://two.example/'])
    expect(two.history.find('https://seen.example/')?.title).toBe('Seen')
    expect(two.settings.get().accent).toBe('iris')
    expect(one.settings.get().accent).toBe('iris')
    expect(two.settings.get().downloadDir).toBe('')
    expect(readFileSync(join(folder, 'scdelta-sync.bin')).includes('one.example')).toBe(false)
  })

  it('gives a computer that joins what the first one has, down to what nobody there ever changed', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    two.settings.set({ bookmarksBar: 'new-tab', uiFont: 'mono' })
    expect((await one.sync.enable(folder, PASS)).error).toBeNull()
    expect((await two.sync.enable(folder, PASS)).error).toBeNull()
    for (const { sync } of [two, one, two]) expect((await sync.run()).error).toBeNull()
    for (const { settings } of [one, two]) expect(settings.get()).toMatchObject({ bookmarksBar: 'always', uiFont: 'familjen' })
  })

  it('leaves using apps and the thinking level to each computer (bug scan after 1.1.3)', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    one.settings.allowApps()
    one.settings.set({ assistantEffort: 'high' })
    two.settings.set({ appControl: false })
    expect((await one.sync.enable(folder, PASS)).error).toBeNull()
    expect((await two.sync.enable(folder, PASS)).error).toBeNull()
    await one.sync.run()
    await two.sync.run()
    await one.sync.run()
    // A computer that has apps off no longer turns them off on the others.
    expect(one.settings.get().appControl).toBe(true)
    expect(two.settings.get().appControl).toBe(false)
    expect(two.settings.get().assistantEffort).toBeNull()
  })

  it('keeps a look chosen on one computer when another updates from a version without looks (1.3.0)', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder, 'Desktop')
    const saved = [{ name: 'Mine', look: LOOK_PRESETS[1]!.look }]
    await one.sync.enable(folder, PASS)
    await two.sync.enable(folder, PASS)
    one.settings.set({ uiFont: 'mono', uiCorners: 'square', savedLooks: saved })
    expect((await one.sync.run()).error).toBeNull()

    // 1.2.4 writes the file without what it doesn't know, and remembers none of it.
    const path = join(folder, 'scdelta-sync.bin')
    const salted = saltOf(readFileSync(path))
    const key = await deriveKey(PASS, salted)
    const without = (settings: Partial<Settings>) => Object.fromEntries(Object.entries(settings).filter(([name]) => !name.startsWith('ui') && name !== 'savedLooks'))
    const shared = unseal(readFileSync(path), key)
    writeFileSync(path, seal({ ...shared, settings: without(shared.settings) }, key, salted))
    const remembered = JSON.parse(readFileSync(two.basePath, 'utf8'))
    writeFileSync(two.basePath, JSON.stringify({ ...remembered, own: undefined, settings: without(remembered.settings) }))

    // The second computer updates: its look is only what 1.3.0 starts with.
    for (const { sync } of [two, one, two]) expect((await sync.run()).error).toBeNull()
    for (const { settings } of [one, two]) expect(settings.get()).toMatchObject({ uiFont: 'mono', uiCorners: 'square', savedLooks: saved })
  })

  it('leaves a choice only a later version has as it is, until one is made here', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    await one.sync.enable(folder, PASS)
    one.settings.set({ uiFont: 'onest' })
    await one.sync.run()
    const path = join(folder, 'scdelta-sync.bin')
    const salted = saltOf(readFileSync(path))
    const key = await deriveKey(PASS, salted)
    const font = () => unseal(readFileSync(path), key).settings.uiFont as string
    const shared = unseal(readFileSync(path), key)
    writeFileSync(path, seal({ ...shared, settings: { ...shared.settings, uiFont: 'a-later-font' as 'mono' } }, key, salted))
    for (let run = 0; run < 3; run++) expect((await one.sync.run()).error).toBeNull()
    expect(font()).toBe('a-later-font')
    expect(one.settings.get().uiFont).toBe('onest')
    one.settings.set({ uiFont: 'nunito' })
    await one.sync.run()
    expect(font()).toBe('nunito')
  })

  it('carries deletions, and clearing history stays cleared', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    one.bookmarks.toggle('https://gone.example/', 'Gone')
    one.history.recordVisit('https://gone.example/', 'Gone')
    await one.sync.enable(folder, PASS)
    await two.sync.enable(folder, PASS)
    await one.sync.run()

    two.bookmarks.toggle('https://gone.example/', 'Gone')
    two.history.clear()
    await two.sync.run()
    await one.sync.run()
    await two.sync.run()
    expect(urls(one)).toEqual([])
    expect(one.history.find('https://gone.example/')).toBeNull()
    expect(two.history.find('https://gone.example/')).toBeNull()
  })

  it('keeps what was last shared when saving it is cut short, so a deletion elsewhere stays deleted', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    one.bookmarks.toggle('https://kept.example/', 'Kept')
    one.bookmarks.toggle('https://gone.example/', 'Gone')
    await one.sync.enable(folder, PASS)
    await two.sync.enable(folder, PASS)

    base.cutShort = true
    try {
      await one.sync.run()
    } finally {
      base.cutShort = false
    }
    two.bookmarks.toggle('https://gone.example/', 'Gone')
    await two.sync.run()
    await one.sync.run()
    await two.sync.run()
    expect(urls(one)).toEqual(['https://kept.example/'])
    expect(urls(two)).toEqual(['https://kept.example/'])
  })

  it('refuses a passphrase that differs from the folder, changing nothing', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    await one.sync.enable(folder, PASS)
    await expect(two.sync.enable(folder, 'another passphrase')).rejects.toThrow("doesn't match")
    expect(two.sync.status().folder).toBeNull()
  })

  it('reports damage in the status and leaves local data alone', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    one.bookmarks.toggle('https://keep.example/', 'Keep')
    await one.sync.enable(folder, PASS)
    writeFileSync(join(folder, 'scdelta-sync.bin'), 'not ours')
    expect((await one.sync.run()).error).toBeTruthy()
    expect(urls(one)).toEqual(['https://keep.example/'])
  })

  it('sends a tab to another device, which opens it once and takes it out of the folder', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder, 'Laptop')
    const two = device(folder, 'Desktop')
    expect(one.sync.devices()).toEqual([])
    await one.sync.enable(folder, PASS)
    await two.sync.enable(folder, PASS)
    await one.sync.run()
    const targets = one.sync.devices()
    expect(targets.map((target) => target.name)).toEqual(['Desktop'])
    expect(two.sync.devices().map((target) => target.name)).toEqual(['Laptop'])
    one.sync.sendTab(targets[0]!.id, 'https://recipe.example/', 'Soup')
    // sendTab starts a sync of its own; this one waits for it rather than returning before it lands.
    await one.sync.run()
    await two.sync.run()
    expect(two.opened.map((tab) => [tab.url, tab.from])).toEqual([['https://recipe.example/', 'Laptop']])
    expect(one.opened).toEqual([])
    // Not opened a second time, here or anywhere.
    await one.sync.run()
    await two.sync.run()
    expect(two.opened).toHaveLength(1)
  })

  it("opens a sent tab only once its write to the folder lands, so a failed write doesn't open it twice", async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder, 'Laptop')
    const two = device(folder, 'Desktop')
    await one.sync.enable(folder, PASS)
    await two.sync.enable(folder, PASS)
    await one.sync.run()
    one.sync.sendTab(one.sync.devices()[0]!.id, 'https://recipe.example/', 'Soup')
    await one.sync.run()
    // The new file can't be written: a folder sits where its temporary copy goes.
    const blocker = join(folder, `scdelta-sync.bin.${process.pid}.tmp`)
    mkdirSync(blocker)
    expect((await two.sync.run()).error).toBeTruthy()
    expect(two.opened).toEqual([])
    rmSync(blocker, { recursive: true })
    expect((await two.sync.run()).error).toBeNull()
    expect(two.opened.map((tab) => tab.url)).toEqual(['https://recipe.example/'])
    await two.sync.run()
    expect(two.opened).toHaveLength(1)
  })

  it('keeps a tab sent here through a quit, or a failed write, just as it left the folder', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder, 'Laptop')
    const two = device(folder, 'Desktop')
    await one.sync.enable(folder, PASS)
    await two.sync.enable(folder, PASS)
    await one.sync.run()
    const [target] = one.sync.devices()
    one.sync.sendTab(target!.id, 'https://recipe.example/', 'Soup')
    await one.sync.run()
    writing.during = () => two.sync.stop()
    await two.sync.run().finally(() => (writing.during = null))
    expect(two.opened).toEqual([])
    const again = two.restart()
    await again.run()
    expect(two.opened.map((tab) => tab.url)).toEqual(['https://recipe.example/'])

    one.sync.sendTab(target!.id, 'https://bread.example/', 'Bread')
    await one.sync.run()
    base.cutShort = true
    await again.run().finally(() => (base.cutShort = false))
    await again.run()
    await again.run()
    expect(two.opened.map((tab) => tab.url)).toEqual(['https://recipe.example/', 'https://bread.example/'])
  })

  it('leaves the database alone once stopped, even mid-write, and still finishes the file', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    await one.sync.enable(folder, PASS)
    one.bookmarks.toggle('https://late.example/', 'Late')
    // Quitting: the database closes while the file is being written.
    writing.during = () => {
      one.sync.stop()
      one.db.close()
    }
    try {
      expect((await one.sync.run()).error).toBeNull()
    } finally {
      writing.during = null
    }
    await expect(one.sync.run()).resolves.toMatchObject({ running: false })
    const two = device(folder)
    await two.sync.enable(folder, PASS)
    expect(urls(two)).toEqual(['https://late.example/'])
  })

  it('stays off when turned off while a sync is under way', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    await one.sync.enable(folder, PASS)
    writing.during = () => one.sync.disable()
    try {
      await one.sync.run()
    } finally {
      writing.during = null
    }
    expect(one.sync.status().folder).toBeNull()
  })

  it('gives a newly chosen folder its own first sync, even with an old one still running', async () => {
    const first = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const second = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    let encrypting = () => undefined as void
    const one = device(first, 'Laptop', { encrypt: async (v) => (encrypting(), v), decrypt: async (v) => v })
    one.bookmarks.toggle('https://moved.example/', 'Moved')
    await one.sync.enable(first, PASS)
    // A timer's sync with the old folder is still writing when the new folder's key is ready.
    const ready = new Promise<void>((resolve) => (encrypting = resolve))
    writing.during = () => ready
    const old = one.sync.run()
    try {
      expect((await one.sync.enable(second, PASS)).folder).toBe(second)
    } finally {
      writing.during = null
    }
    await old
    expect(one.sync.status().folder).toBe(second)
    const two = device(second)
    await two.sync.enable(second, PASS)
    expect(urls(two)).toEqual(['https://moved.example/'])
  })
  it('leaves two folders of the same name where they are, and still takes a move from another device', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-folder-'))
    const one = device(folder)
    const two = device(folder)
    const work = one.bookmarks.addGroup('Work')
    const home = one.bookmarks.addGroup('Home')
    const workDocs = one.bookmarks.addGroup('Docs', work)
    const homeDocs = one.bookmarks.addGroup('Docs', home)
    one.bookmarks.toggle('https://work.example/', 'Work doc')
    one.bookmarks.toggle('https://home.example/', 'Home doc')
    one.bookmarks.toggle('https://loose.example/', 'Loose')
    const id = (d: ReturnType<typeof device>, url: string) => d.bookmarks.list().find((b) => b.url === url)!.id
    one.bookmarks.setGroup(id(one, 'https://work.example/'), workDocs)
    one.bookmarks.setGroup(id(one, 'https://home.example/'), homeDocs)
    const layout = (d: ReturnType<typeof device>) => {
      const groups = d.bookmarks.groups()
      const path = (groupId: number | null): string => {
        const group = groups.find((candidate) => candidate.id === groupId)
        return group ? `${path(group.parentId)}/${group.name}` : ''
      }
      return Object.fromEntries(d.bookmarks.list().map((b) => [b.url, path(b.groupId)]))
    }
    const before = layout(one)
    // The synced data has one place for each folder name, which used to move the other Docs, and its bookmark, every time.
    await one.sync.enable(folder, PASS)
    await one.sync.run()
    expect(layout(one)).toEqual(before)

    // A plain change from the other device still arrives.
    await two.sync.enable(folder, PASS)
    two.bookmarks.setGroup(id(two, 'https://loose.example/'), two.bookmarks.groups().find((group) => group.name === 'Work')!.id)
    await two.sync.run()
    await one.sync.run()
    expect(layout(one)).toEqual({ ...before, 'https://loose.example/': '/Work' })
  })
})
