import { handlePseudoDirective, querySelectorAll, type AST } from '@ghostery/adblocker-extended-selectors'
import { ipcRenderer, webFrame } from 'electron'
// Not from the package's front door, which brings 20 kB of names and lists into every frame of every page.
import { PAGE_PARTS_MAX, type ExtendedRule, type PageParts, type PageRules } from '@scbrowser/shared/src/blocking'

/*
 * The part of ad blocking that happens on the page: hides adverts before they're drawn, and the ones
 * added later as they come. It runs in each frame of every website, in the preload's own world, so a
 * page can't see it or stop it. What to hide comes from the main process, which goes by the frame's
 * own address; all this says is which classes, ids and links the page has.
 *
 * This build has no DOM types, so the few browser objects used here are declared loosely.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const location: { protocol: string; host: string }
declare const process: { isMainFrame: boolean }
const page = globalThis as any
const doc = page.document

/** Soon enough that an advert that has just been added isn't drawn first, while a page loads and after. */
const LOADING_WAIT_MS = 16
const LATER_WAIT_MS = 60
const LOADING_FOR_MS = 4000
/** How long a page may be held, in all, for what's hidden in the parts it opens with. */
const HOLD_MS = 25
/** Looking through the page may take this share of its time, so a page that never stops changing stays quick. */
const SHARE = 0.05
/** Some pages make up class names for ever. Past this many there's nothing left to learn. */
const MOST_NAMES = 20_000
/** Of links, only as many as a long page of search results has. */
const MOST_LINKS = 4000

const hide = (css: string) => {
  // As the browser's own style, which a page can neither read nor override.
  if (css) webFrame.insertCSS(css, { cssOrigin: 'user' })
}

function start(rules: PageRules): void {
  hide(rules.css)
  // In the page's own world, before its first script. A page's policy doesn't hold these back, and
  // without a gesture: a page must not think it was clicked.
  for (const script of rules.scripts) webFrame.executeJavaScript(script, false).catch(() => undefined)
  watch(rules.extended)
}

/** Tells main of each class, id and link once, and has the rules CSS can't say carried out as the page changes. */
function watch(extended: ExtendedRule[]): void {
  const started = Date.now()
  const known = { classes: new Set<string>(), ids: new Set<string>(), links: new Set<string>(), lists: new Set<string>() }
  let waiting: PageParts = { classes: [], ids: [], links: [] }
  let added = new Set<any>()
  let timer: unknown = null
  let asking = false

  const learn = (kind: 'classes' | 'ids' | 'links', name: string, longest: number, most: number) => {
    if (!name || name.length > longest || known[kind].size >= most || known[kind].has(name)) return
    known[kind].add(name)
    waiting[kind].push(name)
  }
  const look = (element: any) => {
    const classes = element.getAttribute('class')
    // Most elements share their whole list of classes with others, so it's only taken apart once.
    if (classes && !known.lists.has(classes)) {
      if (known.lists.size < MOST_NAMES) known.lists.add(classes)
      for (const name of element.classList) learn('classes', name, PAGE_PARTS_MAX.name, MOST_NAMES)
    }
    learn('ids', element.getAttribute('id'), PAGE_PARTS_MAX.name, MOST_NAMES)
    if (element.localName === 'a' && element.host && element.host !== location.host) learn('links', element.href, PAGE_PARTS_MAX.link, MOST_LINKS)
  }

  const next = (): PageParts | null => {
    const message: PageParts = { classes: waiting.classes.splice(0, PAGE_PARTS_MAX.each), ids: waiting.ids.splice(0, PAGE_PARTS_MAX.each), links: waiting.links.splice(0, PAGE_PARTS_MAX.each) }
    return message.classes.length + message.ids.length + message.links.length ? message : null
  }
  const tell = async () => {
    const message = asking ? null : next()
    if (!message) return
    // One at a time: what's found meanwhile goes in the next, so a busy page sends fewer, not more.
    asking = true
    try {
      hide((await ipcRenderer.invoke('blocking:seen', message)) as string)
    } catch {
      // The browser is closing.
    }
    asking = false
    void tell()
  }

  const marked = new Map<ExtendedRule, Set<any>>()
  const carryOut = () => {
    for (const rule of extended) {
      try {
        const found = new Set<any>(querySelectorAll(doc.documentElement, rule.ast as AST))
        if (rule.directive) for (const element of found) handlePseudoDirective(element, rule.directive as AST)
        else if (rule.attribute) {
          for (const element of marked.get(rule) ?? []) if (!found.has(element)) element.removeAttribute(rule.attribute)
          for (const element of found) if (!element.hasAttribute(rule.attribute)) element.setAttribute(rule.attribute, '')
          marked.set(rule, found)
        }
      } catch {
        // A selector this page's elements can't be asked about.
      }
    }
  }

  /** Looks through what's been added since last time. */
  const lookThrough = () => {
    const batch = added
    added = new Set()
    for (const element of batch) {
      // Its parent is new too, and is looked through with everything in it.
      if (batch.has(element.parentNode)) continue
      look(element)
      for (const inside of element.querySelectorAll('[class],[id],a[href]')) look(inside)
    }
  }

  /** The parts a page opens with are asked about at once, before they're drawn: later ones appear a moment before they go. */
  let held = 0
  const holdFor = () => {
    const from = page.performance.now()
    lookThrough()
    const message = next()
    if (message) hide(ipcRenderer.sendSync('blocking:seen-now', message) as string)
    held += page.performance.now() - from
  }

  const go = () => {
    timer = null
    const from = page.performance.now()
    lookThrough()
    void tell()
    if (extended.length && doc.documentElement) carryOut()
    spent = page.performance.now() - from
  }
  let spent = 0
  const soon = () => {
    if (timer) return
    const wait = Date.now() - started < LOADING_FOR_MS ? LOADING_WAIT_MS : LATER_WAIT_MS
    timer = page.setTimeout(go, Math.max(wait, spent / SHARE))
  }

  const observer = new page.MutationObserver((changes: any[]) => {
    for (const { type, target, addedNodes } of changes) {
      if (type === 'attributes') look(target)
      else for (const node of addedNodes) if (node.nodeType === 1) added.add(node)
    }
    if (doc.readyState === 'loading' && held < HOLD_MS && added.size) holdFor()
    soon()
  })
  // The document itself, as this early it has nothing in it to watch.
  observer.observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id', 'href'] })
  if (doc.documentElement) {
    added.add(doc.documentElement)
    soon()
  }
}

// A tab's own page has to be a website's. A frame may be one the website wrote (about:blank, srcdoc),
// and main looks at the page around it before giving it anything.
if (/^https?:$/.test(location.protocol) || (!process.isMainFrame && /^(about|blob|data):$/.test(location.protocol))) {
  let rules: PageRules | 'later' | null = null
  try {
    rules = ipcRenderer.sendSync('blocking:start') as PageRules | 'later' | null
  } catch {
    // The page opens as it is.
  }
  if (rules === 'later') void ipcRenderer.invoke('blocking:start-late').then((late: PageRules | null) => late && start(late)).catch(() => undefined)
  else if (rules) start(rules)
}
