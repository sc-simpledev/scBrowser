import type { WebContents } from 'electron'
import type { CitationTarget } from '@scbrowser/shared'

/** Its own world, so the page's scripts can't see or change what's marked. */
const WORLD = 1014

/**
 * Finds words in the page, ignoring spacing and case, as a Range, or null. Defines `scterraFind`
 * for the script that follows it. Only the page's text is read; its markup is left alone.
 */
export const FIND_RANGE_JS = `const scterraFind = (quote) => {
  if (!quote.trim() || !document.body) return null
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.parentElement && !node.parentElement.closest('script, style, noscript') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
  })
  const nodes = []
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, start: text.length })
    text += node.data
  }
  // Each letter keeps its place: toLowerCase makes two of some, such as the Turkish İ.
  const small = (letter) => (letter.toLowerCase().length === 1 ? letter.toLowerCase() : letter)
  // One pass to squash spaces, keeping where each character came from.
  const look = (gap) => {
    const wanted = quote.trim().replace(/\\s+/g, gap).split('').map(small).join('')
    let flat = ''
    const from = []
    let space = false
    for (let i = 0; i < text.length; i++) {
      if (/\\s/.test(text[i])) {
        if (space || !gap) continue
        space = true
        flat += gap
      } else {
        space = false
        flat += small(text[i])
      }
      from.push(i)
    }
    const at = flat.indexOf(wanted)
    return at < 0 ? null : { first: from[at], last: from[at + wanted.length - 1] }
  }
  // Then with no spaces at all: a page often has none between two lines or paragraphs, where the words have one.
  const place = look(' ') || look('')
  if (!place) return null
  const locate = (index) => {
    let low = 0
    for (let i = 0; i < nodes.length; i++) if (nodes[i].start <= index) low = i
    return { node: nodes[low].node, offset: index - nodes[low].start }
  }
  const start = locate(place.first)
  const end = locate(place.last)
  const range = document.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, Math.min(end.node.data.length, end.offset + 1))
  return range
}`

/** Scrolls to the words and marks them with a CSS highlight. True if they were found. */
const REVEAL = (quote: string) => `(() => {
  ${FIND_RANGE_JS}
  const range = scterraFind(${JSON.stringify(quote)})
  if (!range) return false
  if (typeof Highlight === 'function' && CSS.highlights) CSS.highlights.set('scterra-cite', new Highlight(range))
  const box = range.getBoundingClientRect()
  scrollBy({ top: box.top - innerHeight / 3, behavior: 'smooth' })
  return true
})()`

const SEEK = (seconds: number) => `(() => {
  const video = document.querySelector('video')
  if (!video) return false
  video.currentTime = ${seconds}
  void video.play().catch(() => undefined)
  return true
})()`

const MARK_CSS = '::highlight(scterra-cite) { background-color: oklch(0.85 0.16 95 / 0.55); color: inherit; }'

/** Waits for a tab that's just woken or changed page to finish loading. */
const loaded = (contents: WebContents) =>
  contents.isLoading() ? new Promise<void>((resolve) => contents.once('did-stop-loading', () => resolve())) : Promise.resolve()

/** Goes to the words or moment a citation points at, in a tab that's already showing the page. */
export async function goToTarget(contents: WebContents, target: CitationTarget): Promise<boolean> {
  await loaded(contents)
  if (contents.isDestroyed()) return false
  if (target.seconds !== null) return (await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: SEEK(target.seconds) }]).catch(() => false)) === true
  if (!target.quote) return true
  // Not as a 'user' style: Chromium never draws a ::highlight() from one.
  await contents.insertCSS(MARK_CSS).catch(() => undefined)
  return (await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: REVEAL(target.quote) }]).catch(() => false)) === true
}

/** The same page, ignoring the fragment, as a citation's tab may have scrolled to an anchor. */
export function samePage(a: string, b: string): boolean {
  if (!URL.canParse(a) || !URL.canParse(b)) return false
  const x = new URL(a)
  const y = new URL(b)
  const video = (url: URL) => url.searchParams.get('v')
  return x.origin === y.origin && x.pathname === y.pathname && video(x) === video(y)
}
