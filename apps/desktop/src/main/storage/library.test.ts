import { folderItems, barItems, presetById, presetPrompt } from '@scbrowser/shared'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { BookmarksRepo } from './bookmarks'
import { ChatsRepo } from './chats'
import { migrate } from './database'
import { DownloadsRepo } from './downloads'
import { HistoryRepo } from './history'
import { KeyValueRepo } from './kv'
import { PermissionsRepo } from './permissions'

let db: DatabaseSync

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  migrate(db)
})

describe('BookmarksRepo', () => {
  it('toggles a URL on and off', () => {
    const repo = new BookmarksRepo(db)
    repo.toggle('https://a.dev/', 'A')
    expect(repo.list().map((b) => b.title)).toEqual(['A'])
    repo.toggle('https://a.dev/', 'A')
    expect(repo.list()).toEqual([])
  })
})

describe('things dropped on the bookmarks', () => {
  const three = () => {
    const repo = new BookmarksRepo(db)
    const [a, b, c] = ['a', 'b', 'c'].map((name) => repo.keep(`https://${name}.dev/`, name.toUpperCase()))
    const bar = () => barItems(repo.list(), repo.groups()).map((entry) => (entry.kind === 'group' ? `[${entry.item.name}]` : entry.item.title))
    const inside = (folder: number | null) => folderItems(repo.list(), repo.groups(), folder).map((entry) => (entry.kind === 'group' ? `[${entry.item.name}]` : entry.item.title))
    return { repo, a: a!, b: b!, c: c!, bar, inside }
  }
  const mark = (id: number) => ({ kind: 'bookmark' as const, id })

  it('finds the bookmark an address already has, rather than taking it away', () => {
    const { repo, a, bar } = three()
    expect(repo.keep('https://a.dev/', 'Another name')).toBe(a)
    expect(bar()).toEqual(['A', 'B', 'C'])
  })

  it('puts one beside another, at either side', () => {
    const { repo, a, b, c, bar } = three()
    repo.place(mark(c), { at: 'before', item: mark(a) })
    expect(bar()).toEqual(['C', 'A', 'B'])
    repo.place(mark(c), { at: 'after', item: mark(b) })
    expect(bar()).toEqual(['A', 'B', 'C'])
    // On itself, nothing.
    repo.place(mark(a), { at: 'after', item: mark(a) })
    expect(bar()).toEqual(['A', 'B', 'C'])
  })

  it('makes a folder of two in the place of the one dropped on, with a name of its own', () => {
    const { repo, a, b, c, bar, inside } = three()
    const folder = repo.place(mark(c), { at: 'on', bookmark: a })
    expect(bar()).toEqual(['[New folder]', 'B'])
    expect(inside(folder)).toEqual(['A', 'C'])
    // Folders of one name sync as one, so the next is told apart. Inside a folder, it's made in there.
    const nested = repo.place(mark(c), { at: 'on', bookmark: a })
    expect(inside(folder)).toEqual(['[New folder 2]'])
    expect(inside(nested)).toEqual(['A', 'C'])
    expect(repo.place(mark(b), { at: 'on', bookmark: b })).toBeNull()
    expect(repo.place({ kind: 'group', id: folder! }, { at: 'on', bookmark: b })).toBeNull()
  })

  it('moves into and out of folders, and never puts a folder inside itself', () => {
    const { repo, a, b, bar, inside } = three()
    const folder = repo.addGroup('Work')
    const deeper = repo.addGroup('Deeper', folder)
    repo.place(mark(a), { at: 'end', folder })
    expect(inside(folder)).toEqual(['[Deeper]', 'A'])
    // Beside something in a folder is in that folder.
    repo.place(mark(b), { at: 'before', item: mark(a) })
    expect(inside(folder)).toEqual(['[Deeper]', 'B', 'A'])
    repo.place(mark(a), { at: 'end', folder: null })
    expect(bar()).toEqual(['C', '[Work]', 'A'])
    repo.place({ kind: 'group', id: folder }, { at: 'end', folder: deeper })
    repo.place({ kind: 'group', id: folder }, { at: 'before', item: mark(b) })
    expect(bar()).toEqual(['C', '[Work]', 'A'])
    // A folder that's gone by the time of the drop: the bar.
    repo.place(mark(b), { at: 'end', folder: 9999 })
    expect(bar()).toEqual(['C', '[Work]', 'A', 'B'])
    expect(repo.place(mark(9999), { at: 'end', folder: null })).toBeNull()
  })
})

