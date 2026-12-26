import { join } from 'node:path'
import { Request, type FiltersEngine } from '@ghostery/adblocker'
import { app, utilityProcess, type OnBeforeRequestListenerDetails, type OnHeadersReceivedListenerDetails, type Session, type WebContents, type WebFrameMain } from 'electron'
import { blockingLanguagesFor, cleanUrl, httpsUpgrade, siteBlocks, withoutTags, withPolicy, withScriptsBlocked, type BlockingLanguage, type BlockingState, type RuleProblem, type Settings } from '@scbrowser/shared'
import { isBasicPdf, isPdfResponse } from '../internal/pdf'
import type { SettingsStore } from '../settings'
import type { KeyValueRepo } from '../storage/kv'
import listWorkerPath from './listWorker?modulePath'
import { RuleLists, type BuildJob } from './lists'
import { answerPages, siteOf } from './pages'
import { buildRules, ruleProblems, trustedScriptlets, type Rules } from './rules'
import { StandIns } from './standIns'

const OFF_HOSTS = 'privacy:off-hosts'
const MAX_REMEMBERED_UPGRADES = 200
/** A site that puts tracking tags back after they were taken off gets its way for this long. */
const CLEAN_AGAIN_MS = 30_000

/** A first download can take a while, and pages shouldn't stall for all of it. */
const ENGINE_WAIT_MS = 5000
/** How often it's looked at whether the lists are old. */
const LISTS_CHECK_MS = 60 * 60_000
/** When lists couldn't be fetched (no Wi-Fi yet, say), they're asked for again after these waits, then each hour. */
const TRY_AGAIN_MS = [15_000, 60_000, 5 * 60_000]
/** The build is a second or two of work, more on an old computer. */
const BUILD_MS = 120_000
/** A frame's next page is known from its answer until it commits, which is soon after, or never. */
const ARRIVES_WITHIN_MS = 3000

type RequestKind = Parameters<typeof Request.fromRawDetails>[0]['type']

/** The frame around one. Asking one that has just gone away throws, and its request would never be answered. */
const parentOf = (frame: WebFrameMain): WebFrameMain | null => {
  try {
    return frame.parent
  } catch {
    return null
  }
}

/** Has the lists built in a process of their own. */
function buildApart(job: BuildJob): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(listWorkerPath, [], { serviceName: 'scTerra blocking lists' })
    const finish = (error: string | null) => {
      clearTimeout(timer)
      if (error) reject(new Error(error))
      else resolve()
      child.kill()
    }
    const timer = setTimeout(() => finish('Took too long'), BUILD_MS)
    child.once('spawn', () => child.postMessage(job))
    child.once('message', (message: { ok: boolean; error?: string }) => finish(message.ok ? null : (message.error ?? 'Failed')))
    child.once('exit', () => finish('The process ended'))
  })
}

interface PrivacyOptions {
  /** Something was stopped. A worker's requests belong to no tab. */
  onBlocked: (webContentsId: number | undefined, url: string) => void
  /** Checks a page about to load in a tab. Returns why it's blocked, or null to carry on. */
  screen: (url: string, contents: WebContents) => string | null | Promise<string | null>
  /** The load was stopped, so the tab needs to show why. */
  onScreenedOut: (url: string, reason: string, contents: WebContents) => void
  isTab: (contents: WebContents) => boolean
  /** The page that opened this tab, while the person hasn't touched the tab yet. */
  openedBy: (contents: WebContents) => string | null
  /** A tab a page opened turned out to be an advert. */
  onAdvertTab: (url: string, contents: WebContents) => void
  /** A PDF is about to open in a tab, which should show it in scTerra's viewer instead. */
  onPdf: (url: string, contents: WebContents, referrer: string) => void
  onChanged: () => void
  /** Fetches the lists of trackers. */
  fetch: typeof fetch
  /** The folder a private window's lists are taken from. */
  listsFrom?: string
  /** Stands in for the process that builds the lists, in tests. */
  build?: (job: BuildJob) => Promise<void>
}

