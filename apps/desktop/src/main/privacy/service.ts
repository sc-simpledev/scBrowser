import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FiltersEngine, Request } from '@ghostery/adblocker'
import { app, type OnBeforeRequestListenerDetails, type Session, type WebContents } from 'electron'
import { cleanUrl, httpsUpgrade, siteBlocks, withScriptsBlocked, type Settings } from '@scbrowser/shared'
import { isBasicPdf, isPdfResponse } from '../internal/pdf'
import type { SettingsStore } from '../settings'
import type { KeyValueRepo } from '../storage/kv'

const OFF_HOSTS = 'privacy:off-hosts'
const MAX_REMEMBERED_UPGRADES = 200
/** A site that puts tracking tags back after they were taken off gets its way for this long. */
const CLEAN_AGAIN_MS = 30_000
const ISOLATED_WORLD = 1002

/** The classes and ids on a page, which pick out the rules it needs. */
const READ_DOM = `(() => {
  const classes = new Set()
  const ids = new Set()
  for (const element of document.querySelectorAll('[class],[id]')) {
    for (const name of element.classList) classes.add(name)
    if (element.id) ids.add(element.id)
  }
  return { classes: [...classes], ids: [...ids] }
})()`

type Level = Settings['trackingProtection']

/** A first download can take a while, and pages shouldn't stall for all of it. */
const ENGINE_WAIT_MS = 5000

/** Sites change how they show adverts all the time, and the lists follow. This is how often the usual blockers fetch theirs. */
const LISTS_LAST_MS = 4 * 86_400_000
/** How often it's looked at whether the lists are old, or never came. */
const LISTS_CHECK_MS = 60 * 60_000

const listsPath = (level: Level) => join(app.getPath('userData'), `filters-${level}.bin`)

/** `fresh` fetches the lists again whatever is kept, which only makes way once they've come. */
async function loadEngine(level: Level, get: typeof fetch, fresh = false): Promise<FiltersEngine | null> {
  // Tests supply their own rules so they don't depend on downloading filter lists.
  if (process.env.SCB_FILTERS) return FiltersEngine.parse(process.env.SCB_FILTERS)
  if (level === 'off') return null
  const path = listsPath(level)
  const caching = {
    path,
    read: async () => {
      if (fresh) throw new Error('Fetched again')
      return new Uint8Array(await readFile(path))
    },
    write: (_path: string, data: Uint8Array) => writeFile(path, data)
  }
  return level === 'strict'
    ? FiltersEngine.fromPrebuiltFull(get, caching)
    : FiltersEngine.fromPrebuiltAdsAndTracking(get, caching)
}

interface PrivacyOptions {
  onBlocked: (webContentsId: number, url?: string) => void
  /** Checks a page about to load in a tab. Returns why it's blocked, or null to carry on. */
  screen: (url: string, contents: WebContents) => string | null | Promise<string | null>
  /** The load was stopped, so the tab needs to show why. */
  onScreenedOut: (url: string, reason: string, contents: WebContents) => void
  isTab: (contents: WebContents) => boolean
  /** A PDF is about to open in a tab, which should show it in scTerra's viewer instead. */
  onPdf: (url: string, contents: WebContents) => void
  onChanged: () => void
  /** Fetches the lists of trackers. */
  fetch: typeof fetch
}

/** Blocks ads and trackers at the network level, and moves pages onto HTTPS. */
export class PrivacyService {
  private engine: FiltersEngine | null = null
  private engineLevel: Level = 'off'
  /** Set while filters are loading. Requests wait on it, for a limited time. */
  private engineWait: Promise<void> | null = null
  /** Sites where the person chose plain HTTP after the upgrade failed. Forgotten on restart. */
  private readonly httpAllowed = new Set<string>()
  private readonly upgraded = new Map<string, string>()
  /** Addresses whose tracking tags were just taken off, so a site that puts them back can't loop. */
  private readonly cleaned = new Map<string, number>()
  /** Checked on every request, so it's kept in memory rather than read from the database. */
  private readonly off: Set<string>
  /** The page each tab's response just came in for, and the address the tab showed then. */
  private readonly arriving = new WeakMap<WebContents, { url: string; before: string }>()