describe('ChatsRepo', () => {
  it('titles a preset chat by its topic, not its instructions', () => {
    const chats = new ChatsRepo(db)
    chats.save('p', [{ role: 'user', content: presetPrompt(presetById('swot')!, 'Our bakery', false) }])
    expect(chats.list()[0]!.title).toBe('SWOT analysis: Our bakery')
  })

  it('lists chats past the newest 200, with each Terra Code session’s folder', () => {
    const chats = new ChatsRepo(db)
    chats.save('oldest', [{ role: 'user', content: 'The first one' }], 1)
    chats.saveCode('code-1', 'Fix it', 'C:\\Work\\"new" site', '{"items":[]}', 2)
    for (let index = 0; index < 250; index++) chats.save(`c${index}`, [{ role: 'user', content: 'Hi' }], 10 + index)
    const listed = chats.list()
    expect(listed).toHaveLength(252)
    expect(listed.at(-1)).toEqual({ id: 'oldest', title: 'The first one', updatedAt: 1 })
    expect(listed.at(-2)).toEqual({ id: 'code-1', title: 'Fix it', updatedAt: 2, folder: 'C:\\Work\\"new" site' })
  })

  it('finds words whatever their letters or case, and ones with quotes or backslashes', () => {
    const chats = new ChatsRepo(db)
    chats.save('a', [{ role: 'user', content: 'Привет, это École "Verte" в C:\\Users\\Me' }])
    chats.save('b', [{ role: 'user', content: 'Hello' }])
    for (const query of ['привет', 'ПРИВЕТ', 'école', '"verte"', 'c:\\users\\me', 'verte привет']) expect(chats.search(query), query).toEqual(['a'])
    expect(chats.search('hello')).toEqual(['b'])

    const screen = JSON.stringify({ items: [{ kind: 'task', text: 'Привет: open C:\\Users\\Me and say "now"' }] })
    chats.saveCode('code-1', 'x', '/p', screen)
    for (const word of ['привет', 'c:\\users\\me', '"now"']) expect(chats.codeContaining(word, null).map((one) => one.id), word).toEqual(['code-1'])
  })

  it('looks past the newest chats that only hold a word in how they’re saved', () => {
    const chats = new ChatsRepo(db)
    chats.save('old', [{ role: 'user', content: 'Is this content any good?' }], 1)
    // Every saved message has "content" in it, as the name of its text.
    for (let index = 0; index < 220; index++) chats.save(`c${index}`, [{ role: 'user', content: 'Hi' }], 10 + index)
    expect(chats.search('content')).toEqual(['old'])
  })

  const turns = [
    { role: 'user' as const, content: 'A very long first question '.repeat(10) },
    { role: 'assistant' as const, content: 'Answer' }
  ]

  it('saves, updates, lists newest first and deletes', () => {
    const repo = new ChatsRepo(db)
    repo.save('a', turns, 1)
    repo.save('b', turns, 2)
    repo.save('a', [...turns, { role: 'user', content: 'More' }], 3)
    expect(repo.list().map((c) => c.id)).toEqual(['a', 'b'])
    expect(repo.list()[0]?.title.length).toBeLessThanOrEqual(80)
    expect(repo.get('a')?.turns).toHaveLength(3)
    repo.delete('a')
    expect(repo.get('a')).toBeNull()
    repo.clear()
    expect(repo.list()).toEqual([])
  })
})

describe('KeyValueRepo', () => {
  it('round-trips JSON and tolerates corrupt values', () => {
    const repo = new KeyValueRepo(db)
    repo.set('a', { n: 1 })
    expect(repo.get('a')).toEqual({ n: 1 })
    expect(repo.get('missing')).toBeUndefined()
    db.exec(`INSERT INTO kv VALUES ('bad', '{')`)
    expect(repo.get('bad')).toBeUndefined()
  })
})

describe('DownloadsRepo', () => {
  const item = {
    id: 'x',
    url: 'https://a.dev/f.zip',
    filename: 'f.zip',
    path: '/tmp/f.zip',
    receivedBytes: 1,
    totalBytes: 2,
    state: 'progressing' as const,
    startedAt: 1
  }

  it('marks unfinished downloads as interrupted on the next start', () => {
    new DownloadsRepo(db).save(item)
    expect(new DownloadsRepo(db).list()[0]?.state).toBe('interrupted')
  })

  it('clears only finished downloads', () => {
    const repo = new DownloadsRepo(db)
    repo.save(item)
    repo.save({ ...item, id: 'y', state: 'completed' })
    repo.clearFinishedSince(0)
    expect(repo.list().map((d) => d.id)).toEqual(['x'])
  })
})

describe('PermissionsRepo', () => {
  it('stores and revokes per-origin decisions', () => {
    const repo = new PermissionsRepo(db)
    expect(repo.get('https://a.dev', 'camera')).toBeUndefined()
    repo.set('https://a.dev', 'camera', false)
    expect(repo.get('https://a.dev', 'camera')).toBe(false)
    repo.revoke('https://a.dev', 'camera')
    expect(repo.list()).toEqual([])
  })
})

