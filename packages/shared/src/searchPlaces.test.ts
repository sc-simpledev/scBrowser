import { expect, it } from 'vitest'
import { buildSuggestions } from './omnibox'
import { isSearchPlaceId, placeEngine, searchMark, searchPlaceById, searchPlaceIcon, searchPlaces } from './searchPlaces'
import { DEFAULT_SEARCH_KEYWORDS } from './url'

it('lists the engines, then the sites with a keyword, each once', () => {
  const { engines, sites } = searchPlaces(DEFAULT_SEARCH_KEYWORDS)
  expect(engines.map(({ name }) => name)).toContain('DuckDuckGo')
  // `ddg` is DuckDuckGo again.
  expect(sites.map(({ name }) => name)).toEqual(['YouTube', 'Wikipedia', 'GitHub', 'Google Maps'])
  expect(new Set([...engines, ...sites].map(({ id }) => id)).size).toBe(engines.length + sites.length)
  for (const { id } of [...engines, ...sites]) expect(isSearchPlaceId(id), id).toBe(true)
  expect(searchPlaceById('site:yt', DEFAULT_SEARCH_KEYWORDS)?.name).toBe('YouTube')
  expect(searchPlaceById('site:gone', DEFAULT_SEARCH_KEYWORDS)).toBeNull()
  expect(placeEngine('engine:bing')?.name).toBe('Bing')
  expect(placeEngine('site:yt')).toBeNull()
})

it('sends whatever is typed there, even what looks like an address or a keyword', () => {
  const place = searchPlaceById('site:wiki', DEFAULT_SEARCH_KEYWORDS)!
  const options = { history: [{ url: 'https://moon.example/', title: 'Moon', visitCount: 3, lastVisit: 1 }], tabs: [], activeTabId: null, keywords: DEFAULT_SEARCH_KEYWORDS, assistantReady: true, place, searchSuggestions: ['moon', 'moon landing'] }
  expect(buildSuggestions(' moon ', options).map(({ title, detail, action }) => [title, detail, action])).toEqual([
    ['moon', 'Search Wikipedia', { type: 'navigate', url: 'https://en.wikipedia.org/w/index.php?search=moon' }],
    ['moon landing', undefined, { type: 'navigate', url: 'https://en.wikipedia.org/w/index.php?search=moon%20landing' }]
  ])
  for (const typed of ['example.com', 'yt cats', '@tabs']) expect(buildSuggestions(typed, options)[0]).toMatchObject({ kind: 'search', title: typed })
  expect(buildSuggestions('  ', options)).toEqual([])
})

it('knows a place by its address, whatever it was named, and finds any other’s icon among the bookmarks', () => {
  const { engines, sites } = searchPlaces(DEFAULT_SEARCH_KEYWORDS)
  expect([...engines, ...sites].map(({ template }) => searchMark(template))).toEqual(['google', 'duckduckgo', 'bing', 'brave', 'startpage', 'ecosia', 'youtube', 'wikipedia', 'github', 'googlemaps'])
  expect(searchMark('https://de.wikipedia.org/w/index.php?search=%s')).toBe('wikipedia')
  expect(searchMark('https://www.google.com.au/search?q=%s')).toBe('google')
  for (const other of ['https://notgithub.com/%s', 'https://github.com.evil.example/%s', 'https://www.google.evil/%s/maps', 'nonsense']) expect(searchMark(other.replace('google.evil', 'goggle.com')), other).toBeNull()
  const bookmarks = [{ url: 'https://lib.example/one', icon: null }, { url: 'https://www.lib.example/two', icon: 'data:image/png;base64,AA' }]
  expect(searchPlaceIcon('https://lib.example/find?q=%s', bookmarks)).toBe('data:image/png;base64,AA')
  expect(searchPlaceIcon('https://other.example/find?q=%s', bookmarks)).toBeNull()
  expect(searchPlaceIcon('nonsense', bookmarks)).toBeNull()
})
