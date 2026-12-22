import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { iconNames } from './components/Icon'
import { NATIVE_THEME } from './native-theme'
import { standaloneTokens } from './standalone'

const root = join(import.meta.dirname, '../../..')
const shared = readFileSync(join(root, 'scstudios-ui/scstudios.css'), 'utf8')
const tokens = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')

const values = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,8})\b/g)].map(([, name, value]) => [name!, value!]))
const between = (css: string, start: string) => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)))
const light = values(between(shared, ':root{'))
const dark = { ...light, ...values(between(shared, '[data-theme="dark"]{')) }

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

describe('scTerra on scStudios UI', () => {
  it('takes scstudios.css as it is, in a layer utilities can win over', () => {
    expect(tokens).toContain("@import '../../../scstudios-ui/scstudios.css' layer(components);")
    expect(light['sc-page']).toBe('#ffffff')
    expect(dark['sc-page']).toBe('#101716')
  })

  it('gives native surfaces the frame’s own colours', () => {
    expect(NATIVE_THEME.light).toEqual({ background: light['sc-soft'], foreground: light['sc-ink'] })
    expect(NATIVE_THEME.dark).toEqual({ background: dark['sc-panel'], foreground: dark['sc-ink'] })
  })

  it('prints with the shared light values', () => {
    const paper = values(tokens.slice(tokens.indexOf('@media print'), tokens.indexOf('@media (prefers-contrast')))
    expect(Object.keys(paper).length).toBeGreaterThan(10)
    for (const [name, value] of Object.entries(paper)) expect([name, value]).toEqual([name, light[name]])
  })

  it('keeps words readable on everything they sit on', () => {
    for (const theme of [light, dark])
      for (const [words, under] of [
        ['ink', 'page'], ['ink-2', 'page'], ['ink-2', 'panel'], ['ink-2', 'soft'], ['ink-2', 'raised'], ['ink-nav', 'soft'], ['ink-nav', 'panel'],
        ['accent-ink', 'page'], ['accent-ink', 'soft'], ['on-accent', 'accent'], ['on-accent-soft', 'accent-soft'], ['on-accent-soft', 'soft-hover'], ['danger', 'page'], ['danger', 'panel']
      ])
        expect(contrast(theme[`sc-${words}`]!, theme[`sc-${under}`]!), `${words} on ${under}`).toBeGreaterThanOrEqual(4.5)
  })

  it('writes both themes into a page that stands alone', () => {
    const css = standaloneTokens(shared, tokens)
    expect(css).not.toContain('@import')
    expect(css).not.toContain('@font-face')
    expect(css).toContain('--sc-page: #ffffff')
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\)\{:root:not\(\[data-theme\]\)\{[^}]*--sc-page: #101716[^}]*--sc-frame: var\(--sc-panel\)/)
  })

  it('has every icon the sidebar uses', () => {
    for (const name of ['settings', 'history', 'bookmarks', 'downloads', 'reading', 'highlights', 'watching', 'archive', 'assistant', 'briefs', 'ai', 'timer', 'stats', 'blocker', 'passwords', 'vpn', 'terminal', 'processes', 'flags'])
      expect(iconNames()).toContain(name)
  })

  // A variable nothing sets is no error: the corner or colour using it just quietly goes.
  it('uses no variable that nothing sets', () => {
    const files = ['packages', 'apps/desktop/src'].flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.(tsx?|css|html)$/.test(name) && !/node_modules|\.test\.|[\\/]out[\\/]/.test(name))
        .map((name) => join(root, folder, name))
    )
    const texts = files.map((path) => readFileSync(path, 'utf8'))
    const set = new Set([shared, ...texts].flatMap((text) => [...text.matchAll(/(--sc-[\w-]+)['"]?\s*(?::|,\s*[^)]*\))/g)].map(([, name]) => name!)))
    const missing = files.flatMap((path, at) =>
      [...texts[at]!.matchAll(/var\((--sc-[\w-]+)([^\w-])/g)].filter(([, name, next]) => next !== '$' && !set.has(name!)).map(([, name]) => `${path.slice(root.length)} ${name}`)
    )
    expect(missing).toEqual([])
  })

  // Colours, sizes and corners live in scstudios.css and tokens.css. Folders join this list as they're moved over.
  it('writes no colour or corner of its own in the kit, the browser’s frame, its popups or its pages', () => {
    const app = join(root, 'apps/desktop/src/renderer/src')
    // Still in the old look (the assistant's screens), or choosing colours is what they're for.
    const waiting = /AssistantPanel|Assistant(Page|Parts)|Artifacts|Chat(Sidebar|Start)|Projects|Terminal(Page)?\.tsx/
    const pickers = /ColorPicker|MarkupPage/
    const files = [join(import.meta.dirname, 'components'), join(app, 'components'), join(app, 'overlay'), join(app, 'internal'), join(app, 'internal/pages'), join(app, 'internal/welcome'), join(app, 'installer')].flatMap((folder) =>
      readdirSync(folder)
        .map((name) => join(folder, name))
        .filter((path) => statSync(path).isFile() && /\.(tsx|css)$/.test(path) && !waiting.test(path) && !pickers.test(path) && !path.endsWith('internal.css'))
    )
    expect(files.length).toBeGreaterThan(70)
    for (const path of files) {
      const text = readFileSync(path, 'utf8')
      const found = [...text.matchAll(/#[0-9a-f]{6}\b|\boklch\(|\brgba?\(|border-radius:\s*\d|\brounded-(?:\[\d|t-|b-|l-|r-|xl|2xl)/gi)].map(([match]) => match)
      expect([path.slice(root.length), found]).toEqual([path.slice(root.length), []])
    }
  })
})
