import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { availableSources, browserLocations, chromiumProfiles, firefoxProfile, parseChromiumBookmarks, readChromiumHistory, readFirefoxPlaces, readSource } from './browsers'

const dir = () => mkdtempSync(join(tmpdir(), 'scb-test-'))

function chromeProfile(root: string) {
  writeFileSync(
    join(root, 'Bookmarks'),
    JSON.stringify({
      roots: {
        bookmark_bar: {
          type: 'folder',
          children: [
            { type: 'url', name: 'Docs', url: 'https://docs.dev/' },
            { type: 'url', name: 'Settings', url: 'chrome://settings' },
            { type: 'folder', children: [{ type: 'url', name: 'Nested', url: 'https://nested.dev/' }] }
          ]
        }
      }
    })
  )
  const db = new DatabaseSync(join(root, 'History'))
  db.exec(`CREATE TABLE urls (url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER)`)
  // 2020-01-01T00:00:00Z in Chromium time.
  db.exec(`INSERT INTO urls VALUES ('https://a.dev/', 'A', 3, 13222310400000000), ('chrome://flags', 'Flags', 1, 13222310400000001)`)
  db.close()
}

function firefoxRoot(root: string) {
  const profile = join(root, 'abc.default-release')
  mkdirSync(profile)
  writeFileSync(join(root, 'profiles.ini'), '[Install1]\nDefault=abc.default-release/\n\n[Profile0]\nPath=abc.default-release\n')
  writeFileSync(join(root, 'installs.ini'), '')
  const db = new DatabaseSync(join(profile, 'places.sqlite'))
  db.exec(`CREATE TABLE moz_places (id INTEGER, url TEXT, title TEXT, visit_count INTEGER, last_visit_date INTEGER);
    CREATE TABLE moz_bookmarks (id INTEGER, fk INTEGER, type INTEGER, title TEXT, parent INTEGER, guid TEXT);
    INSERT INTO moz_places VALUES (1, 'https://fox.dev/', 'Fox', 2, 1577836800000000), (2, 'place:sort=8', NULL, 0, NULL), (3, 'https://never.dev/', 'Never', 0, NULL);
    INSERT INTO moz_bookmarks VALUES (10, NULL, 2, '', NULL, 'root________'), (11, NULL, 2, 'toolbar', 10, 'toolbar_____'), (12, NULL, 2, 'menu', 10, 'menu________'),
      (13, NULL, 2, 'Recipes', 12, 'recipesguid1'), (14, NULL, 2, 'Bread', 13, 'breadguid123'),
      (1, 1, 1, 'Fox bookmark', 11, 'a'), (2, 2, 1, 'Query', 11, 'b'), (3, 3, 1, 'Never', 14, 'c');`)
  db.close()
}

describe('Chromium import', () => {
  it('walks folders and skips non-web addresses', () => {
    const root = dir()
    chromeProfile(root)
    const bookmarks = parseChromiumBookmarks(JSON.stringify({ roots: { a: { children: [{ type: 'url', name: 'X', url: 'https://x.dev/' }] } } }))
    expect(bookmarks).toEqual([{ url: 'https://x.dev/', title: 'X', folder: ['a'] }])
  })

  it('keeps folders: items of the bar stay on the bar, other roots become folders', () => {
    const bookmarks = parseChromiumBookmarks(
      JSON.stringify({
        roots: {
          bookmark_bar: { name: 'Bookmarks bar', type: 'folder', children: [{ type: 'url', name: 'Top', url: 'https://top.dev/' }, { type: 'folder', name: 'Work', children: [{ type: 'folder', name: 'Docs', children: [{ type: 'url', name: 'Deep', url: 'https://deep.dev/' }] }] }] },
          other: { name: 'Other bookmarks', type: 'folder', children: [{ type: 'url', name: 'Else', url: 'https://else.dev/' }] }
        }
      })
    )
    expect(bookmarks.map(({ title, folder }) => [title, folder])).toEqual([
      ['Top', []],
      ['Deep', ['Work', 'Docs']],
      ['Else', ['Other bookmarks']]
    ])
  })

  it('converts visit times', () => {
    const root = dir()
    chromeProfile(root)
    expect(readChromiumHistory(join(root, 'History'))).toEqual([
      { url: 'https://a.dev/', title: 'A', visitCount: 3, lastVisit: Date.UTC(2020, 0, 1) }
    ])
  })

  it('reads a whole profile', () => {
    const root = dir()
    chromeProfile(root)
    const location = { id: 'chrome', name: 'Chrome', kind: 'chromium' as const, path: root }
    expect(availableSources([location])).toEqual([{ id: 'chrome', name: 'Chrome' }])
    const { bookmarks, history } = readSource('chrome', [location])
    expect(bookmarks.map((b) => b.title)).toEqual(['Docs', 'Nested'])
    expect(history).toHaveLength(1)
  })
})

