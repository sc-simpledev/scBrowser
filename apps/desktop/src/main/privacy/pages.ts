import { Request, type CosmeticFilter, type FiltersEngine } from '@ghostery/adblocker'
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebFrameMain } from 'electron'
import { pageParts, type PageRules } from '@scbrowser/shared'
import { isGoogleSignIn } from '../googleSignIn'

/*
 * What pages are given by the lists: styles that hide adverts, scriptlets, and rules CSS can't say.
 * The page's preload (preload/blocking.ts) asks as each frame starts, before the page's own scripts,
 * and then says which classes, ids and links it has. All it gets is what the lists hold for the
 * frame's own address, which is taken from the frame and never from what the page says.
 */

const HTTP = /^https?:/i
/**
 * What one tab may ask for at once, and how quickly that room comes back. A small question is one, about
 * a twentieth of a millisecond, so a page with a hundred frames of adverts has plenty, and one that
 * never stops asking takes a fiftieth of this process at most.
 */
const BURST = 2000
const PER_SECOND = 400
/** This many names in a question cost as much as the question. */
const NAMES_FOR_ONE = 100
const START = 5

/** Where the library's scriptlets take what a rule gives them, as it writes it. */
const GIVEN = `[${Array.from({ length: 10 }, (_, index) => `\`{{${index + 1}}}\``).join(',')}].filter((a,i) => a !== '{{'+(i+1)+'}}').map((a) => decodeURIComponent(a))`

const decoded = (word: string) => {
  try {
    return decodeURIComponent(word)
  } catch {
    return word
  }
}

/**
 * The code for a rule's scriptlet, in a scope of its own: what it leaves behind mustn't reach the page
 * or the next one. The library would write the rule's words straight into the code, where a backtick
 * ends the text and the rest runs as code, so any list could do what only trusted ones may. Here they're data.
 */
export function scriptFor(rule: CosmeticFilter, getScriptlet: (name: string) => string | undefined): string | null {
  const parsed = rule.parseScript()
  const code = parsed && getScriptlet(parsed.name)
  if (!code || (code.includes('{{1}}') && !code.includes(GIVEN))) return null
  return `(function () { try {\n${code.replace(GIVEN, () => JSON.stringify(parsed.args.map(decoded)))}\n} catch {} })(); void 0`
}

/** Everything at once, for a frame that's just starting. `ancestors` are the pages it's inside. */
export function rulesForPage(engine: FiltersEngine, url: string, ancestors: string[] = []): PageRules {
  const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
  const { matches, allowGenericHides } = engine.matchCosmeticFilters({
    url,
    hostname,
    domain,
    classes: undefined,
    hrefs: undefined,
    ids: undefined,
    getInjectionRules: true,
    getExtendedRules: true,
    callerContext: undefined,
    ancestors: ancestors.map((address) => {
      const above = Request.fromRawDetails({ url: address, type: 'mainFrame' })
      return { hostname: above.hostname, domain: above.domain }
    }),
    getRulesFromDOM: false
  })
  const rules = matches.flatMap(({ filter, exception }) => (filter && !exception ? [filter] : []))
  const { styles, extended } = engine.injectCosmeticFilters(rules, { url, injectScriptlets: false, injectExtended: true, allowGenericHides, getBaseRules: true })
  // Google checks its sign-in pages closely, and has no adverts there.
  const scriptlets = isGoogleSignIn(url) ? [] : rules.filter((rule) => rule.isScriptInject())
  return {
    css: styles,
    scripts: [...new Set(scriptlets.flatMap((rule) => scriptFor(rule, (name) => engine.resources.getScriptlet(name)) ?? []))],
    extended: extended.map(({ ast, attribute, directive }) => ({ ast, ...(attribute ? { attribute } : {}), ...(directive ? { directive } : {}) }))
  }
}

/** Styles for what a page turned out to have in it. */
export function stylesForParts(engine: FiltersEngine, url: string, { classes, ids, links }: { classes: string[]; ids: string[]; links: string[] }): string {
  const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
  return engine.getCosmeticsFilters({ url, hostname, domain, classes, ids, hrefs: links, getBaseRules: false, getInjectionRules: false, getExtendedRules: false, getRulesFromHostname: false }).styles
}

/**
 * The website a frame shows. One with no address of its own (about:blank, srcdoc, blob:) belongs to
 * the page around it, which wrote it.
 */
export function siteOf(frame: WebFrameMain | null | undefined, urlOf: (frame: WebFrameMain) => string = ({ url }) => url): string | null {
  try {
    for (let at = frame; at; at = at.parent) {
      const url = urlOf(at)
      if (HTTP.test(url)) return url
      // Its own page, but not one of a website's: scTerra's, a file or an extension.
      if (url && !/^(about|blob|data):/i.test(url)) return null
    }
  } catch {
    // The frame went away meanwhile.
  }
  return null
}

interface PagesOptions {
  /** The rules for a page whose tab shows `top`, or null where nothing is blocked. */
  rulesFor: (top: string) => FiltersEngine | null
  /** Settled once the lists have loaded, or have taken too long. Null when there's nothing to wait for. */
  loading: () => Promise<void> | null
}

/** Answers pages' preloads. Once per process, as every session's pages ask over the same channels. */
export function answerPages({ rulesFor, loading }: PagesOptions): void {
  const budgets = new WeakMap<object, { left: number; at: number }>()
  const mayAsk = (sender: object, cost: number, now = Date.now()) => {
    const budget = budgets.get(sender) ?? { left: BURST, at: now }
    budget.left = Math.min(BURST, budget.left + ((now - budget.at) / 1000) * PER_SECOND)
    budget.at = now
    budgets.set(sender, budget)
    if (budget.left < cost) return false
    budget.left -= cost
    return true
  }

  const place = (frame: WebFrameMain | null) => {
    const url = siteOf(frame)
    const top = frame?.parent ? siteOf(frame.top) : url
    return url && top ? { url, top } : null
  }

  const start = (frame: WebFrameMain | null): PageRules | null => {
    const at = place(frame)
    const engine = at && rulesFor(at.top)
    if (!at || !engine) return null
    const ancestors: string[] = []
    for (let above = frame!.parent; above; above = above.parent) if (HTTP.test(above.url)) ancestors.push(above.url)
    return rulesForPage(engine, at.url, ancestors)
  }

  // The frame waits for this one, so it's always answered.
  ipcMain.on('blocking:start', (event) => {
    let answer: PageRules | 'later' | null = null
    try {
      answer = loading() ? 'later' : start(event.senderFrame)
    } catch {
      // Without rules the page opens as it is.
    }
    event.returnValue = answer
  })

  ipcMain.handle('blocking:start-late', async (event: IpcMainInvokeEvent): Promise<PageRules | null> => {
    if (!mayAsk(event.sender, START)) return null
    await loading()
    try {
      return start(event.senderFrame)
    } catch {
      return null
    }
  })

  const seen = (event: IpcMainInvokeEvent | IpcMainEvent, message: unknown): string => {
    try {
      const parts = pageParts(message)
      if (!parts || !mayAsk(event.sender, 1 + (parts.classes.length + parts.ids.length + parts.links.length) / NAMES_FOR_ONE)) return ''
      const at = place(event.senderFrame)
      const engine = at && rulesFor(at.top)
      return at && engine ? stylesForParts(engine, at.url, parts) : ''
    } catch {
      return ''
    }
  }
  ipcMain.handle('blocking:seen', seen)
  // The same, for a page that waits for it before it draws what it opens with.
  ipcMain.on('blocking:seen-now', (event, message: unknown) => {
    event.returnValue = seen(event, message)
  })
}
