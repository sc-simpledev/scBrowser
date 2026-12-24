import { session } from 'electron'
import type { PageContext } from '@scbrowser/ai'

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

const SEARCH_TIMEOUT_MS = 10_000
const PAGE_TIMEOUT_MS = 8_000
const MAX_PAGE_BYTES = 1_500_000
const RESULTS_READ = 4
const PAGE_CHARS = 9_000

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'", '#x2F': '/', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? whole
  })
}

/**
 * Puts `by` where each piece from `open` to the next `close` was, in one pass. A regex for the same
 * looks to the end of the page from every opening with no end, so a page of 100,000 of them froze the
 * app; here the first with no end is the last looked at. `lower` is the text to find `close` in.
 */
function replacePieces(html: string, open: RegExp, close: string, by: (piece: string) => string, lower = html): string {
  let out = ''
  let from = 0
  for (let match = open.exec(html); match; match = open.exec(html)) {
    const end = lower.indexOf(close, match.index + match[0].length)
    if (end === -1) break
    out += html.slice(from, match.index) + by(html.slice(match.index, end + close.length))
    from = open.lastIndex = end + close.length
  }
  return out + html.slice(from)
}

/** Small letters, A to Z only: `toLowerCase` makes some letters two (the Turkish İ), so places in it wouldn't be places in the page. */
const smallLetters = (html: string) => html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())

const stripTags = (html: string) => decodeEntities(replacePieces(html, /</g, '>', () => '')).replace(/\s+/g, ' ').trim()

/** DuckDuckGo wraps each result's address in a redirect; this takes the real one back out. */
export function resultAddress(href: string): string | null {
  const raw = decodeEntities(href)
  const absolute = raw.startsWith('//') ? `https:${raw}` : raw.startsWith('/') ? `https://duckduckgo.com${raw}` : raw
  if (!URL.canParse(absolute)) return null
  const url = new URL(absolute)
  const target = url.hostname.endsWith('duckduckgo.com') ? url.searchParams.get('uddg') : absolute
  if (!target || !URL.canParse(target)) return null
  const real = new URL(target)
  // Adverts go through DuckDuckGo's own click tracking, so they're left out.
  if (!/^https?:$/.test(real.protocol) || real.hostname.endsWith('duckduckgo.com') || /\/y\.js$/.test(real.pathname)) return null
  return real.toString()
}

/** Results from DuckDuckGo's plain HTML page, or from its lite page, which has a different layout. */
export function parseResults(html: string): SearchResult[] {
  const results: SearchResult[] = []
  const seen = new Set<string>()
  const add = (href: string, title: string, snippet: string) => {
    const url = resultAddress(href)
    if (!url || seen.has(url) || !title) return
    seen.add(url)
    results.push({ url, title: stripTags(title), snippet: stripTags(snippet) })
  }
  const full = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]*class="[^"]*result__a|$)/gi
  for (const match of html.matchAll(full)) {
    const snippet = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i.exec(match[3] ?? '')?.[1] ?? ''
    add(match[1]!, match[2]!, snippet)
  }
  if (results.length > 0) return results
  const lite = /<a[^>]*href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=class=['"]result-link['"]|$)/gi
  for (const match of html.matchAll(lite)) {
    const snippet = /class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i.exec(match[3] ?? '')?.[1] ?? ''
    add(match[1]!, match[2]!, snippet)
  }
  return results
}

/** Readable text out of a page's HTML, without running it: no scripts, styles, menus or footers. */
const DROPPED_BLOCKS = ['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'nav', 'footer', 'aside', 'form']

/**
 * Removes each block of these tags with what's inside. One pass, finding each end with indexOf: a
 * lazy regex looked to the end of the page for every unclosed tag, so a page of them froze the app.
 * An unclosed block takes the rest of the page with it, as a browser would read it.
 */
export function dropBlocks(html: string, tags: readonly string[]): string {
  const lower = smallLetters(html)
  const open = new RegExp(`<(${tags.join('|')})\\b`, 'gi')
  let out = ''
  let from = 0
  for (let match = open.exec(html); match; match = open.exec(html)) {
    if (match.index < from) continue
    out += html.slice(from, match.index) + ' '
    const close = `</${match[1]!.toLowerCase()}>`
    const end = lower.indexOf(close, match.index + match[0].length)
    if (end === -1) return out
    from = end + close.length
    open.lastIndex = from
  }
  return out + html.slice(from)
}

export function htmlToText(html: string): { title: string; text: string } {
  const lower = smallLetters(html)
  const named = lower.indexOf('<title')
  const titleEnd = named === -1 ? -1 : lower.indexOf('</title>', named)
  const title = titleEnd === -1 ? '' : stripTags(html.slice(named, titleEnd))
  // The whole of <main>, or the page's one <article>. A page of many <article> cards is read as a whole,
  // as the first card alone is only a teaser.
  const articles = html.match(/<article\b/gi)?.length ?? 0
  /** From the first of a tag to its last end. */
  const whole = (tag: string) => {
    const start = html.search(new RegExp(`<${tag}\\b`, 'i'))
    const close = `</${tag}>`
    const end = lower.lastIndexOf(close)
    return start !== -1 && end > start ? html.slice(start, end + close.length) : undefined
  }
  const kept = dropBlocks(whole('main') ?? (articles === 1 ? whole('article') : undefined) ?? whole('body') ?? html, DROPPED_BLOCKS)
  // A header holding the headline is the article's own, not the site's banner.
  const headed = replacePieces(kept, /<header\b/gi, '</header>', (block) => (/<h1\b/i.test(block) ? block : ' '), smallLetters(kept))
  const said = replacePieces(headed, /<!--/g, '-->', () => ' ')
  const lined = replacePieces(said, /<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b/gi, '>', () => '\n')
  const listed = replacePieces(lined, /<li\b/gi, '>', () => '\n• ')
  const text = decodeEntities(replacePieces(listed, /</g, '>', () => ' '))
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v ]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
  return { title, text }
}

