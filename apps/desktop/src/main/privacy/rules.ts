import { CosmeticFilter, detectFilterType, ENGINE_VERSION, evaluatePreprocessor, FiltersEngine, NetworkFilter, Resources } from '@ghostery/adblocker'
import type { RuleProblem } from '@scbrowser/shared'

/*
 * Turns lists of rules into engines that answer quickly. Nothing here needs Electron: the lists are
 * built in a process of their own (listWorker.ts), as reading them takes about a second.
 */

/** What the library says a line is, whose own names for these can't be used from here (a `const enum`). */
const FOR_REQUESTS = 1
const FOR_PAGES = 2

/** Goes up when what's built from the same lists changes, so what an older version kept is built again. */
const FORMAT = 1

/**
 * An engine for each question, as one can't tell them apart.
 * main: requests, and what's hidden on pages.
 * popups: addresses that only advert windows open ($popup, and whole sites blocked with $all or $document).
 * tags: parts of addresses to take off ($removeparam).
 * plain: where a stand-in breaks the site, so the request is only blocked (@@…$redirect-rule).
 * trusted: pages left alone altogether (@@…$document).
 */
const PARTS = ['main', 'popups', 'tags', 'plain', 'trusted'] as const
type Part = (typeof PARTS)[number]

export interface Rules extends Record<Part, FiltersEngine> {
  /** Which lists and rules it was made of. */
  key: string
  builtAt: number
}

export interface RuleSource {
  text: string
  /** uBlock Origin's own lists may use scriptlets that can do anything; nobody else's may. */
  mayTrust: boolean
}

/** What `!#if` lines are asked about. Everything else is no: this is a desktop Chromium that can't change a page's HTML on its way in. */
const HERE = new Map([
  ['true', true],
  ['ext_ublock', true],
  ['env_chromium', true],
  ['cap_user_stylesheet', true]
])

/** Rules in `!#if` blocks for other browsers are left out: for phones, Firefox, or uBlock Origin Lite. */
export function forHere(text: string): string[] {
  const kept: string[] = []
  const blocks: boolean[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('!#if ')) blocks.push(evaluatePreprocessor(line.slice(5).replace(/\s/g, ''), HERE))
    else if (line === '!#else') blocks.push(!(blocks.pop() ?? true))
    else if (line === '!#endif') blocks.pop()
    else if (line && blocks.every(Boolean)) kept.push(line)
  }
  return kept
}

/** Options the main engine reads differently, or doesn't know. Looked for first, as most rules have none of them. */
const SPECIAL = /[$,]~?(?:popup|popunder|all|removeparam|redirect(?:-rule)?|rewrite|doc|document|strict[13]p|reason)(?=[=,]|$)/
const TYPES = new Set(['script', 'image', 'stylesheet', 'css', 'xmlhttprequest', 'xhr', 'subdocument', 'frame', 'media', 'font', 'object', 'object-subrequest', 'other', 'ping', 'beacon', 'websocket'])
const WHOLE_PAGE = new Set(['doc', 'document', 'all'])
const WINDOWS = new Set(['popup', 'popunder'])
/** These change what a page gets rather than whether, so a rule for whole pages with one of them stays with the main engine. */
const CHANGES = /^(csp|inline-script|inline-font|replace|permissions|e(lem)?hide|g(eneric)?hide|s(pecific)?hide)(=|$)/

/** The options after a rule's `$`, or null if it has none. A comma inside a `/pattern/` or after a backslash isn't between two. */
function optionsOf(line: string): { pattern: string; options: string[] } | null {
  let at = line.lastIndexOf('$')
  while (at > 0 && line[at - 1] === '\\') at = line.lastIndexOf('$', at - 1)
  if (at === -1 || line[at + 1] === '/') return null
  const options = line.slice(at + 1).match(/(?:=\/(?:\\.|[^/\\])*\/|\\.|[^,])+/g) ?? []
  return { pattern: line.slice(0, at), options: options.map((option) => option.trim()) }
}

const ruleFrom = (pattern: string, options: string[]) => (options.length ? `${pattern}$${options.join(',')}` : pattern)