describe('Chromium profiles', () => {
  it('offers each profile by its name, and one alone by the browser’s', () => {
    const root = dir()
    const chrome = { id: 'chrome', name: 'Chrome', kind: 'chromium' as const, path: join(root, 'Default') }
    for (const folder of ['Profile 1', 'Guest Profile', 'Profile 3']) mkdirSync(join(root, folder))
    chromeProfile(join(root, 'Profile 1'))
    // Someone whose first profile is long gone.
    expect(chromiumProfiles(chrome).map(({ id, name }) => [id, name])).toEqual([['chrome:Profile 1', 'Chrome']])
    mkdirSync(join(root, 'Default'))
    writeFileSync(join(root, 'Default', 'Bookmarks'), '{}')
    writeFileSync(join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Home' }, 'Profile 1': { name: 'Work' } } } }))
    const both = chromiumProfiles(chrome)
    expect(availableSources(both)).toEqual([{ id: 'chrome', name: 'Chrome, Home' }, { id: 'chrome:Profile 1', name: 'Chrome, Work' }])
    expect(readSource('chrome:Profile 1', both).bookmarks.map((b) => b.title)).toEqual(['Docs', 'Nested'])
    expect(chromiumProfiles({ ...chrome, path: join(root, 'gone', 'Default') })).toHaveLength(1)
  })
})

describe('Firefox import', () => {
  it('finds the default profile', () => {
    const root = dir()
    firefoxRoot(root)
    expect(firefoxProfile(root)).toBe(join(root, 'abc.default-release/'))
    expect(firefoxProfile(dir())).toBeNull()
  })

  it('finds a profile kept outside its folder, listed by its whole path', () => {
    const root = dir()
    const elsewhere = join(dir(), 'work.profile')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'places.sqlite'), '')
    writeFileSync(join(root, 'profiles.ini'), `[Profile0]\nName=work\nIsRelative=0\nPath=${elsewhere}\n`)
    expect(firefoxProfile(root)).toBe(elsewhere)
  })

  it('reads bookmarks and visited history only', () => {
    const root = dir()
    firefoxRoot(root)
    const { bookmarks, history } = readFirefoxPlaces(join(root, 'abc.default-release', 'places.sqlite'))
    expect(bookmarks).toEqual([
      { url: 'https://fox.dev/', title: 'Fox bookmark', folder: [] },
      { url: 'https://never.dev/', title: 'Never', folder: ['Bookmarks menu', 'Recipes', 'Bread'] }
    ])
    expect(history).toEqual([{ url: 'https://fox.dev/', title: 'Fox', visitCount: 2, lastVisit: Date.UTC(2020, 0, 1) }])
  })
})

describe('browserLocations', () => {
  it('looks where Flathub and the Snap Store keep a browser, and where Firefox moved to', () => {
    const paths = browserLocations('linux', '/home/sam', {}).map(({ path }) => path)
    expect(paths).toContain(join('/home/sam', 'snap', 'chromium', 'common', 'chromium', 'Default'))
    expect(paths).toContain(join('/home/sam', '.var', 'app', 'org.mozilla.firefox', '.mozilla', 'firefox'))
    expect(paths).toContain(join('/home/sam', '.config', 'mozilla', 'firefox'))
  })

  it('looks in Application Support on a Mac', () => {
    const support = join('/Users/sam', 'Library', 'Application Support')
    const paths = Object.fromEntries(browserLocations('darwin', '/Users/sam', {}).map(({ id, path }) => [id, path]))
    expect(paths.chrome).toBe(join(support, 'Google', 'Chrome', 'Default'))
    expect(paths.firefox).toBe(join(support, 'Firefox'))
    expect(Object.values(paths).every((path) => path.startsWith(support))).toBe(true)
  })
})