  constructor(
    private readonly settings: SettingsStore,
    private readonly kv: KeyValueRepo,
    private readonly options: PrivacyOptions
  ) {
    this.off = new Set((kv.get(OFF_HOSTS) as string[] | undefined) ?? [])
    void this.syncEngine().then(() => this.renewLists())
    settings.subscribe(() => void this.syncEngine())
    setInterval(() => void this.renewLists(), LISTS_CHECK_MS).unref?.()
  }

  /** Fetches the lists again once they're a few days old, or if they never came. The library keeps what it first fetched for ever. */
  async renewLists(now = Date.now()): Promise<void> {
    const level = this.engineLevel
    if (level === 'off' || process.env.SCB_FILTERS) return
    if (!this.engine) return this.syncEngine()
    const kept = await stat(listsPath(level)).catch(() => null)
    if (kept && now - kept.mtimeMs < LISTS_LAST_MS) return
    const engine = await loadEngine(level, this.options.fetch, true).catch(() => null)
    if (engine && this.engineLevel === level) this.engine = engine
  }

  attach(session: Session): void {
    session.webRequest.onBeforeRequest((details, respond) => {
      const { webContents: contents } = details
      if (details.resourceType !== 'mainFrame' || !contents) {
        if (!this.engineWait) return respond(this.decide(details))
        return void this.engineWait.then(() => respond(this.decide(details)))
      }
      const finish = (reason: string | null) => {
        if (!reason) return respond(this.decide(details))
        respond({ cancel: true })
        this.options.onScreenedOut(details.url, reason, contents)
      }
      if (/^file:.*\.pdf$/i.test(details.url) && this.options.isTab(contents) && !isBasicPdf(details.url)) {
        respond({ cancel: true })
        return this.options.onPdf(details.url, contents)
      }
      const verdict = this.options.screen(details.url, contents)
      if (verdict instanceof Promise) void verdict.then(finish)
      else finish(verdict)
    })
    session.webRequest.onHeadersReceived((details, respond) => {
      const { webContents: contents, resourceType, url, responseHeaders } = details
      if (resourceType === 'mainFrame' && contents && !contents.isDestroyed()) this.arriving.set(contents, { url, before: contents.getURL() })
      // Only what the viewer can fetch again by its address: one a form was sent for is left to Chromium's own viewer.
      if (resourceType === 'mainFrame' && contents && details.method === 'GET' && this.options.isTab(contents) && isPdfResponse(url, responseHeaders)) {
        respond({ cancel: true })
        this.options.onPdf(url, contents)
      } else if ((resourceType === 'mainFrame' || resourceType === 'subFrame') && siteBlocks(this.settings.get().siteContent, url, 'scripts')) {
        // A policy on top of the site's own: no script of any kind runs in the page or its workers.
        respond({ responseHeaders: withScriptsBlocked(responseHeaders) })
      } else respond({})
    })
  }

