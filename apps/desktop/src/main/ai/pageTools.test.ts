import { createContext, runInContext } from 'node:vm'
import type { WebContents } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'
import { rewriteSelection, togglePageGoogleTranslation } from './pageTools'
import type { AiService } from './service'

/** Google, answering each request in turn once it's let: every word with the language before it. */
const waiting: (() => void)[] = []
vi.mock('electron', () => ({
  net: {
    fetch: async (url: string, { body }: { body: string }) => {
      await new Promise<void>((done) => waiting.push(done))
      const language = new URL(url).searchParams.get('tl')
      return { ok: true, json: async () => new URLSearchParams(body).getAll('q').map((text) => [`${language}-${text}`, 'en']) }
    }
  }
}))

/** A page made of these pieces of text, one after another in its markup. */
function page(pieces: string[]) {
  const nodes = pieces.map((textContent) => ({ textContent, isConnected: true, parentElement: { tagName: 'P', isContentEditable: false, closest: () => null } }))
  const window: Record<string, unknown> = {}
  const walker = () => {
    let at = -1
    return { nextNode: () => ++at < nodes.length, get currentNode() { return nodes[at] } }
  }
  const world = createContext({ window, document: { body: {}, createTreeWalker: walker }, NodeFilter: { SHOW_TEXT: 4 } })
  const contents = { isDestroyed: () => false, executeJavaScriptInIsolatedWorld: async (_world: number, [{ code }]: [{ code: string }]) => runInContext(code, world) as unknown } as unknown as WebContents
  return { contents, shown: () => nodes.map((node) => node.textContent).join('') }
}
const turn = () => new Promise((done) => setTimeout(done, 5))
const answerAll = async () => {
  for (await turn(); waiting.length; await turn()) waiting.shift()!()
}
beforeEach(() => void (waiting.length = 0))

it('keeps the spaces between words, links and bold', async () => {
  const { contents, shown } = page(['Read the ', 'manual', ' before\n  ', 'use'])
  const done = togglePageGoogleTranslation(contents, 'Spanish')
  await answerAll()
  expect(await done).toBe('translated')
  expect(shown()).toBe('es-Read the es-manual es-before\n  es-use')
  expect(await togglePageGoogleTranslation(contents, 'Spanish')).toBe('restored')
  expect(shown()).toBe('Read the manual before\n  use')
})

it('goes to the language picked last, and back to the original, when one is picked before the other is done', async () => {
  // Two requests' worth.
  const words = Array.from({ length: 200 }, (_, index) => `word${index} `)
  const { contents, shown } = page(words)
  const first = togglePageGoogleTranslation(contents, 'Spanish')
  await turn()
  waiting.shift()!()
  await turn()
  expect(shown()).toContain('es-word0 ')
  // Another language goes by way of the original.
  expect(await togglePageGoogleTranslation(contents, 'German')).toBe('restored')
  const second = togglePageGoogleTranslation(contents, 'German')
  await answerAll()
  expect(await first).toBe('overtaken')
  expect(await second).toBe('translated')
  expect(shown()).toBe(words.map((word) => `de-${word}`).join(''))
  expect(await togglePageGoogleTranslation(contents, 'German')).toBe('restored')
  expect(shown()).toBe(words.join(''))
})

it('keeps the space at the end of what’s rewritten, so the next word doesn’t join it', async () => {
  const typed: string[] = []
  const contents = { isDestroyed: () => false, executeJavaScript: async () => 'teh draft ', insertText: async (text: string) => void typed.push(text) } as unknown as WebContents
  const ai = { complete: async () => 'the draft\n' } as unknown as AiService
  expect(await rewriteSelection(contents, ai, 'teh draft ', 'proofread')).toBe(true)
  expect(typed).toEqual(['the draft '])
})