/** Puts one rule for requests where it belongs, written as the library reads it. */
function sortRequestRule(line: string, into: Record<Part, string[]>): void {
  const read = SPECIAL.test(line) ? optionsOf(line) : null
  if (!read) return void into.main.push(line)
  const { pattern } = read
  const exception = pattern.startsWith('@@')
  // Names for the same thing, and a note for whoever is told of the block, which the library would refuse the rule for.
  const options = read.options.filter((option) => !option.startsWith('reason=')).map((option) => option.replace(/^(~?)strict([13]p)$/, '$1$2').replace(/^rewrite=/, 'redirect='))
  const name = (option: string) => option.replace(/=.*$/s, '')
  const has = (names: Set<string>) => options.some((option) => names.has(name(option)))
  if (options.some((option) => name(option) === 'removeparam')) return void into.tags.push(ruleFrom(pattern, options))
  if (options.some((option) => CHANGES.test(option))) return void into.main.push(ruleFrom(pattern, options))
  if (exception && options.some((option) => /^redirect(-rule)?$/.test(name(option)))) {
    return void into.plain.push(ruleFrom(pattern.slice(2), options.filter((option) => !/^redirect(-rule)?$/.test(name(option)))))
  }
  const types = options.filter((option) => TYPES.has(name(option).replace(/^~/, '')))
  const others = options.filter((option) => !TYPES.has(name(option).replace(/^~/, '')) && !WINDOWS.has(name(option)) && !WHOLE_PAGE.has(name(option)) && !/^~(popup|popunder|doc|document)$/.test(option))
  if (exception ? has(WINDOWS) : has(WINDOWS) || has(WHOLE_PAGE)) into.popups.push(ruleFrom(pattern, others))
  if (exception && has(WHOLE_PAGE)) into.trusted.push(ruleFrom(pattern.slice(2), others))
  // Pages themselves are never asked about, so a rule for them alone would only take room.
  const whole = has(WINDOWS) || (has(WHOLE_PAGE) && !options.includes('all'))
  if (!whole || types.length > 0) into.main.push(ruleFrom(pattern, [...others, ...types]))
}

const SCRIPTLET = /#@?#\+js\(\s*([^,)\s]*)/

/** The names of scriptlets that can write any words or code into a page, with every name they go by. */
export function trustedScriptlets(scriptlets: { name: string; aliases: string[]; requiresTrust?: boolean }[]): Set<string> {
  return new Set(scriptlets.filter((one) => one.requiresTrust).flatMap((one) => [one.name, ...one.aliases]).flatMap((name) => [name, name.replace(/\.js$/, '')]))
}