/** Requests go through the person's own session, so the VPN and tracker blocking apply, but without cookies. */
async function get(url: string, init: RequestInit & { timeout: number }): Promise<Response> {
  return session.defaultSession.fetch(url, { ...init, credentials: 'omit', signal: AbortSignal.timeout(init.timeout) } as RequestInit)
}

/** DuckDuckGo's own date filter: the past day, week or month. */
export type Recency = 'd' | 'w' | 'm'

export async function searchWeb(query: string, recency?: Recency): Promise<SearchResult[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!q) return []
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' }
  const form = new URLSearchParams({ q, ...(recency ? { df: recency } : {}) })
  try {
    // Tests point this at a local page, as they must not reach the network.
    const endpoint = (process.env.SCB_E2E && process.env.SCB_SEARCH_URL) || 'https://html.duckduckgo.com/html/'
    const response = await get(endpoint, { method: 'POST', headers, body: form.toString(), timeout: SEARCH_TIMEOUT_MS })
    const results = response.ok ? parseResults(await response.text()) : []
    if (results.length > 0) return results
  } catch {
    // Tries the lite page below.
  }
  if (process.env.SCB_E2E && process.env.SCB_SEARCH_URL) return []
  const response = await get(`https://lite.duckduckgo.com/lite/?${form.toString()}`, { headers: { Accept: 'text/html' }, timeout: SEARCH_TIMEOUT_MS })
  if (!response.ok) throw new Error(`The search failed (${response.status}).`)
  return parseResults(await response.text())
}

/**
 * The body as text, stopping after `max` bytes: a page that doesn't say how long it is (or says less
 * than it sends) could otherwise fill memory until the timeout.
 */
export async function readCapped(response: Response, max: number): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (size < max) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.byteLength
    }
  } finally {
    // Nothing more is wanted, so the rest isn't downloaded.
    void reader.cancel().catch(() => undefined)
  }
  const bytes = Buffer.concat(chunks).subarray(0, max)
  return decoderFor(response.headers.get('content-type') ?? '', bytes).decode(bytes)
}

/** The letters a page says it's written in, by its header or its own <meta>: plenty of older ones aren't UTF-8. */
function decoderFor(type: string, bytes: Buffer): InstanceType<typeof TextDecoder> {
  const said = /charset\s*=\s*["']?([\w:.-]+)/i
  const name = said.exec(type)?.[1] ?? said.exec(/<meta\b[^>]*charset[^>]*>/i.exec(bytes.subarray(0, 4096).toString('latin1'))?.[0] ?? '')?.[1]
  try {
    return new TextDecoder(name ?? 'utf-8')
  } catch {
    return new TextDecoder()
  }
}

/** Reads one page as plain text, as the web search does. Null if it can't be read. */
export async function readResult(result: Pick<SearchResult, 'url' | 'title'>): Promise<PageContext | null> {
  try {
    const response = await get(result.url, { headers: { Accept: 'text/html,application/xhtml+xml' }, timeout: PAGE_TIMEOUT_MS })
    if (!response.ok || !/html|text\/plain/i.test(response.headers.get('content-type') ?? '')) return null
    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > MAX_PAGE_BYTES) return null
    const html = await readCapped(response, MAX_PAGE_BYTES)
    const { title, text } = htmlToText(html)
    if (text.length < 200) return null
    return { title: title || result.title, url: result.url, text: text.slice(0, PAGE_CHARS) }
  } catch {
    return null
  }
}

/**
 * Searches for the question and reads the first few results, skipping sites on the AI off list.
 * The list of results is its own source too, so the model can still name pages it couldn't read.
 */
export async function webContext(query: string, isSiteOff: (url: string) => boolean, { recency, read = RESULTS_READ, sites = [] }: { recency?: Recency; read?: number; sites?: string[] } = {}): Promise<PageContext[]> {
  const search = async (filter?: Recency) => {
    // Sites the person always wants come first, two results each, one search at a time.
    const pinned: SearchResult[] = []
    for (const site of sites.slice(0, 5)) pinned.push(...(await searchWeb(`${query} site:${site}`, filter).catch(() => [])).slice(0, 2))
    const seen = new Set<string>()
    return [...pinned, ...(await searchWeb(query, filter).catch((error: unknown) => (pinned.length > 0 ? [] : Promise.reject(error))))]
      .filter((result) => !seen.has(result.url) && !!seen.add(result.url) && !isSiteOff(result.url))
      .slice(0, Math.max(8, read + 2))
  }
  let results = await search(recency)
  // A narrow date filter can find nothing on a quiet topic, so it widens to any date.
  if (results.length === 0 && recency) results = await search()
  if (results.length === 0) return []
  const pages = (await Promise.all(results.slice(0, read).map(readResult))).filter((page): page is PageContext => page !== null)
  const list: PageContext = {
    title: `Web search: ${query.slice(0, 80)}`,
    url: `https://duckduckgo.com/?q=${encodeURIComponent(query.slice(0, 300))}`,
    text: results.map((result, i) => `${i + 1}. ${result.title}\n${result.url}\n${result.snippet}`).join('\n\n')
  }
  return [...pages, list]
}