describe('HistoryRepo.searchTerms', () => {
  it('matches any term within the dates', () => {
    const repo = new HistoryRepo(db)
    repo.recordVisit('https://a.dev/gpu', 'Graphics cards', 100)
    repo.recordVisit('https://b.dev/', 'GPU news', 200)
    repo.recordVisit('https://c.dev/', 'Cooking', 300)
    expect(repo.searchTerms(['gpu'], null, null).map((e) => e.title)).toEqual(['GPU news', 'Graphics cards'])
    expect(repo.searchTerms(['gpu', 'cooking'], 150, 250).map((e) => e.title)).toEqual(['GPU news'])
    expect(repo.searchTerms(['100%'], null, null)).toEqual([])
  })
})

describe('importing', () => {
  it('keeps existing data and reports only what was new', () => {
    const history = new HistoryRepo(db)
    history.recordVisit('https://a.dev/', 'Mine', 5)
    const entries = [
      { url: 'https://a.dev/', title: 'Theirs', visitCount: 9, lastVisit: 1 },
      { url: 'https://b.dev/', title: 'B', visitCount: 2, lastVisit: 1 }
    ]
    expect(history.importMany(entries)).toBe(1)
    expect(history.list('a.dev', 10, 0)[0]?.title).toBe('Mine')

    const bookmarks = new BookmarksRepo(db)
    bookmarks.toggle('https://a.dev/', 'Mine')
    expect(bookmarks.importMany([{ url: 'https://a.dev/', title: 'X' }, { url: 'https://c.dev/', title: 'C' }, { url: 'https://c.dev/', title: 'C' }])).toBe(1)
  })

  it('brings in many bookmarks as one change, so an import that fails halfway leaves nothing behind', () => {
    const bookmarks = new BookmarksRepo(db)
    const broken = { url: 'https://b.dev/', title: null as unknown as string }
    expect(() => bookmarks.importMany([{ url: 'https://a.dev/', title: 'A' }, broken])).toThrow()
    expect(bookmarks.list()).toEqual([])
    // Nothing is left half open: the next one goes in, folders and all.
    expect(bookmarks.importMany([{ url: 'https://a.dev/', title: 'A' }])).toBe(1)
    bookmarks.placeImported([{ url: 'https://a.dev/', folder: ['Work', 'Reading'] }], new Set(['https://a.dev/']))
    expect(bookmarks.groups().map((group) => group.name)).toEqual(['Work', 'Reading'])
    expect(bookmarks.list()[0]!.groupId).toBe(bookmarks.groups()[1]!.id)
  })
})

describe('HistoryRepo management', () => {
  it('lists newest first, deletes and clears', () => {
    const repo = new HistoryRepo(db)
    repo.recordVisit('https://a.dev/', 'A', 1)
    repo.recordVisit('https://b.dev/', 'B', 2)
    expect(repo.list('', 10, 0).map((e) => e.title)).toEqual(['B', 'A'])
    repo.delete('https://b.dev/')
    expect(repo.list('', 10, 0).map((e) => e.title)).toEqual(['A'])
    repo.clear()
    expect(repo.list('', 10, 0)).toEqual([])
  })
})

describe('bookmark groups', () => {
  it('moves bookmarks into groups, orders the bar, and frees them when a group goes', () => {
    const repo = new BookmarksRepo(db)
    repo.toggle('https://a.example/', 'A')
    repo.toggle('https://b.example/', 'B')
    const [a, b] = repo.list()
    const group = repo.addGroup('Work')
    repo.setGroup(a!.id, group)
    expect(repo.list().find((x) => x.id === a!.id)?.groupId).toBe(group)

    repo.arrange([
      { kind: 'bookmark', id: b!.id },
      { kind: 'group', id: group }
    ])
    expect(repo.groups()[0]?.position).toBe(1)
    expect(repo.list().find((x) => x.id === b!.id)?.position).toBe(0)

    repo.removeGroup(group)
    expect(repo.groups()).toEqual([])
    expect(repo.list().find((x) => x.id === a!.id)?.groupId).toBeNull()
  })

  it('edits a name and address, refusing a duplicate address', () => {
    const repo = new BookmarksRepo(db)
    repo.toggle('https://a.example/', 'A')
    repo.toggle('https://b.example/', 'B')
    const [a] = repo.list()
    repo.edit(a!.id, 'New', 'https://c.example/')
    expect(repo.list()[0]).toMatchObject({ title: 'New', url: 'https://c.example/' })
    expect(() => repo.edit(a!.id, 'New', 'https://b.example/')).toThrow()
  })
})