/** Blocks ads and trackers, in requests, windows and on pages, and moves pages onto HTTPS. */
export class PrivacyService {
  private rules: Rules | null = null
  private readonly lists: RuleLists
  /** The settings the rules were last asked for with, so a change to any other setting costs nothing. */
  private asked: string | null = null
  /** Set while there are no rules yet. Requests wait on it, for a limited time. */
  private waiting: Promise<void> | null = null
  /** Set while the rules kept from last time are read, which takes a few hundredths of a second. Pages wait on that. */
  private reading: Promise<void> | null = null
  /** Rules couldn't be fetched when last tried. */
  private failed = false
  private retry: ReturnType<typeof setTimeout> | undefined
  private readonly standIns = new StandIns()
  /** Whether a page is one the lists leave alone, by its address. Few pages are asked about, many times each. */
  private readonly trusted = new Map<string, boolean>()
  /** Sites where the person chose plain HTTP after the upgrade failed. Forgotten on restart. */
  private readonly httpAllowed = new Set<string>()
  private readonly upgraded = new Map<string, string>()
  /** Addresses whose tracking tags were just taken off, so a site that puts them back can't loop. */
  private readonly cleaned = new Map<string, number>()
  /** Checked on every request, so it's kept in memory rather than read from the database. */
  private readonly off: Set<string>
  /** Where the lists are kept. */
  readonly listsFolder = join(app.getPath('userData'), 'blocking')
  /** The page each tab's response just came in for, and the address the tab showed then. */
  private readonly arriving = new WeakMap<WebContents, { url: string; before: string }>()
  /** The same for the frames in a tab, by Chromium's number for the frame. */
  private readonly arrivingFrames = new WeakMap<WebContents, Map<number, { url: string; before: string; at: number }>>()

  constructor(
    private readonly settings: SettingsStore,
    private readonly kv: KeyValueRepo,
    private readonly options: PrivacyOptions
  ) {
    this.off = new Set((kv.get(OFF_HOSTS) as string[] | undefined) ?? [])
    this.lists = new RuleLists({ folder: this.listsFolder, fetch: options.fetch, build: options.build ?? buildApart, from: options.listsFrom, oldFiles: app.getPath('userData') })
    void this.follow()
    settings.subscribe(() => void this.follow())
    setInterval(() => void this.renewLists(), LISTS_CHECK_MS).unref?.()
    answerPages({
      rulesFor: (top) => (this.rules && !this.leftAlone(top) ? this.rules.main : null),
      loading: () => (this.rules ? null : this.waiting)
    })
  }

  private languages(): BlockingLanguage[] {
    return this.settings.get().blockingLanguages ?? this.suggestedLanguages()
  }

  private suggestedLanguages = (): BlockingLanguage[] => blockingLanguagesFor(app.getPreferredSystemLanguages())

  /** What Settings says beside its choices. */
  blockingState(): BlockingState {
    return { suggested: this.suggestedLanguages(), missing: this.settings.get().trackingProtection !== 'off' && !this.rules && this.failed }
  }

  /** Which of the person's own rules do nothing. */
  checkRules(text: string): RuleProblem[] {
    return ruleProblems(text, trustedScriptlets(this.rules?.main.resources.scriptlets ?? []))
  }

  /** Has rules ready for the settings as they are now. */
  private async follow(): Promise<void> {
    const { trackingProtection: level, blockingRules: own } = this.settings.get()
    const asked = JSON.stringify([level, level === 'off' ? [] : this.languages(), own])
    if (asked === this.asked) return
    this.asked = asked
    clearTimeout(this.retry)
    if (level === 'off') {
      this.waiting = this.reading = null
      return this.use(null)
    }
    // Tests supply their own rules so they don't depend on downloading filter lists.
    if (process.env.SCB_FILTERS) return this.use(buildRules([{ text: process.env.SCB_FILTERS, mayTrust: true }, { text: own, mayTrust: false }], process.env.SCB_FILTER_RESOURCES || null))
    if (this.rules) return this.refresh()
    const reading = this.lists.kept(level).then((kept) => {
      if (kept && this.asked === asked && !this.rules) this.use(kept)
    })
    // If the lists can't be fetched, browsing carries on without blocking until they can.
    const fetching = reading.then(() => this.refresh())
    this.reading = reading
    // Restored tabs start loading straight away, and their trackers shouldn't slip out meanwhile.
    const ready = reading.then(() => (this.rules ? undefined : fetching))
    const waiting: Promise<void> = Promise.race([ready, new Promise<void>((resolve) => setTimeout(resolve, ENGINE_WAIT_MS).unref?.())]).then(() => {
      if (this.waiting === waiting) this.waiting = null
    })
    this.waiting = waiting
    await reading
    if (this.reading === reading) this.reading = null
    await fetching
  }

  private use(rules: Rules | null): void {
    this.rules = rules
    this.trusted.clear()
  }

  /** Fetches what's missing or old, and goes over to the new rules once they're built. */
  private async refresh(tries = 0, now = Date.now()): Promise<void> {
    const { asked } = this
    const { trackingProtection: level, blockingRules: own } = this.settings.get()
    if (level === 'off' || process.env.SCB_FILTERS) return
    const { rules, complete } = await this.lists.update({ level, languages: this.languages(), own }, this.rules?.key, now).catch(() => ({ rules: null, complete: false }))
    // The settings changed meanwhile, which has its own turn.
    if (this.asked !== asked) return
    if (rules) this.use(rules)
    this.failed = !complete
    clearTimeout(this.retry)
    const wait = complete ? undefined : TRY_AGAIN_MS[tries]
    if (wait === undefined) return
    this.retry = setTimeout(() => void this.refresh(tries + 1), wait)
    this.retry.unref?.()
  }

