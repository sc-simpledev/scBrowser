import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { migrate } from '../storage/database'
import { KeyValueRepo } from '../storage/kv'
import { TabArchive } from '../tabArchive'
import { ClosedGroups } from '../closedGroups'
import { ReadingList } from '../readingList'
import { MAX_CLOSED_GROUPS, MAX_READING_ITEMS } from '@scbrowser/shared'

vi.mock('electron', () => ({}))
const { HighlightStore } = await import('./highlights')

const kv = () => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return new KeyValueRepo(db)
}
const saved = (url: string) => ({ url, title: url, faviconUrl: null, entries: [], entryIndex: 0, container: null, lastActiveAt: 1 })

describe('tab archive', () => {
  it('keeps newest first, replaces the same page, and gives entries back once', () => {
    const archive = new TabArchive(kv(), () => undefined)
    archive.add([saved('https://a.com/'), saved('https://b.com/')], false, 10)
    archive.add([saved('https://a.com/')], true, 20)
    const list = archive.list()
    expect(list.map((tab) => tab.url)).toEqual(['https://a.com/', 'https://b.com/'])
    expect(list[0]).toMatchObject({ byHand: true, archivedAt: 20 })
    expect(archive.take(list[0]!.id)?.url).toBe('https://a.com/')
    expect(archive.take(list[0]!.id)).toBeNull()
    archive.clear()
    expect(archive.list()).toEqual([])
  })
})

describe('reading list', () => {
  it('adds each page once, marks it read when visited, and refuses other schemes', () => {
    const list = new ReadingList(kv())
    const item = list.add('https://a.com/story', 'Story')
    expect(list.add('https://a.com/story', 'Again').id).toBe(item.id)
    expect(() => list.add('sc://settings', 'x')).toThrow()
    list.markVisited('https://a.com/story')
    expect(list.get(item.id)?.readAt).not.toBeNull()
    list.patch(item.id, { readAt: null, summary: '- point' })
    expect(list.get(item.id)).toMatchObject({ readAt: null, summary: '- point' })
    list.remove(item.id)
    expect(list.list()).toEqual([])
  })

  it('makes room by letting go of pages already read, not the oldest still waiting', () => {
    const store = kv()
    const list = new ReadingList(store)
    const waiting = list.add('https://a.com/waiting', 'Waiting')
    // Full already, newest first. Added one by one, they took a slow Mac more than five seconds.
    const newer = Array.from({ length: MAX_READING_ITEMS - 1 }, (_, i) => ({ ...waiting, id: `page-${i + 1}`, url: `https://a.com/${i + 1}`, title: `Page ${i + 1}` })).reverse()
    store.set('reading:list', [...newer, waiting])
    list.markVisited('https://a.com/7')
    list.add('https://a.com/new', 'New')
    expect(list.list()).toHaveLength(MAX_READING_ITEMS)
    expect(list.get(waiting.id)?.title).toBe('Waiting')
    expect(list.has('https://a.com/7')).toBe(false)
  })
})

describe('closed tab groups', () => {
  const tab = (url: string) => ({ url, title: url, container: null })

  it('keeps two of one name with different tabs, and one closed again once', () => {
    const groups = new ClosedGroups(kv())
    groups.add('Work', [tab('https://a.com/'), tab('https://b.com/')], 1)
    groups.add('Work', [tab('https://c.com/')], 2)
    expect(groups.list().map((group) => group.tabs.length)).toEqual([1, 2])
    groups.add('Work', [tab('https://c.com/'), tab('https://d.com/')], 3)
    expect(groups.list().map((group) => group.closedAt)).toEqual([3, 1])
    // Saving a set of tabs under a name again is saving over it.
    const sets = new ClosedGroups(kv(), 'tabs:saved-sets')
    sets.add('Morning', [tab('https://a.com/')], 1)
    sets.add('Morning', [tab('https://b.com/')], 2)
    expect(sets.list().map((set) => set.closedAt)).toEqual([2])
  })

  it('keeps a saved set’s id when it’s saved over, and never drops one to make room', () => {
    const sets = new ClosedGroups(kv(), 'tabs:saved-sets')
    // Its timetable opens it by this id.
    const first = sets.add('Set 0', [tab('https://a.com/')])!
    expect(sets.add('Set 0', [tab('https://b.com/')])?.id).toBe(first.id)
    for (let i = 1; i < MAX_CLOSED_GROUPS; i++) sets.add(`Set ${i}`, [tab('https://a.com/')])
    expect(() => sets.add('One too many', [tab('https://a.com/')])).toThrow('Remove one')
    expect(sets.list()).toHaveLength(MAX_CLOSED_GROUPS)
    expect(sets.add('Set 0', [tab('https://c.com/')])?.id).toBe(first.id)
  })
})

describe('highlights', () => {
  it('keeps one per page and text, by the page without its fragment', () => {
    const store = new HighlightStore(kv())
    const first = store.add('https://a.com/post#top', 'Post', '  some   words ')
    expect(first.text).toBe('some words')
    expect(store.add('https://a.com/post', 'Post', 'some words').id).toBe(first.id)
    expect(store.forPage('https://a.com/post#elsewhere')).toHaveLength(1)
    store.setNote(first.id, 'mine')
    expect(store.list()[0]?.note).toBe('mine')
    expect(() => store.add('https://a.com/post', 'Post', '   ')).toThrow()
    store.remove(first.id)
    expect(store.list()).toEqual([])
  })
})