  /** Hides ad placeholders on a page whose requests were blocked. No page scripts are added. */
  async applyCosmetics(contents: WebContents): Promise<void> {
    const url = contents.getURL()
    if (!this.engine || !/^https?:/i.test(url) || this.off.has(new URL(url).host)) return
    const { hostname, domain } = Request.fromRawDetails({ url, sourceUrl: url, type: 'mainFrame' })
    const dom = await contents
      .executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code: READ_DOM }])
      .catch(() => null) as { classes: string[]; ids: string[] } | null
    if (!dom || contents.isDestroyed()) return
    const { styles } = this.engine.getCosmeticsFilters({
      url,
      hostname,
      domain,
      ...dom,
      getBaseRules: true,
      getInjectionRules: false,
      getExtendedRules: false,
      getRulesFromDOM: true
    })
    if (styles) await contents.insertCSS(styles, { cssOrigin: 'user' }).catch(() => undefined)
  }

  /** Tracking protection was turned off for this exact host. */
  isOff(host: string): boolean {
    return this.off.has(host)
  }

  offHosts(): string[] {
    return [...this.off].sort()
  }

  toggleSite(host: string): void {
    if (!this.off.delete(host)) this.off.add(host)
    this.kv.set(OFF_HOSTS, this.offHosts())
    this.options.onChanged()
  }

  /** The original http:// address if this failed https:// address was our upgrade. */
  upgradedFrom(url: string): string | null {
    return this.upgraded.get(url) ?? null
  }

  /** Plain HTTP is offered if this fails, as for an upgrade: the person never said which it was. */
  guessedHttps(url: string): void {
    if (!URL.canParse(url)) return
    const { href } = new URL(url)
    this.rememberUpgrade(href, href.replace(/^https:/, 'http:'))
  }

  allowHttp(url: string): void {
    if (URL.canParse(url)) this.httpAllowed.add(new URL(url).host)
  }

  private async syncEngine(): Promise<void> {
    const level = this.settings.get().trackingProtection
    if (level === this.engineLevel && (this.engine || level === 'off')) return
    this.engineLevel = level
    // If filter lists can't be fetched, browsing carries on without blocking until next time.
    const load = loadEngine(level, this.options.fetch)
      .catch(() => null)
      .then((engine) => {
        if (this.engineLevel === level) this.engine = engine
      })
    // Restored tabs start loading straight away, and their trackers shouldn't slip out meanwhile.
    const waiting: Promise<void> = Promise.race([load, new Promise<void>((resolve) => setTimeout(resolve, ENGINE_WAIT_MS).unref?.())]).then(() => {
      if (this.engineWait === waiting) this.engineWait = null
    })
    this.engineWait = waiting
    await load
  }

  private decide(details: OnBeforeRequestListenerDetails) {
    if (details.resourceType === 'mainFrame') {
      const clean = this.cleanTarget(details)
      if (clean) return { redirectURL: clean }
      const target = this.settings.get().httpsOnly && !this.httpAllowed.has(new URL(details.url).host) ? httpsUpgrade(details.url) : null
      if (target) {
        this.rememberUpgrade(target, details.url)
        return { redirectURL: target }
      }
      return {}
    }
    if (details.resourceType === 'image' && this.imagesBlocked(details)) return { cancel: true }
    return this.isBlocked(details) ? { cancel: true } : {}
  }

  /**
   * The page a new document's first requests belong to. Its parser asks for what the head needs
   * before news of it committing reaches this process, and until then the frame and the tab still
   * give the page before: often sc://newtab, where nothing is blocked, so those trackers went out.
   */
  private committing({ webContents, frame }: OnBeforeRequestListenerDetails): string | null {
    if (!webContents || webContents.isDestroyed() || (frame && frame.parent)) return null
    const arriving = this.arriving.get(webContents)
    // A response that became a download, or was given up, never commits: the page before stays.
    if (!arriving || !webContents.isLoadingMainFrame() || webContents.getURL() !== arriving.before) return null
    return arriving.url
  }

  /** Pictures on a page whose site the person stopped showing them, from the padlock. */
  private imagesBlocked(details: OnBeforeRequestListenerDetails): boolean {
    const rules = this.settings.get().siteContent
    if (Object.keys(rules).length === 0) return false
    const page = this.committing(details) || details.webContents?.getURL() || details.frame?.url || ''
    return siteBlocks(rules, page, 'images')
  }

  private isBlocked(details: OnBeforeRequestListenerDetails): boolean {
    const { url, resourceType, webContentsId, webContents, frame } = details
    // The frame making the request, as a tab's own address can still be the page before.
    const source = this.committing(details) || frame?.url || webContents?.getURL() || ''
    if (!this.engine || !/^https?:/i.test(source) || !/^https?:|^wss?:/i.test(url)) return false
    if (this.off.has(new URL(source).host)) return false
    const { match } = this.engine.match(
      Request.fromRawDetails({ url, sourceUrl: source, type: resourceType as Parameters<typeof Request.fromRawDetails>[0]['type'] })
    )
    if (match && webContentsId !== undefined) this.options.onBlocked(webContentsId, url)
    return match
  }

  /** The address without tracking tags, for a page load where that's wanted and hasn't just been tried. */
  private cleanTarget({ url, method }: OnBeforeRequestListenerDetails): string | null {
    if (!this.settings.get().cleanLinks || method !== 'GET' || !/^https?:/i.test(url)) return null
    const clean = cleanUrl(url)
    if (clean === url || this.off.has(new URL(url).host)) return null
    const now = Date.now()
    if (now - (this.cleaned.get(url) ?? 0) < CLEAN_AGAIN_MS) return null
    if (this.cleaned.size >= MAX_REMEMBERED_UPGRADES) this.cleaned.clear()
    this.cleaned.set(url, now)
    return clean
  }

  private rememberUpgrade(target: string, original: string): void {
    if (this.upgraded.size >= MAX_REMEMBERED_UPGRADES) this.upgraded.clear()
    this.upgraded.set(target, original)
  }
}
