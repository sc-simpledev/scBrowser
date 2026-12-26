import { Request } from '@ghostery/adblocker'
import { describe, expect, it, vi } from 'vitest'
import { rulesForPage, siteOf, stylesForParts } from './pages'
import { buildRules, forHere, packRules, ruleProblems, rulesFromOldFile, sortRules, trustedScriptlets, unpackRules, type Rules } from './rules'

vi.mock('electron', () => ({ ipcMain: {} }))

const RESOURCES = JSON.stringify({
  scriptlets: [
    { name: 'set-constant.js', aliases: ['set.js'], dependencies: [], body: 'function set(name, value) { globalThis[name] = value }' },
    { name: 'trusted-set-cookie.js', aliases: ['trusted-cookie.js'], dependencies: [], requiresTrust: true, body: 'function cookie() {}' }
  ],
  redirects: [{ name: 'noop.js', aliases: ['noopjs'], contentType: 'application/javascript', body: '(function() {})()' }]
})
const build = (...lines: string[]) => buildRules([{ text: lines.join('\n'), mayTrust: true }], RESOURCES)
const ask = (engine: Rules['main'], url: string, sourceUrl = 'https://site.example/', type: 'script' | 'other' | 'mainFrame' = 'script') => engine.match(Request.fromRawDetails({ url, sourceUrl, type }))

describe('reading lists', () => {
  it('leaves out rules for other browsers', () => {
    expect(forHere(['a', '!#if env_firefox', 'b', '!#else', 'c', '!#endif', '!#if (ext_ublock && !env_mobile)', 'd', '!#if cap_html_filtering', 'e', '!#endif', '!#endif', '  f  ', ''].join('\r\n'))).toEqual(['a', 'c', 'd', 'f'])
    // One too many ends shouldn't take the rest of the list with it.
    expect(forHere('!#endif\na\n!#else\nb')).toEqual(['a'])
  })

  it('sorts rules by the question they answer', () => {
    const sorted = sortRules([{ text: ['||a.example^$popup', '||b.example^$popup,script,3p', '||c.example^$all', '||d.example^$document', '@@||e.example^$popup', '||f.example^$removeparam=x', '@@||g.example^$script,redirect-rule=noopjs,domain=s.example', '@@||h.example^$document', '||i.example^$doc,reason=scam', '/^https:\\/\\/j\\.[a-z]{2,}$/$script,strict3p', "||k.example^$doc,csp=script-src 'self'"].join('\n'), mayTrust: true }], new Set())
    expect(sorted.popups.split('\n')).toEqual(['||a.example^', '||b.example^$3p', '||c.example^', '||d.example^', '@@||e.example^', '||i.example^'])
    expect(sorted.main.split('\n')).toEqual(['||b.example^$3p,script', '||c.example^', '/^https:\\/\\/j\\.[a-z]{2,}$/$3p,script', "||k.example^$doc,csp=script-src 'self'"])
    expect([sorted.tags, sorted.plain, sorted.trusted]).toEqual(['||f.example^$removeparam=x', '||g.example^$script,domain=s.example', '||h.example^'])
  })

  it('lets only trusted lists use the scriptlets that can do anything, by any of their names', () => {
    const text = 's.example##+js(trusted-set-cookie, a, b)\ns.example##+js(trusted-cookie.js, a, b)\ns.example##+js(set-constant, a, b)'
    const needTrust = trustedScriptlets(JSON.parse(RESOURCES).scriptlets)
    expect(sortRules([{ text, mayTrust: false }], needTrust).main).toBe('s.example##+js(set-constant, a, b)')
    expect(sortRules([{ text, mayTrust: true }], needTrust).main.split('\n')).toHaveLength(3)
  })

  it('knows other blockers’ words for the same selectors', () => {
    const { main } = build('s.example##.card:contains(Werbung)', 's.example##.ad:-abp-has(> img)')
    const { extended, css } = rulesForPage(main, 'https://s.example/')
    expect(extended).toHaveLength(1)
    expect(css).toContain('.ad:has(> img)')
  })
})

