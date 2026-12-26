import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, folderItems, sanitizeSettings, WHATS_NEW } from '@scbrowser/shared'
import { replyNotice } from '../ai/replyNotice'
import { migrate } from '../storage/database'
import { BookmarksRepo } from '../storage/bookmarks'
import { forgetZoom, ZOOM_KEY, zoomedSites, zoomSite } from '../siteZoom'

describe('1.1.7: a notification when a chat reply is ready or waiting', () => {
  it('says a question is waiting, loudly, and that a reply is ready, quietly, with its first words', () => {
    expect(replyNotice({ streamId: 's', type: 'approval', approvalId: 'a', text: 'Open Dolphin?', reason: '' }, '')).toEqual({ body: 'Waiting for your answer: Open Dolphin?', urgent: true })
    expect(replyNotice({ streamId: 's', type: 'done', stopReason: 'end_turn' }, '## Summary\n\n**Three** tabs were grouped.')).toEqual({ body: 'Reply ready: Summary', urgent: false })
    expect(replyNotice({ streamId: 's', type: 'error', message: 'Rate limited' }, '')).toEqual({ body: 'The reply stopped: Rate limited', urgent: false })
  })

  it('says nothing for a reply that was stopped, by the person or by its tab closing', () => {
    expect(replyNotice({ streamId: 's', type: 'done', stopReason: 'cancelled' }, 'Half a reply')).toBeNull()
  })

  it('starts from the first words, not a fence’s tag or the code inside it', () => {
    expect(replyNotice({ streamId: 's', type: 'done', stopReason: 'end_turn' }, '```scterra-file index.html\n<h1>Hi</h1>\n```\nHere is your page.')).toEqual({ body: 'Reply ready: Here is your page.', urgent: false })
    expect(replyNotice({ streamId: 's', type: 'done', stopReason: 'end_turn' }, '```python\nprint(1)\n```')).toBeNull()
  })

  it('says nothing for a reply with no words, or for anything but those three', () => {
    expect(replyNotice({ streamId: 's', type: 'done', stopReason: 'end_turn' }, '  \n ')).toBeNull()
    expect(replyNotice({ streamId: 's', type: 'text', text: 'Hi' }, 'Hi')).toBeNull()
    expect(replyNotice({ streamId: 's', type: 'step', text: 'Opened a tab' }, '')).toBeNull()
  })

  it('is on to start with, and can be turned off', () => {
    expect(DEFAULT_SETTINGS.assistantNotify).toBe(true)
    expect(sanitizeSettings({ assistantNotify: false })).toEqual({ assistantNotify: false })
    expect(sanitizeSettings({ assistantNotify: 'yes' })).toEqual({})
  })
})

describe('1.1.7: sorting a bookmarks folder once', () => {
  it('orders a folder’s bookmarks by name, numbers counted as numbers, or by when they were added, leaving other folders alone', () => {
    const database = new DatabaseSync(':memory:')
    migrate(database)
    const repo = new BookmarksRepo(database)
    const folder = repo.addGroup('Reading')
    const other = repo.addGroup('Other')
    const add = (url: string, title: string, at: number, group: number) => {
      repo.toggle(url, title, at)
      repo.setGroup(repo.list().find((bookmark) => bookmark.url === url)!.id, group)
    }
    add('https://c.example/', 'chapter 10', 3, folder)
    add('https://a.example/', 'Chapter 2', 1, folder)
    add('https://b.example/', '', 2, folder)
    add('https://z.example/', 'Zebra', 4, other)
    add('https://y.example/', 'Yak', 5, other)
    const titles = (group: number) => repo.list().filter((bookmark) => bookmark.groupId === group).map((bookmark) => bookmark.title || bookmark.url)
    repo.sortGroup(folder, 'name')
    expect(titles(folder)).toEqual(['Chapter 2', 'chapter 10', 'https://b.example/'])
    repo.sortGroup(folder, 'date')
    expect(titles(folder)).toEqual(['Chapter 2', 'https://b.example/', 'chapter 10'])
    expect(titles(other)).toEqual(['Zebra', 'Yak'])
  })

  it('keeps a folder inside where it was, sorting only the bookmarks around it', () => {
    const database = new DatabaseSync(':memory:')
    migrate(database)
    const repo = new BookmarksRepo(database)
    const folder = repo.addGroup('Reading')
    const add = (url: string, title: string) => {
      repo.toggle(url, title)
      repo.setGroup(repo.list().find((bookmark) => bookmark.url === url)!.id, folder)
    }
    add('https://c.example/', 'Cherry')
    const inner = repo.addGroup('Inner', folder)
    add('https://a.example/', 'Apple')
    add('https://b.example/', 'Banana')
    const order = () => folderItems(repo.list(), repo.groups(), folder).map((entry) => (entry.kind === 'group' ? `[${entry.item.name}]` : entry.item.title))
    expect(order()).toEqual(['Cherry', '[Inner]', 'Apple', 'Banana'])
    repo.sortGroup(folder, 'name')
    expect(order()).toEqual(['Apple', '[Inner]', 'Banana', 'Cherry'])
    expect(repo.groups().find((group) => group.id === inner)!.parentId).toBe(folder)
  })
})

describe('1.1.7: sites with their own zoom, listed', () => {
  it('lists each zoomed site by name with its percentage, and puts one back', () => {
    const store = new Map<string, unknown>([[ZOOM_KEY, { 'news.example': 1.25, 'a.example': 0.9, odd: 'big' }]])
    const kv = { get: (key: string) => store.get(key), set: (key: string, value: unknown) => void store.set(key, value) } as never
    expect(zoomedSites(kv)).toEqual([
      { site: 'a.example', percent: 90 },
      { site: 'news.example', percent: 125 }
    ])
    forgetZoom(kv, 'news.example')
    expect(zoomedSites(kv)).toEqual([{ site: 'a.example', percent: 90 }])
    expect(zoomSite('https://news.example:8080/a?b')).toBe('news.example:8080')
  })
})

describe('1.1.7: What’s New', () => {
  const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.7')

  it('comes after 1.1.8 and before 1.1.6, and says what Full auto does and what it never does', () => {
    expect(WHATS_NEW[at - 1]!.version).toBe('1.2.0')
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.6')
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['Full auto', 'doesn’t ask first', 'risky ones included', 'still asks before anything with a password, code or card number', 'password manager', 'sudo', 'red warning', 'goes back to Auto when scTerra closes', 'password and card fields']) expect(all).toContain(said)
  })

  it('lists the other changes', () => {
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['another model', 'Keep going?', 'as PDF', 'notification', 'Pause all', 'sorts it by name', 'sites you zoomed', 'Ctrl+/', 'Ctrl+K', 'Ctrl+click', 'wrap onto the next line', 'right edge', 'Quick answers']) expect(all).toContain(said)
  })
})
