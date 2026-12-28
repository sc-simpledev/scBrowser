import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { iconNames } from './components/Icon'
import { searchMarks } from './components/SearchMark'
import { NATIVE_THEME } from './native-theme'
import { lookSheet, standaloneLooks, standaloneTokens } from './standalone'

const root = join(import.meta.dirname, '../../..')
const shared = readFileSync(join(root, 'scstudios-ui/scstudios.css'), 'utf8')
const tokens = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8')

/** Whether a copy is still the file in scstudios-ui it was made from. */
const same = (copy: string, original: string) => readFileSync(join(root, copy)).equals(readFileSync(join(root, 'scstudios-ui', original)))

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

  it('gives the website the same stylesheet, font, icons and logo', () => {
    for (const file of ['scstudios.css', 'FamiljenGrotesk.woff2', 'FamiljenGrotesk-OFL.txt', 'icons.svg']) expect(same(`assets/${file}`, file), file).toBe(true)
    for (const file of ['logo.svg', 'icon.svg', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) expect(same(`assets/${file}`, `logos/scterra/${file}`), file).toBe(true)
    // One page asks for them beside itself, as it's in the root, and the other from the root.
    for (const [page, assets] of [['index.html', 'assets'], ['docs/index.html', '/assets']] as const) {
      const text = readFileSync(join(root, page), 'utf8')
      for (const file of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'logo.svg']) expect(text, page).toContain(`"${assets}/${file}"`)
    }
  })

  // electron-builder and the setup take these by name, so an old one left here would only be seen once someone installed it.
  it('packages the app with the logo’s own icons', () => {
    const build = 'apps/desktop/build'
    for (const [file, drawn] of [['icon.png', 'scterra-1024.png'], ['icon.ico', 'scterra.ico'], ['icon.icns', 'scterra.icns']] as const) expect(same(`${build}/${file}`, `logos/scterra/desktop/${drawn}`), file).toBe(true)
    // The Linux folder has no 24 px file. The Windows one holds a drawing at that size, which is what's used.
    const ico = readFileSync(join(root, 'scstudios-ui/logos/scterra/desktop/scterra.ico'))
    const entry = Array.from({ length: ico.readUInt16LE(4) }, (_, at) => 6 + at * 16).find((at) => ico[at] === 24)!
    const size24 = ico.subarray(ico.readUInt32LE(entry + 12), ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8))
    for (const name of readdirSync(join(root, build, 'icons'))) {
      const size = Number(name.split('x')[0])
      expect(size === 24 ? readFileSync(join(root, build, 'icons', name)).equals(size24) : same(`${build}/icons/${name}`, `logos/scterra/desktop/linux/scterra-${size}.png`), name).toBe(true)
    }
    const config = readFileSync(join(root, 'apps/desktop/electron-builder.yml'), 'utf8')
    for (const icon of ['icon: build/icons', 'icon: build/icon.ico', 'icon: build/icon.icns']) expect(config).toMatch(new RegExp(`^  ${icon}$`, 'm'))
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

  it('draws the logo in its own two sets of colours, and no accent’s', () => {
    for (const [file, block] of [['logo.svg', "[data-logo-on='light'] {"], ['logo-on-dark.svg', "[data-logo-on='dark'] {"]] as const) {
      const fills = [...readFileSync(join(root, 'scstudios-ui/logos/scterra', file), 'utf8').matchAll(/fill="(#[0-9a-f]{6})"/g)].map(([, fill]) => fill)
      const set = values(between(tokens, block))
      expect([set['sc-logo'], set['sc-logo-tile'], ...fills.slice(2).map(() => set['sc-logo-name'])], file).toEqual(fills)
    }
    // The small one names its colours in a style of its own, which LogoMark puts the same two tokens in place of.
    const small = readFileSync(join(root, 'scstudios-ui/logos/scterra/favicon.svg'), 'utf8')
    const [onLight, onDark] = [values(between(tokens, "[data-logo-on='light'] {")), values(between(tokens, "[data-logo-on='dark'] {"))]
    expect(small).toContain(`.m{fill:${onLight['sc-logo']}}.t{fill:${onLight['sc-logo-tile']}}@media(prefers-color-scheme:dark){.m{fill:${onDark['sc-logo']}}}`)
    expect(onDark['sc-logo-tile']).toBe(onLight['sc-logo-tile'])
    expect(small.match(/class="[mt]"/g)).toEqual(['class="m"', 'class="t"'])
  })

  // The look scTerra comes with is tokens.css alone: nothing from sc://design may touch it.
  it('starts every rule of a look from that look’s mark', () => {
    const design = readFileSync(join(import.meta.dirname, 'design.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // What's before a brace is a selector, unless it's inside another rule, where @media's are.
    const selectors = [...design.matchAll(/(?:^|[}{;])\s*([^{};]+)\{/g)].map(([, selector]) => selector!.trim()).filter((selector) => !selector.startsWith('@'))
    expect(selectors.length).toBeGreaterThan(60)
    const mark = /^:root(?:\[data-theme='dark'\])?(?::is\()?\[data-(?:font|corners|buttons|icons|panels|assistant|brief)/
    expect(selectors.filter((selector) => !mark.test(selector))).toEqual([])
  })

  it('draws a look’s pictures from the same rules, kept to themselves', () => {
    const sheet = lookSheet(shared, tokens, readFileSync(join(import.meta.dirname, 'design.css'), 'utf8'))
    expect(sheet).not.toMatch(/:root|@import|@font-face/)
    expect(sheet).toContain(".look[data-corners='round']")
    expect(sheet).toContain('.sc-btn--primary')
  })

  it('gives a page built in the main process the fonts by the names they’re built with', () => {
    const urls = [...standaloneLooks(readFileSync(join(import.meta.dirname, 'fonts.css'), 'utf8'), '').matchAll(/url\('([^']+)'\)/g)].map(([, url]) => url!)
    expect(urls.length).toBeGreaterThan(15)
    for (const url of urls) expect(url).toMatch(/^\/assets\/[\w-]+\.woff2$/)
  })

  it('has a mark for each search engine', () => {
    expect(searchMarks()).toEqual(expect.arrayContaining(['google', 'duckduckgo', 'bing', 'brave', 'startpage', 'ecosia', 'youtube', 'wikipedia', 'github', 'googlemaps']))
  })

  it('has every icon the sidebar uses', () => {
    for (const name of ['settings', 'history', 'bookmarks', 'downloads', 'reading', 'highlights', 'watching', 'archive', 'assistant', 'briefs', 'ai', 'timer', 'stats', 'blocker', 'passwords', 'vpn', 'terminal', 'processes', 'flags', 'design'])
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

  // Colours, sizes and corners live in scstudios.css and tokens.css.
  const app = join(root, 'apps/desktop/src/renderer/src')
  const drawn = [join(import.meta.dirname, 'components'), app].flatMap((folder) =>
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.(tsx?|css)$/.test(name) && !/\.test\./.test(name))
      .map((name) => join(folder, name))
  )

  it('writes no colour or corner of its own anywhere in the browser', () => {
    // Choosing colours is what the first two are for, flags are their own looks, the globe is a picture, and the rest is what pages or terminals ask for.
    const own = /ColorPicker|MarkupPage|funFlags|welcome[\\/]globe|internal\.css|terminal[\\/]xterm/
    const files = drawn.filter((path) => /\.(tsx|css)$/.test(path) && !own.test(path))
    expect(files.length).toBeGreaterThan(120)
    for (const path of files) {
      const text = readFileSync(path, 'utf8')
      const found = [...text.matchAll(/#[0-9a-f]{6}\b|\boklch\(|\brgba?\(|border-radius:\s*\d|\brounded-(?:\[\d|t-|b-|l-|r-|xl|2xl)/gi)].map(([match]) => match)
      expect([path.slice(root.length), found]).toEqual([path.slice(root.length), []])
    }
  })

  // Tailwind makes nothing of a class it doesn't know, so one of these would only be missing from the screen.
  it('uses no name from before scStudios UI', () => {
    const old = /(?<![\w-])(?:(?:text|bg|border|ring|fill|stroke|divide|outline|from|to|via|placeholder|caret|decoration)-(?:bg|surface(?:-hover|-active)?|field|border(?:-strong)?|text(?:-muted|-faint)?|link(?:-hover)?)(?![\w-])|text-2xs|shadow-[123])(?![\w-])/g
    for (const path of drawn) expect([path.slice(root.length), [...readFileSync(path, 'utf8').matchAll(old)].map(([match]) => match)]).toEqual([path.slice(root.length), []])
  })
})