describe('the rules, once built', () => {
  const rules = build('||ads.example^', '||ads.example/tag.js$script,redirect=noopjs', '||win.example^$popup', '||site.example^$removeparam=ref', '##.banner', 's.example##+js(set, seen, 1)', 's.example##.paid')

  it('come back from their file as they went in', () => {
    const back = unpackRules(packRules({ ...rules, key: 'k1', builtAt: 5 }))
    expect([back.key, back.builtAt]).toEqual(['k1', 5])
    expect(ask(back.main, 'https://ads.example/tag.js').redirect?.body).toBe('(function() {})()')
    expect(ask(back.main, 'https://ads.example/x.js')).toMatchObject({ match: true, redirect: undefined })
    expect(ask(back.popups, 'https://win.example/', 'https://site.example/', 'other').match).toBe(true)
    expect(ask(back.main, 'https://win.example/').match).toBe(false)
    expect(ask(back.tags, 'https://site.example/?ref=1&a=2', undefined, 'mainFrame').rewrite?.url).toBe('https://site.example/?a=2')
  })

  it('aren’t read from a file that’s cut short, damaged or someone else’s', () => {
    const packed = packRules(rules)
    expect(() => unpackRules(packed.slice(0, packed.length - 20))).toThrow()
    const damaged = packed.slice()
    damaged[Math.floor(packed.length / 2)]! ^= 255
    expect(() => unpackRules(damaged)).toThrow()
    expect(() => unpackRules(new Uint8Array(0))).toThrow()
    expect(() => unpackRules(new TextEncoder().encode('<!doctype html><title>Not found</title>'))).toThrow()
  })

  it('can be taken from the file an older version kept, until there are new ones', () => {
    const old = rulesFromOldFile(rules.main.serialize())
    expect(ask(old.main, 'https://ads.example/x.js').match).toBe(true)
    expect(ask(old.popups, 'https://win.example/', undefined, 'other').match).toBe(false)
  })

  it('give a page only what’s for its own address', () => {
    expect(rulesForPage(rules.main, 'https://s.example/')).toMatchObject({ css: expect.stringContaining('.paid'), scripts: [expect.stringContaining('seen')] })
    expect(rulesForPage(rules.main, 'https://other.example/')).toEqual({ css: '', scripts: [], extended: [] })
    expect(stylesForParts(rules.main, 'https://other.example/', { classes: ['banner', 'words'], ids: [], links: [] })).toContain('.banner')
    expect(stylesForParts(rules.main, 'https://other.example/', { classes: ['words'], ids: [], links: [] })).toBe('')
  })

  it('leave nothing of a scriptlet behind on the page', () => {
    const page = {} as Record<string, unknown>
    const [script] = rulesForPage(rules.main, 'https://s.example/').scripts
    new Function('globalThis', script!)(page)
    expect(page).toEqual({ seen: '1' })
    expect(globalThis).not.toHaveProperty('scriptletGlobals')
  })

  it('take a rule’s words as words, never as code', () => {
    const words = ['a`+(globalThis.bad=1)+`', '100%', '$&', "a'b\\d", '${globalThis.bad=1}', 'a%20b']
    const { main } = build(...words.map((word, index) => `s${index}.example##+js(set, said, ${word})`))
    const said = words.map((_, index) => {
      const page = {} as Record<string, unknown>
      for (const script of rulesForPage(main, `https://s${index}.example/`).scripts) new Function('globalThis', script)(page)
      expect(page, words[index]).not.toHaveProperty('bad')
      return page['said']
    })
    expect(said).toEqual([...words.slice(0, 5), 'a b'])
  })

  it('stay away from Google’s sign-in pages, which check for changes', () => {
    const google = build('google.com##+js(set, seen, 1)', 'google.com##.paid').main
    expect(rulesForPage(google, 'https://www.google.com/').scripts).toHaveLength(1)
    expect(rulesForPage(google, 'https://accounts.google.com/').scripts).toEqual([])
  })
})

describe('the person’s own rules', () => {
  const why = (rule: string) => ruleProblems(rule, new Set(['trusted-set-cookie']))[0]?.why ?? null

  it('are fine when they do something', () => {
    const good = ['||ads.example^', '@@||shop.example^$document', '/banner/', '||x.example^$popup', 'x.example##.box', 'x.example##.box:has-text(Ad)', 'x.example#@#.box', 'x.example##+js(set-constant, a, b)', '$removeparam=ref', '*$script,domain=x.example', '! a note', '# another', '', '||x.example^$csp=script-src none']
    expect(ruleProblems(good.join('\n'), new Set())).toEqual([])
  })

  it('are told apart from ones that don’t, by line', () => {
    const problems = ruleProblems('! mine\n||ads.example^\n||ads.example^$nonsense\n\nx.example##.a:nonsense(b)', new Set())
    expect(problems.map(({ line }) => line)).toEqual([3, 5])
    expect(problems[0]!.why).toContain('nonsense')
  })

  it('can’t stop the whole web, or put anything into pages', () => {
    for (const rule of ['*', '||', 'a', '*$script']) expect(why(rule), rule).toMatch(/nearly everything/)
    expect(why('x.example##+js(trusted-set-cookie, a, b)')).toMatch(/only uBlock/)
    expect(why('x.example#%#window.a = 1')).toMatch(/AdGuard/)
    expect(why('x.example##^script')).toMatch(/HTML/)
  })
})

describe('whose page a frame is', () => {
  const frame = (url: string, parent: unknown = null) => ({ url, parent }) as never

  it('is the one around it, when it has no address of its own', () => {
    const top = frame('https://site.example/')
    expect(siteOf(frame('about:srcdoc', top))).toBe('https://site.example/')
    expect(siteOf(frame('https://frame.example/', top))).toBe('https://frame.example/')
  })

  it('is nobody’s for scTerra’s pages, files and extensions, or once it’s gone', () => {
    for (const url of ['sc://newtab/', 'file:///home/a.html', 'chrome-extension://abc/a.html']) expect(siteOf(frame('about:blank', frame(url)))).toBeNull()
    expect(siteOf(frame('about:blank'))).toBeNull()
    expect(siteOf(null)).toBeNull()
    expect(siteOf({ get url(): string { throw new Error('Render frame was disposed') } } as never)).toBeNull()
  })
})
