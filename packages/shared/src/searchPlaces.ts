import { SEARCH_ENGINES } from './settings'
import type { SearchKeyword } from './url'

/** Somewhere to send one search, picked from the magnifying glass: a search engine, or a site with a keyword. */
export interface SearchPlace {
  /** `engine:bing` or `site:yt`. */
  id: string
  name: string
  template: string
}

/** The engines, then the sites from Settings › Search. One that is an engine already isn't listed twice. */
export function searchPlaces(keywords: readonly SearchKeyword[]): { engines: SearchPlace[]; sites: SearchPlace[] } {
  const engines = SEARCH_ENGINES.map(({ id, name, template }) => ({ id: `engine:${id}`, name, template }))
  const sites = keywords.filter(({ template }) => !engines.some((engine) => engine.template === template)).map(({ keyword, name, template }) => ({ id: `site:${keyword.toLowerCase()}`, name, template }))
  return { engines, sites }
}

export function searchPlaceById(id: string | null | undefined, keywords: readonly SearchKeyword[]): SearchPlace | null {
  const { engines, sites } = searchPlaces(keywords)
  return [...engines, ...sites].find((place) => place.id === id) ?? null
}

/** The places scTerra has a picture of, in packages/ui/src/icons-search.svg. */
const KNOWN = [
  ['googlemaps', /^(www\.|maps\.)?google\.[a-z.]+$/, /^\/maps/],
  ['google', /^(www\.)?google\.[a-z.]+$/, null],
  ['duckduckgo', /^((www|html|lite)\.)?duckduckgo\.com$/, null],
  ['bing', /^(www\.)?bing\.com$/, null],
  ['brave', /^search\.brave\.com$/, null],
  ['startpage', /^(www\.)?startpage\.com$/, null],
  ['ecosia', /^(www\.)?ecosia\.org$/, null],
  ['youtube', /^((www|m|music)\.)?youtube\.com$/, null],
  ['wikipedia', /^([a-z-]+\.)?(m\.)?wikipedia\.org$/, null],
  ['github', /^(www\.)?github\.com$/, null]
] as const
export type SearchMarkId = (typeof KNOWN)[number][0]

/** Which of those a search's address belongs to, whatever the person called it. */
export function searchMark(template: string): SearchMarkId | null {
  if (!URL.canParse(template)) return null
  const { hostname, pathname } = new URL(template)
  return KNOWN.find(([, host, path]) => host.test(hostname) && (!path || path.test(pathname)))?.[0] ?? null
}

/** A place's own site, for its icon among the ones already kept for bookmarks. Drawing one asks no site for anything. */
export function searchPlaceIcon(template: string, bookmarks: readonly { url: string; icon?: string | null }[]): string | null {
  if (!URL.canParse(template)) return null
  const site = (url: string) => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : null)
  const wanted = site(template)
  return bookmarks.find(({ url, icon }) => icon && site(url) === wanted)?.icon ?? null
}

export const isSearchPlaceId = (value: unknown): value is string => typeof value === 'string' && value.length <= 64 && /^(engine|site):[\w.-]+$/.test(value)

/** The engine behind a place, for its suggestions as someone types. A site has none. */
export const placeEngine = (id: string | null | undefined) => SEARCH_ENGINES.find((engine) => `engine:${engine.id}` === id) ?? null