/** Rules for pages, in the words the library knows: AdGuard and Adblock Plus have their own for the same selectors. */
const pageRule = (line: string) => line.replace(/:(?:contains|-abp-contains)\(/g, ':has-text(').replace(/:-abp-has\(/g, ':has(')

export function sortRules(sources: RuleSource[], needTrust: Set<string>): Record<Part, string> {
  const into: Record<Part, string[]> = { main: [], popups: [], tags: [], plain: [], trusted: [] }
  for (const { text, mayTrust } of sources) {
    for (const line of forHere(text)) {
      const type = detectFilterType(line)
      if (type === FOR_REQUESTS) sortRequestRule(line, into)
      else if (type === FOR_PAGES && (mayTrust || !needTrust.has(SCRIPTLET.exec(line)?.[1] ?? ''))) into.main.push(pageRule(line))
    }
  }
  return Object.fromEntries(PARTS.map((part) => [part, into[part].join('\n')])) as Record<Part, string>
}

export function buildRules(sources: RuleSource[], resources: string | null, key = '', builtAt = Date.now(), resourcesSum = ''): Rules {
  const known = resources ? Resources.parse(resources, { checksum: resourcesSum }) : null
  const sorted = sortRules(sources, trustedScriptlets(known?.scriptlets ?? []))
  const engines = Object.fromEntries(PARTS.map((part) => [part, FiltersEngine.parse(sorted[part], { loadExtendedSelectors: true })])) as Record<Part, FiltersEngine>
  if (known) engines.main.resources = known
  return { ...engines, key, builtAt }
}

/** One file: how long the note at its start is, the note, then each engine. */
export function packRules(rules: Rules): Uint8Array {
  const engines = PARTS.map((part) => rules[part].serialize())
  const note = new TextEncoder().encode(JSON.stringify({ format: FORMAT, engine: ENGINE_VERSION, key: rules.key, builtAt: rules.builtAt, sizes: engines.map(({ length }) => length) }))
  const packed = new Uint8Array(4 + note.length + engines.reduce((sum, { length }) => sum + length, 0))
  new DataView(packed.buffer).setUint32(0, note.length, true)
  let at = 4
  for (const piece of [note, ...engines]) {
    packed.set(piece, at)
    at += piece.length
  }
  return packed
}

/** Throws for a file cut short, damaged (the library checks each engine's sum), or kept by another version. */
export function unpackRules(packed: Uint8Array): Rules {
  const length = new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(0, true)
  if (length > 4096) throw new Error('Not a file of rules')
  const { format, engine, key, builtAt, sizes } = JSON.parse(new TextDecoder().decode(packed.subarray(4, 4 + length))) as { format: number; engine: number; key: string; builtAt: number; sizes: number[] }
  if (format !== FORMAT || engine !== ENGINE_VERSION) throw new Error('Rules kept by another version')
  let at = 4 + length
  const engines = PARTS.map((part, index) => {
    // A copy, as the library reads numbers straight from memory and needs them to start at an even place.
    const piece = packed.slice(at, (at += sizes[index]!))
    if (piece.length !== sizes[index]) throw new Error('Rules cut short')
    return [part, FiltersEngine.deserialize(piece)] as const
  })
  return { ...(Object.fromEntries(engines) as Record<Part, FiltersEngine>), key, builtAt }
}

/** What an older version kept, for use until the new kind has been built. */
export function rulesFromOldFile(kept: Uint8Array): Rules {
  const { main: _none, ...empty } = buildRules([], null)
  return { ...empty, main: FiltersEngine.deserialize(kept) }
}

/** The part of `FORMAT` and the library's version that a key needs, so either changing builds the rules again. */
export const RULES_VERSION = `${FORMAT}.${ENGINE_VERSION}`

/** Which of the person's own rules do nothing, and why, in words for Settings. */
export function ruleProblems(text: string, needTrust: Set<string>): RuleProblem[] {
  const problems: RuleProblem[] = []
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim()
    if (!line || line.startsWith('!') || /^#(\s|$)/.test(line) || /^\[Adblock/i.test(line)) return
    const why = problemWith(line, needTrust)
    if (why) problems.push({ line: index + 1, text: line.slice(0, 200), why })
  })
  return problems
}

function problemWith(line: string, needTrust: Set<string>): string | null {
  if (/\s/.test(line.split('$')[0]!) && !line.includes('#') && !/^[@/]/.test(line)) return 'A rule for addresses can’t have a space in it.'
  if (/#@?\??\$\??#|#@?%#|\$\$/.test(line)) return 'This is AdGuard’s own kind of rule, which scTerra can’t read.'
  if (detectFilterType(line) === FOR_PAGES) {
    const scriptlet = SCRIPTLET.exec(line)?.[1]
    if (scriptlet && needTrust.has(scriptlet)) return `${scriptlet} can put anything into a page, so only uBlock Origin’s lists may use it.`
    if (/##\^/.test(line)) return 'Rules that change a page’s HTML before it opens aren’t supported.'
    return CosmeticFilter.parse(pageRule(line)) ? null : 'The part after ## isn’t a selector scTerra knows.'
  }
  const sorted: Record<Part, string[]> = { main: [], popups: [], tags: [], plain: [], trusted: [] }
  sortRequestRule(line, sorted)
  const rules = Object.values(sorted).flat()
  if (rules.every((rule) => NetworkFilter.parse(rule) === null)) {
    const unknown = optionsOf(line)?.options.find((option) => NetworkFilter.parse(`||example.com^$${option}`) === null)
    return unknown ? `scTerra doesn’t know the option ${unknown.slice(0, 40)}.` : 'This isn’t a rule scTerra can read.'
  }
  // `*`, or a word or two letters long: it would stop most of the web, never what was meant.
  const { pattern, options } = optionsOf(line) ?? { pattern: line, options: [] }
  if (!line.startsWith('@@') && pattern.replace(/[*|^]/g, '').length < 3 && !options.some((option) => /^(domain|from|to|denyallow|removeparam)=/.test(option))) return 'This would block nearly everything. Add more of the address, or a site with $domain=.'
  return null
}