  /** Fetches the lists again once they're a few days old, or if they never came. */
  renewLists(now = Date.now()): Promise<void> {
    return this.refresh(TRY_AGAIN_MS.length, now)
  }

  attach(session: Session): void {
    this.standIns.attach(session)
    session.registerPreloadScript({ id: 'scb-blocking', type: 'frame', filePath: join(__dirname, '../preload/blocking.js') })
    session.webRequest.onBeforeRequest((details, respond) => {
      const { webContents: contents } = details
      if (details.resourceType !== 'mainFrame' || !contents) {
        if (!this.waiting) return respond(this.decide(details))
        return void this.waiting.then(() => respond(this.decide(details)))
      }
      const finish = (reason: string | null) => {
        if (!reason) return respond(this.decide(details))
        respond({ cancel: true })
        this.options.onScreenedOut(details.url, reason, contents)
      }
      const open = () => {
        const opener = this.options.openedBy(contents)
        if (opener && this.isAdvertWindow(details.url, opener)) {
          respond({ cancel: true })
          return this.options.onAdvertTab(details.url, contents)
        }
        if (/^file:[^?#]*\.pdf([?#]|$)/i.test(details.url) && this.options.isTab(contents) && !isBasicPdf(details.url)) {
          respond({ cancel: true })
          return this.options.onPdf(details.url, contents, '')
        }
        const verdict = this.options.screen(details.url, contents)
        if (verdict instanceof Promise) void verdict.then(finish)
        else finish(verdict)
      }
      if (this.reading) void this.reading.then(open)
      else open()
    })
    session.webRequest.onHeadersReceived((details, respond) => {
      const { webContents: contents, resourceType, url, responseHeaders } = details
      if (resourceType === 'mainFrame' && contents && !contents.isDestroyed()) this.arriving.set(contents, { url, before: contents.getURL() })
      if (resourceType === 'subFrame') this.noteArriving(details)
      if (resourceType === 'mainFrame' && contents && this.options.isTab(contents) && isPdfResponse(url, responseHeaders, details.method)) {
        respond({ cancel: true })
        this.options.onPdf(url, contents, details.referrer)
      } else if (resourceType === 'mainFrame' || resourceType === 'subFrame') {
        const policy = this.policyFor(details)
        const headers = policy ? withPolicy(responseHeaders, policy) : responseHeaders
        // A policy on top of the site's own: no script of any kind runs in the page or its workers.
        if (siteBlocks(this.settings.get().siteContent, url, 'scripts')) respond({ responseHeaders: withScriptsBlocked(headers) })
        else respond(policy ? { responseHeaders: headers } : {})
      } else respond({})
    })
  }

  /** Tracking protection was turned off for this exact host. */
  isOff(host: string): boolean {
    return this.off.has(host)
  }

  /** Nothing is blocked on this page or in any frame of it: the person said so, or the lists do. */
  private leftAlone(page: string): boolean {
    if (!URL.canParse(page) || this.off.has(new URL(page).host)) return true
    let trusted = this.trusted.get(page)
    if (trusted === undefined) {
      trusted = this.rules?.trusted.match(Request.fromRawDetails({ url: page, sourceUrl: page, type: 'mainFrame' })).match ?? false
      if (this.trusted.size >= MAX_REMEMBERED_UPGRADES) this.trusted.clear()
      this.trusted.set(page, trusted)
    }
    return trusted
  }

  /** Whether an address that a page opened in a window of its own is an advert's. */
  isAdvertWindow(url: string, opener: string): boolean {
    if (!this.rules || !/^https?:/i.test(url) || !/^https?:/i.test(opener) || this.leftAlone(opener)) return false
    // As something the page asked for, since the library never takes a page itself for another site's.
    return this.rules.popups.match(Request.fromRawDetails({ url, sourceUrl: opener, type: 'other' })).match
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
    return this.judge(details)
  }

  /**
   * The page a new document's first requests belong to. Its parser asks for what the head needs
   * before news of it committing reaches this process, and until then the frame and the tab still
   * give the page before: often sc://newtab, where nothing is blocked, so those trackers went out.
   */
  private committing({ webContents, frame }: OnBeforeRequestListenerDetails): string | null {
    if (!webContents || webContents.isDestroyed() || (frame && parentOf(frame))) return null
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

  /** Notes what a frame is about to show, for what it asks for before it says so itself. */
  private noteArriving({ webContents, frame, url }: OnHeadersReceivedListenerDetails): void {
    if (!webContents || !frame) return
    try {
      const frames = this.arrivingFrames.get(webContents) ?? new Map<number, { url: string; before: string; at: number }>()
      if (frames.size >= MAX_REMEMBERED_UPGRADES) frames.clear()
      frames.set(frame.frameTreeNodeId, { url, before: frame.url, at: Date.now() })
      this.arrivingFrames.set(webContents, frames)
    } catch {
      // The frame went away meanwhile.
    }
  }

  /** The address of what a frame shows, or of what's just arriving in it. */
  private shownIn(frame: WebFrameMain, contents: WebContents): string {
    const { url } = frame
    const next = this.arrivingFrames.get(contents)?.get(frame.frameTreeNodeId)
    return next && next.before === url && Date.now() - next.at < ARRIVES_WITHIN_MS ? next.url : url
  }

  /** Whose request it is, and the page in the tab, which the person's choice for a site goes by. Null for scTerra's own. */
  private askedBy(details: OnBeforeRequestListenerDetails): { source: string; page: string } | null {
    const { webContents: contents, frame, referrer, resourceType } = details
    // A site's service worker, which has no tab but names its site. What scTerra itself fetches is always
    // "other", even when it gives a page as the referrer, and is never blocked.
    if (!contents || contents.isDestroyed()) return resourceType !== 'other' && /^https?:/i.test(referrer) ? { source: referrer, page: referrer } : null
    const tab = contents.getURL()
    // A frame's own page is asked for by the page around it.
    const asking = frame && resourceType === 'subFrame' ? parentOf(frame) : frame
    if (!asking || !parentOf(asking)) {
      const source = this.committing(details) || siteOf(asking) || tab
      return /^https?:/i.test(source) ? { source, page: source } : null
    }
    // A frame that hasn't said what it shows yet still says it in the referrer.
    const source = siteOf(asking, (one) => this.shownIn(one, contents)) ?? (/^https?:/i.test(referrer) ? referrer : null)
    return source && /^https?:/i.test(tab) ? { source, page: tab } : null
  }

  /** Stops a request the lists are against, or gives it a stand-in. */
  private judge(details: OnBeforeRequestListenerDetails): { cancel?: boolean; redirectURL?: string } {
    const { url, resourceType, webContentsId } = details
    const { rules } = this
    if (!rules || !/^(https?|wss?):/i.test(url)) return {}
    const by = this.askedBy(details)
    if (!by || this.leftAlone(by.page)) return {}
    const request = Request.fromRawDetails({ url, sourceUrl: by.source, type: resourceType as RequestKind })
    const { match, redirect } = rules.main.match(request)
    if (!match) return {}
    this.options.onBlocked(webContentsId, url)
    const standIn = redirect && !rules.plain.match(request).match ? this.standIns.addressFor(redirect, resourceType) : null
    return standIn ? { redirectURL: standIn } : { cancel: true }
  }

  /** What the lists add to a page's own policy, to stop the scripts and frames that only adverts use there. */
  private policyFor(details: OnHeadersReceivedListenerDetails): string | null {
    const { url, resourceType, webContents: contents } = details
    if (!this.rules || !/^https?:/i.test(url)) return null
    if (this.leftAlone(resourceType === 'subFrame' && contents && !contents.isDestroyed() ? contents.getURL() : url)) return null
    const request = Request.fromRawDetails({ url, sourceUrl: url, type: resourceType as RequestKind })
    // The library only looks for a tab's page, though its rules are for frames too.
    request.isMainFrame = () => true
    return this.rules.main.getCSPDirectives(request) || null
  }

  /** The address without tracking tags, for a page load where that's wanted and hasn't just been tried. */
  private cleanTarget({ url, method }: OnBeforeRequestListenerDetails): string | null {
    if (!this.settings.get().cleanLinks || method !== 'GET' || !/^https?:/i.test(url)) return null
    const clean = this.withoutListedTags(cleanUrl(url))
    if (clean === url || this.leftAlone(url)) return null
    const now = Date.now()
    if (now - (this.cleaned.get(url) ?? 0) < CLEAN_AGAIN_MS) return null
    if (this.cleaned.size >= MAX_REMEMBERED_UPGRADES) this.cleaned.clear()
    this.cleaned.set(url, now)
    return clean
  }

  /** Takes off the tags the lists know of too, some of them only on certain sites. */
  private withoutListedTags(url: string): string {
    const { rewrite } = this.rules?.tags.match(Request.fromRawDetails({ url, sourceUrl: url, type: 'mainFrame' })) ?? {}
    return rewrite?.url ? withoutTags(url, rewrite.url) : url
  }

  private rememberUpgrade(target: string, original: string): void {
    if (this.upgraded.size >= MAX_REMEMBERED_UPGRADES) this.upgraded.clear()
    this.upgraded.set(target, original)
  }
}
