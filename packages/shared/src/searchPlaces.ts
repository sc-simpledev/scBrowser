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

export const isSearchPlaceId = (value: unknown): value is string => typeof value === 'string' && value.length <= 64 && /^(engine|site):[\w.-]+$/.test(value)

/** The engine behind a place, for its suggestions as someone types. A site has none. */
export const placeEngine = (id: string | null | undefined) => SEARCH_ENGINES.find((engine) => `engine:${engine.id}` === id) ?? null
