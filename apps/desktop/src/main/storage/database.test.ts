import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BookmarksRepo } from './bookmarks'
import { openDatabase, openProfileDatabase } from './database'
import { KeyValueRepo } from './kv'

const NOW = new Date('2026-12-23T09:30:00Z')
let dir = ''
let path = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'scb-db-'))
  path = join(dir, 'browser.db')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('a damaged profile database', () => {
  it('is opened as it is when nothing is wrong', () => {
    const first = openProfileDatabase(path, NOW)
    new KeyValueRepo(first.db).set('settings', { theme: 'dark' })
    first.db.close()
    const { db, damaged } = openProfileDatabase(path, NOW)
    expect([damaged, new KeyValueRepo(db).get('settings')]).toEqual([null, { theme: 'dark' }])
    db.close()
  })

  it('that isn’t a database any more is put aside, not deleted, and scTerra starts with a new one', () => {
    // What a power cut can leave behind: a file of the right size with nothing in it.
    writeFileSync(path, Buffer.alloc(40_960))
    const { db, damaged } = openProfileDatabase(path, NOW)
    expect(damaged).toBe(join(dir, 'browser-damaged-20261223093000.db'))
    expect(readFileSync(damaged!)).toHaveLength(40_960)
    new KeyValueRepo(db).set('settings', { theme: 'dark' })
    expect(new KeyValueRepo(db).get('settings')).toEqual({ theme: 'dark' })
    db.close()
  })

  it('keeps what can still be read on both sides of the damage, with no bookmark lost in a folder that’s gone', () => {
    const before = openDatabase(path)
    const bookmarks = new BookmarksRepo(before)
    const folder = bookmarks.addGroup('Work')
    bookmarks.importMany(Array.from({ length: 50 }, (_, n) => ({ url: `https://${n}.example/`, title: `Page ${n}` })))
    bookmarks.setGroup(bookmarks.list()[0]!.id, folder)
    // The folder's own row is lost.
    before.exec('PRAGMA foreign_keys = OFF; DELETE FROM bookmark_groups')
    const kv = new KeyValueRepo(before)
    // Together, as Windows takes milliseconds over each write of its own.
    before.exec('BEGIN')
    for (let n = 0; n < 2000; n++) kv.set(`key-${n}`, 'x'.repeat(300))
    before.exec('COMMIT')
    before.close()
    // A stretch in the middle of the settings goes bad.
    const file = readFileSync(path)
    file.fill(0x5a, 4096 * 60, 4096 * 80)
    writeFileSync(path, file)
    expect(() => openDatabase(path)).toThrow(/malformed/)

    const { db, damaged } = openProfileDatabase(path, NOW)
    expect(damaged).not.toBeNull()
    const kept = new KeyValueRepo(db)
    expect([kept.get('key-0'), kept.get('key-1999')]).toEqual(['x'.repeat(300), 'x'.repeat(300)])
    const { n } = db.prepare('SELECT count(*) AS n FROM kv').get() as { n: number }
    expect(n).toBeGreaterThan(1000)
    expect(n).toBeLessThan(2000)
    const after = new BookmarksRepo(db)
    expect(after.list()).toHaveLength(50)
    expect(after.list().filter((one) => one.groupId !== null)).toEqual([])
    db.close()
    // Opens as usual from now on.
    const again = openProfileDatabase(path, NOW)
    expect(again.damaged).toBeNull()
    again.db.close()
    expect(readdirSync(dir).filter((name) => name.includes('damaged') && name.endsWith('.db'))).toHaveLength(1)
  })
})
