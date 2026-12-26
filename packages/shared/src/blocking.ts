/*
 * Ad and tracker blocking: what the main process, the page's preload and Settings agree on.
 * The rules themselves are uBlock Origin's kind, read by @ghostery/adblocker in the main process.
 */

/** Lists for sites in other languages than English, by AdGuard's number for each. Its registry gathers the ones each country keeps. */
const LANGUAGE_LISTS = {
  ar: { name: 'Arabic', list: 112 },
  bg: { name: 'Bulgarian', list: 103 },
  zh: { name: 'Chinese', list: 224 },
  cs: { name: 'Czech and Slovak', list: 105, also: ['sk'] },
  nl: { name: 'Dutch', list: 8, also: ['fy', 'af'] },
  et: { name: 'Estonian', list: 218 },
  fi: { name: 'Finnish', list: 233 },
  fr: { name: 'French', list: 16, also: ['br', 'oc', 'co'] },
  de: { name: 'German', list: 6, also: ['lb', 'gsw', 'rm'] },
  he: { name: 'Hebrew', list: 108, also: ['iw'] },
  hi: { name: 'Hindi and other Indian languages', list: 253, also: ['bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'as', 'ne', 'si'] },
  hu: { name: 'Hungarian', list: 203 },
  id: { name: 'Indonesian', list: 120, also: ['ms'] },
  it: { name: 'Italian', list: 26, also: ['sc', 'fur'] },
  ja: { name: 'Japanese', list: 7 },
  ko: { name: 'Korean', list: 227 },
  lv: { name: 'Latvian', list: 111 },
  lt: { name: 'Lithuanian', list: 110 },
  mk: { name: 'Macedonian', list: 254 },
  no: { name: 'Norwegian, Danish and Icelandic', list: 249, also: ['nb', 'nn', 'da', 'is', 'fo'] },
  fa: { name: 'Persian', list: 235, also: ['ps', 'tg'] },
  pl: { name: 'Polish', list: 27 },
  ru: { name: 'Russian', list: 1, also: ['be', 'kk'] },
  sr: { name: 'Serbian and Croatian', list: 252, also: ['hr', 'bs', 'sh'] },
  es: { name: 'Spanish and Portuguese', list: 9, also: ['pt', 'ca', 'gl', 'eu'] },
  sv: { name: 'Swedish', list: 243 },
  th: { name: 'Thai', list: 202 },
  tr: { name: 'Turkish', list: 13 },
  uk: { name: 'Ukrainian', list: 23 },
  vi: { name: 'Vietnamese', list: 214 }
} satisfies Record<string, { name: string; list: number; also?: string[] }>

export type BlockingLanguage = keyof typeof LANGUAGE_LISTS

export const BLOCKING_LANGUAGES = (Object.entries(LANGUAGE_LISTS) as [BlockingLanguage, { name: string; list: number; also?: string[] }][]).map(([id, { name, list, also = [] }]) => ({ id, name, list, codes: [id as string, ...also] }))

export const isBlockingLanguage = (value: unknown): value is BlockingLanguage => typeof value === 'string' && Object.hasOwn(LANGUAGE_LISTS, value)

/** Which of the lists suit someone whose computer is in these languages, as `de-AT` or `pt_BR`. English needs none of its own. */
export function blockingLanguagesFor(locales: readonly string[]): BlockingLanguage[] {
  const codes = new Set(locales.map((locale) => locale.toLowerCase().split(/[-_]/)[0]))
  return BLOCKING_LANGUAGES.filter((language) => language.codes.some((code) => codes.has(code))).map(({ id }) => id)
}

/** The person's own rules, as uBlock Origin writes them. */
export const MAX_OWN_RULES = 50_000

/** A line of the person's own rules that does nothing, and why. `line` counts from 1. */
export interface RuleProblem {
  line: number
  text: string
  why: string
}

/** What Settings shows beside the choices. */
export interface BlockingState {
  /** The languages of this computer that have a list. */
  suggested: BlockingLanguage[]
  /** The lists have never come, so nothing is blocked yet. */
  missing: boolean
}

/** A rule CSS can't say (an element's words, its parents), which the page's preload carries out. The trees are the library's. */
export interface ExtendedRule {
  ast: unknown
  /** Set on what matches, for the styles to find. */
  attribute?: string
  /** What to do instead of hiding: remove it, or a class or attribute of it. */
  directive?: unknown
}

/** What a page is given as it starts, before its own scripts. */
export interface PageRules {
  css: string
  scripts: string[]
  extended: ExtendedRule[]
}

/** What a page has that rules may be about, sent as it draws. */
export interface PageParts {
  classes: string[]
  ids: string[]
  /** Links to other sites only. */
  links: string[]
}

/** The most one message may hold, checked in main: a page's own scripts fill these lists. */
export const PAGE_PARTS_MAX = { each: 1000, name: 200, link: 1000 }

/** Reads a message from a page's preload, or null if it isn't one it would send. */
export function pageParts(value: unknown): PageParts | null {
  if (!value || typeof value !== 'object') return null
  const { classes, ids, links } = value as Record<string, unknown>
  const fits = (list: unknown, longest: number): list is string[] => Array.isArray(list) && list.length <= PAGE_PARTS_MAX.each && list.every((one) => typeof one === 'string' && one.length <= longest)
  return fits(classes, PAGE_PARTS_MAX.name) && fits(ids, PAGE_PARTS_MAX.name) && fits(links, PAGE_PARTS_MAX.link) ? { classes, ids, links } : null
}

/** The names a rewritten address no longer has. */
const goneFrom = (url: string, rewritten: string) => {
  const kept = new Set(new URL(rewritten).searchParams.keys())
  return new Set([...new URL(url).searchParams.keys()].filter((name) => !kept.has(name)))
}

/**
 * The address without the tags a list's rule took off. The library writes the whole query again as it
 * does so, which can change how the rest is encoded and break a signed link, so only the names are taken from it.
 */
export function withoutTags(url: string, rewritten: string): string {
  if (!URL.canParse(url) || !URL.canParse(rewritten)) return url
  const gone = goneFrom(url, rewritten)
  const [, before, search, hash] = /^([^?#]*)\?([^#]*)(#.*)?$/s.exec(url) ?? []
  if (gone.size === 0 || before === undefined || search === undefined) return url
  const kept = search.split('&').filter((part) => {
    const [name] = new URLSearchParams(part).keys()
    return part !== '' && (name === undefined || !gone.has(name))
  })
  return `${before}${kept.length ? `?${kept.join('&')}` : ''}${hash ?? ''}`
}
