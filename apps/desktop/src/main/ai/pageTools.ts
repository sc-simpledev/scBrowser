import type { WebContents } from 'electron'
import { parseTranslation, rewritePrompt, translatePrompt, type RewriteStyle } from '@scbrowser/ai'
import type { TranslateLanguage } from '@scbrowser/shared'
import { translateWithGoogle } from './googleTranslate'
import type { AiService } from './service'

const TRANSLATE_WORLD = 1004
const MAX_BATCH_CHARS = 4000
const MAX_BATCHES = 5

const MAX_TEXTS = 2000

/** The page's words, or null once a translated page has been put back. Code, what a page says to leave, and what someone is writing stay as they are. */
const COLLECT = `(() => {
  // A page that moved on by itself has none of what was translated, so it's a page to translate.
  if (window.__scbOriginal && [...window.__scbOriginal.keys()].some((node) => node.isConnected)) {
    for (const [node, text] of window.__scbOriginal) node.textContent = text
    window.__scbOriginal = null
    return null
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (nodes.length <= ${MAX_TEXTS} && walker.nextNode()) {
    const node = walker.currentNode
    const parent = node.parentElement
    if (node.textContent.trim().length > 1 && /\\p{L}/u.test(node.textContent) && !parent?.isContentEditable && !parent?.closest('script,style,noscript,code,pre,textarea,[translate="no"],.notranslate')) nodes.push(node)
  }
  const more = nodes.length > ${MAX_TEXTS}
  window.__scbNodes = nodes.slice(0, ${MAX_TEXTS})
  window.__scbOriginal = new Map()
  return { texts: window.__scbNodes.map((node) => node.textContent.trim()), more }
})()`

/** Puts translated words in, between the spaces that kept them off the link or bold words beside them. False once the page has gone. */
const apply = (start: number, texts: string[]) => `((start, texts) => {
  if (!window.__scbNodes) return false
  texts.forEach((text, index) => {
    const node = window.__scbNodes[start + index]
    const was = node.textContent
    window.__scbOriginal.set(node, was)
    node.textContent = /^\\s*/.exec(was)[0] + text.trim() + /\\s*$/.exec(was)[0]
  })
  return true
})(${start}, ${JSON.stringify(texts)})`

const run = <T>(contents: WebContents, code: string) =>
  contents.executeJavaScriptInIsolatedWorld(TRANSLATE_WORLD, [{ code }]) as Promise<T>

interface BatchLimits {
  chars: number
  items: number
  batches: number
}
/** A model's replies cost credit and take time, so it's kept to the start of long pages. */
const AI_LIMITS: BatchLimits = { chars: MAX_BATCH_CHARS, items: Number.POSITIVE_INFINITY, batches: MAX_BATCHES }
/** Enough for most long articles, without looking like a flood of requests. */
const GOOGLE_LIMITS: BatchLimits = { chars: 4500, items: 120, batches: 25 }

function batches(texts: string[], limits: BatchLimits): { start: number; texts: string[] }[] {
  const result: { start: number; texts: string[] }[] = []
  let current: string[] = []
  let size = 0
  let start = 0
  texts.forEach((text, index) => {
    if ((size + text.length > limits.chars || current.length >= limits.items) && current.length > 0) {
      result.push({ start, texts: current })
      current = []
      size = 0
      start = index
    }
    current.push(text)
    size += text.length
  })
  if (current.length > 0) result.push({ start, texts: current })
  return result
}

export type TranslateOutcome = 'restored' | 'translated' | 'partly' | 'failed' | 'busy' | 'gone'

/** Pages being translated: starting again would take the half-translated words for the original. */
const busy = new WeakSet<WebContents>()

/** Translates the page in place, or restores it if it's already translated. */
async function translatePage(contents: WebContents, limits: BatchLimits, translate: (texts: string[]) => Promise<string[] | null>): Promise<TranslateOutcome> {
  if (busy.has(contents)) return 'busy'
  busy.add(contents)
  try {
    return await translateWords(contents, limits, translate)
  } finally {
    busy.delete(contents)
  }
}

async function translateWords(contents: WebContents, limits: BatchLimits, translate: (texts: string[]) => Promise<string[] | null>): Promise<TranslateOutcome> {
  const found = await run<{ texts: string[]; more: boolean } | null>(contents, COLLECT)
  if (found === null) return 'restored'
  const all = batches(found.texts, limits)
  const chosen = all.slice(0, limits.batches)
  let done = 0
  for (const batch of chosen) {
    const translated = await translate(batch.texts).catch(() => null)
    if (!translated) continue
    if (contents.isDestroyed() || !(await run<boolean>(contents, apply(batch.start, translated)))) return 'gone'
    done++
  }
  if (done === 0) {
    await run(contents, 'window.__scbOriginal = null')
    return 'failed'
  }
  return done === all.length && !found.more ? 'translated' : 'partly'
}

export const togglePageTranslation = (contents: WebContents, ai: AiService, language: string) =>
  translatePage(contents, AI_LIMITS, async (texts) => parseTranslation(await ai.complete(translatePrompt(language), JSON.stringify(texts)), texts.length))

export const togglePageGoogleTranslation = (contents: WebContents, language: TranslateLanguage) =>
  translatePage(contents, GOOGLE_LIMITS, (texts) => translateWithGoogle(texts, language))

/** What's selected now, in a field or the page, so a slow reply can't overwrite something else. */
const SELECTED = `(() => {
  const element = document.activeElement
  if (element && typeof element.selectionStart === 'number') return element.value.slice(element.selectionStart, element.selectionEnd)
  return String(window.getSelection())
})()`

/** Replaces the selected text with a rewrite, as typing would, so undo works. */
export async function rewriteSelection(contents: WebContents, ai: AiService, text: string, style: RewriteStyle): Promise<boolean> {
  const rewritten = (await ai.complete(rewritePrompt(style), text)).trim()
  if (!rewritten || contents.isDestroyed()) return false
  const current = await contents.executeJavaScript(SELECTED)
  if (current !== text) return false
  await contents.insertText(rewritten)
  return true
}
