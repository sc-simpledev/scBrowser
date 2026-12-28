import { join } from 'node:path'
import { app, nativeTheme, session, View, WebContentsView, type AuthInfo, type AuthenticationResponseDetails, type BaseWindow, type Session, type WebContents, type BrowserWindowConstructorOptions } from 'electron'
import { NATIVE_THEME } from '@scbrowser/ui/native-theme'
import {
  canCoverPage,
  containerPartition,
  DEFAULT_WORKSPACE,
  appScheme,
  effectiveUrl,
  clampSplitRatio,
  ERROR_PAGE_URL,
  isJavascriptUrl,
  isNewTabUrl,
  isReaderUrl,
  NEW_TAB_URL,
  resolveOmniboxInput,
  SPLIT_GAP,
  DEVTOOLS_BAR,
  SPLIT_RATIO,
  slidePage,
  splitPanes,
  type CleanupInput,
  type PageRect,
  type SearchEngine,
  type SearchKeyword,
  type SidebarSlide,
  type TabId,
  type TabSearchRow,
  type TabState,
  type TabsSnapshot,
  type Workspace, PDF_PAGE_URL, MAX_BLOCKED_POPUPS, mediaTabs } from '@scbrowser/shared'
import { guardPreviewFrames, isPreviewUrl } from '../pageTools/filePreview'
import { tabIcon } from '../siteIcons'
import { runMedia, setMediaSpeed } from '../media'
import { ACTIVATING_INPUT, watchPresses } from '../presses'
import { takeOut } from '../takeOut'

/** A tab as saved to disk or held while asleep; `entries` is its back/forward list. */
export interface SavedTab {
  url: string
  title: string
  faviconUrl: string | null
  entries: { url: string; title: string }[]
  entryIndex: number
  container?: string | null
  group?: string | null
  workspace?: string
  lastActiveAt?: number
  pinned?: boolean
  muted?: boolean
}

/** An advert's window has gone where it's going by now; after this it's left alone. */
const POPUP_SETTLES_MS = 20_000

interface Tab {
  state: TabState
  /** The tab whose page opened this one as a popup. */
  openerId?: TabId
  /**
   * The tab a link opened this one from, only to place the next link from it after this one, as
   * Chrome does. Never shown, saved or nested: tabs are a flat list.
   */
  openedFrom?: TabId
  /** The page that opened it, until the person does something in it: where it goes by itself may be an advert. */
  openedBy?: { url: string; at: number }
  /** The side bar with developer tools in it, while they're open. */
  devTools?: WebContentsView
  /** Null while asleep: the page is unloaded and only `saved` remains. */
  view: WebContentsView | null
  saved: SavedTab | null
  lastActiveAt: number
  /** When its sound last started or stopped. A call gone quiet for a moment, or a song just paused, is still in use. */
  heardAt?: number
  /** Muted because its site is, not by hand, so leaving the site unmutes it. */
  mutedBySite?: boolean
  /** Keys were pressed in the page, so it may hold words nobody has sent yet. */
  typed?: boolean
  /** The page was let use the camera or microphone, and may still be recording without a sound. */
  capturing?: boolean
  /** A page has loaded in it, rather than only a download or the blank one a tab opens with. */
  arrived?: boolean
  /** A forgotten site's page, loaded again by itself: no visit until the person does something in the tab. */
  unvisited?: boolean
}

interface TabManagerOptions {
  /** An installed site's window keeps to one page: everything else opens in the full browser. */
  otherWindow?: (url: string, container: string | null) => void
  /** The site an installed app's window belongs to. */
  appOrigin?: string
  /** Whether the window goes when its last tab does, rather than opening a new one. */
  closeWhenEmpty: () => boolean
  devToolsWidth: () => number
  /** Performance Mode: pages opened from now on wait for a press before playing sound or video. */
  quietMedia: (url: string) => boolean
  /** Sites the person keeps awake: their tabs never sleep. */
  keepAwake?: (url: string) => boolean
  onDevToolsWidth: (width: number) => void
  /** The side bar's own contents, for shortcuts and for keeping popups above it. */
  onDevToolsCreated: (contents: WebContents) => void
  /** Called (coalesced per tick) whenever any tab or the active tab changes. */
  onChange: (snapshot: TabsSnapshot) => void
  /** Lets the caller hook keyboard shortcuts and other per-tab behaviour. */
  onTabCreated: (contents: WebContents) => void
  onTabClosed: (id: TabId) => void
  onActivate: (tab: TabState) => void
  /** Split view has started. */
  onSplit?: () => void
  /** Whether a split left by switching tabs comes back when either side is picked again. */
  keepSplitPairs?: () => boolean
  /** Where the divider was last left for these two pages' sites, if it was. */
  pairRatio?: (left: string, right: string) => number | undefined
  /** The divider was moved (or the sides swapped) for these two pages. */
  onPairRatio?: (left: string, right: string, ratio: number) => void
  /** The workspace a site always opens in, if the person chose one. */
  siteWorkspace?: (url: string) => string | null
  /** The new tab page finished loading, which pulls keyboard focus into it. */
  onNewTabLoaded: () => void
  /** A tab committed a navigation (including same-document ones). */
  onVisit: (url: string) => void
  onTitle: (url: string, title: string) => void
  onFavicon: (contents: WebContents, pageUrl: string, iconUrl: string) => void
  /** A page stopped answering, which is noted in the crash log so a freeze can be told from a slow site. */
  onUnresponsive?: (url: string) => void
  /** As soon as the page's document is ready, before its pictures have loaded. */
  onDomReady?: (contents: WebContents) => void
  /** A page has taken the last one's place in a tab, and hasn't been drawn yet. */
  onArrived?: (contents: WebContents) => void
  onFound: (result: { active: number; total: number }) => void
  onFullscreen: (fullscreen: boolean) => void
  /** The intro covers the window, or no longer does. What's drawn over pages, such as a site in the side panel, steps aside. */
  onImmersive?: (immersive: boolean) => void
  engine: () => SearchEngine
  /** A name was typed with neither https:// nor http://, so https:// is a guess. */
  onGuessedHttps?: (url: string) => void
  /** Builds the error page address for a failed load. */
  errorUrl: (url: string, reason: string) => string
  /** Called before a session is first used, so it gets the same protections as the default one. */
  prepareSession: (session: Session) => void
  /** A site or proxy wants a username and password. */
  onLogin: (contents: WebContents, details: AuthenticationResponseDetails, info: AuthInfo, respond: (username?: string, password?: string) => void) => void
  /** The zoom saved for this page's site, or 1. */
  zoomFor: (url: string) => number
  onZoom: (url: string, factor: number) => void
  onWorkspaceChange: (next: Workspace, previous: Workspace | undefined) => void
  /** The page an extension shows in place of the new tab page, if one does. */
  newTabPage: (session: Session) => string | null
  /** A page's `window.open` or `target=_blank` link goes to another app. */
  onAppLink: (contents: WebContents, url: string, requester: string) => void
  /** A Shift-clicked link, to show over the page instead of in a new window. False lets it open as usual. */
  onPreviewLink?: (url: string, session: Session, container: string | null) => boolean
  /** The page area moved or changed size. */
  onPageRect?: (rect: PageRect) => void
  /** Pages are out of sight (a sidebar is being dragged, or the update screen is up), so other native views step aside too. */
  onResizing?: (hidden: boolean) => void
  /** Words that search one site from the address bar, like `yt cats`. */
  keywords?: () => readonly SearchKeyword[]
  /** A playing video floats in picture in picture when its tab is left. */
  autoPictureInPicture?: () => boolean
  /** Sites the person lets open pop-ups without a click. */
  popupsAllowed?: (url: string) => boolean
  /** Sites whose every pop-up and new window is stopped, even after a click (ctrl- and middle-clicked links still open). */
  popupsBlocked?: (url: string) => boolean
  /** Whether an address a page opens in a window of its own is an advert's, by the blocking lists. */
  isAdvertWindow?: (url: string, opener: string) => boolean
  /** One was stopped, for the page's count. */
  onAdvertBlocked?: (contents: WebContents, url: string) => void
  /** Sites muted in every tab. */
  siteMuted?: (url: string) => boolean
  /** Hover cards show a picture of the page, taken as the tab is left. */
  tabPreviews?: () => boolean
  /** Text sizes for pages, from Settings. Taken when a page's view is made. */
  fontSizes?: () => { defaultFontSize: number; minimumFontSize: number }
}

/** Hover card pictures: wide enough for the card at twice the pixels, and no more than this many kept. */
const PREVIEW_WIDTH = 552
const MAX_PREVIEWS = 150

/**
 * Whether a page's fields hold words. Search boxes don't count: they keep what was searched for long after
 * it was, and it's in the address anyway.
 */
const HOLDS_WORDS = `(() => {
  const search = (el) => el.type === 'search' || /^(searchbox|combobox)$/.test(el.getAttribute('role') || '') || /^(q|s|query|search.*)$/i.test(el.name || el.id || '') || !!el.closest('[role=search]')
  const typed = 'textarea, input:not([type]), input[type=text], input[type=email], input[type=tel], input[type=url], input[type=number]'
  for (const el of document.querySelectorAll(typed)) if (el.value.trim() && !el.readOnly && !el.disabled && !search(el) && el.getClientRects().length > 0) return true
  for (const el of document.querySelectorAll('[contenteditable]:not([contenteditable=false])')) if (el.textContent.trim() && !search(el) && el.getClientRects().length > 0) return true
  return false
})()`

/** How long a page has to answer before Reload takes it for stuck and starts it again. */
const ALIVE_MS = 2000
/** An isolated world of its own for asking a page whether it's alive, which the page can't touch. */
const ALIVE_WORLD = 1999
/** Developer tools never squeeze the page below this, and have the same limit themselves. */
const MIN_DOCKED = 240
/** Unique across windows, as things like the assistant find tabs by id alone. */
let nextTabId = 1
const CLOSED_TABS_LIMIT = 25
const ABORTED = -3
/** The site blocker stopped the load, and shows its own page. */
const BLOCKED_BY_CLIENT = -20
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]

const isInternal = (url: string) => url.startsWith('sc:')
/**
 * One of scTerra's own pages that may lead to another. Reader view isn't: its article, links and
 * all, is a website's own HTML, and those links mustn't reach scTerra's pages.
 */
const mayOpenInternal = (url: string) => isInternal(url) && !isReaderUrl(url)
const isSavable = (url: string) => /^(https?|sc|file|chrome-extension):/i.test(url)
/** Something a page put together itself (`URL.createObjectURL`), which goes when that page does. */
const isMade = (url: string) => /^blob:https?:/i.test(url)
/** Pages with nothing to load again: what a page made, and windows a script wrote into. */
const isUnrepeatable = (url: string) => /^(blob|about):/i.test(url)
const remembersZoom = (url: string) => /^(https?|file):/i.test(url)
/** The first-run intro plays again if it was closed partway through, rather than coming back as a tab. */
const isIntro = (url: string) => url.startsWith('sc://welcome')

/** More page loads than this in a tab, inside the window below and with nobody asking, is a page reloading itself without end. */
export const RELOAD_LOOP_LIMIT = 8
export const RELOAD_LOOP_WINDOW_MS = 12_000

/** Records a load the page started by itself, and says whether the tab is now stuck in a loop. */
export function countSelfLoad(times: number[], now = Date.now()): { times: number[]; looping: boolean } {
  const recent = [...times.filter((at) => now - at < RELOAD_LOOP_WINDOW_MS), now]
  return { times: recent, looping: recent.length > RELOAD_LOOP_LIMIT }
}

/** How long a page gets to run its own beforeunload and unload handlers when it's put away. */
const UNLOAD_MS = 1500
/** Pages running their unload handlers right now, across every window (they share sessions), with the session each writes to. */
const unloading = new Map<Promise<void>, Session>()

/**
 * Closes a page the way a browser does: its beforeunload and unload handlers run first. Some sites
 * keep a sign-in only in memory while they're open and write it back to storage then (Discord's
 * token), so closing without them signs the person out of the next copy of the page. A "Leave
 * site?" question is answered yes, as the page goes either way, and one that takes too long is
 * closed regardless.
 */
export function unloadPage(contents: WebContents): void {
  if (contents.isDestroyed()) return
  const done = new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (!contents.isDestroyed()) contents.close()
      resolve()
    }, UNLOAD_MS)
    contents.once('destroyed', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  unloading.set(done, contents.session)
  void done.then(() => unloading.delete(done))
  contents.on('will-prevent-unload', (event) => event.preventDefault())
  contents.close({ waitForBeforeUnload: true })
}

/** Resolves once every page being put away (in this session, if one is given) has run its unload handlers, or run out of time. */
export function pagesUnloaded(target?: Session): Promise<void> {
  return Promise.all([...unloading].filter(([, from]) => !target || from === target).map(([done]) => done)).then(() => undefined)
}

/** Whether the page's process answers within `ALIVE_MS`. A page still being made counts as alive. */
export function isAlive(contents: WebContents, wait = ALIVE_MS): Promise<boolean> {
  if (contents.isDestroyed() || contents.isCrashed()) return Promise.resolve(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), wait)
  })
  const answer = contents
    .executeJavaScriptInIsolatedWorld(ALIVE_WORLD, [{ code: '1' }])
    .then(() => true)
    // Refused (a page between documents, say) isn't the same as stuck.
    .catch(() => true)
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

/** Larger than any window, so `pages` cuts nothing off. */
const UNCLIPPED: PageRect = { x: 0, y: 0, width: 16384, height: 16384 }

export class TabManager {
  /**
   * Every page's view, and its developer tools, inside one view that can cut them off at the sidebar's
   * edge: nothing the browser's own page draws can go over a page.
   */
  private readonly pages = new View()
  private readonly blockedHosts = new Map<TabId, Map<string, number>>()
  private readonly tabs = new Map<TabId, Tab>()
  private order: TabId[] = []
  private activeId: TabId | null = null
  private pageRect: PageRect = { x: 0, y: 0, width: 0, height: 0 }
  private slide: SidebarSlide | null = null
  private resizing = false
  /** The update screen is up, which pages would draw over. Unlike a drag, picking a tab doesn't end it. */
  private pagesHidden = false
  private closed: SavedTab[] = []
  /** How many closed tabs were ever remembered, so a caller can tell how many of a batch can come back. */
  private rememberedTotal = 0
  /** Each closed tab's own number, which stays its own as others close and come back while a list of them is up. */
  private readonly closedKeys = new WeakMap<SavedTab, { key: number; at: number }>()
  private changeQueued = false
  private fullscreen = false
  /** The tab whose video is full screen. */
  private fullscreenId: TabId | null = null
  /** Left and right tabs while split view is on. */
  private split: [TabId, TabId] | null = null
  /** A split left by switching to another tab, which comes back when either side is picked again. */
  private parked: { ids: [TabId, TabId]; ratio: number; linked: boolean } | null = null
  private splitRatio = SPLIT_RATIO.standard
  /** Links clicked on the left side open on the right, for reading down a list of results. */
  private splitLinked = false
  /** This tab covers the whole window, for the first-run intro. */
  private immersiveId: TabId | null = null
  private immersed = false
  private workspaces: Workspace[]
  private workspaceId: string = DEFAULT_WORKSPACE.id
  private readonly lastInWorkspace = new Map<string, TabId>()
  /** Page loads since the person last navigated the tab themselves, to catch pages that reload without end. */
  private readonly selfLoads = new WeakMap<WebContents, number[]>()
  private readonly leaving = new WeakSet<WebContents>()
  /** Pictures of pages for hover cards, by tab, oldest first. */
  private readonly previews = new Map<TabId, string>()
  /** A Ctrl Tab round in recently used order, while Ctrl is held. */
  private cycle: { order: TabId[]; index: number; times: Map<TabId, number> } | null = null
  private stepping = false
  /** Whether each page's last search matched case, to know when it changed. */
  private readonly findCase = new WeakMap<WebContents, boolean>()
  /** Whether the person clicked or pressed a key in each page a moment ago, for the pop-up blocker. */
  private readonly presses = new WeakMap<WebContents, () => boolean>()

  constructor(
    private readonly window: BaseWindow,
    private readonly options: TabManagerOptions,
    workspaces: Workspace[] = [DEFAULT_WORKSPACE]
  ) {
    this.workspaces = workspaces
    this.pages.setBounds(UNCLIPPED)
    this.window.contentView.addChildView(this.pages)
  }

  /** Tabs with their page, as a person can see them. */
  taskInfo(): { contents: WebContents; title: string; url: string }[] {
    return [...this.tabs.values()].flatMap(({ view, state }) => (view && !view.webContents.isDestroyed() ? [{ contents: view.webContents, title: state.title, url: state.url }] : []))
  }

  sleepingCount(): number {
    return [...this.tabs.values()].filter((tab) => !tab.view).length
  }

  /** Tabs in the open workspace, which is all that's ever shown. */
  private get visible(): TabId[] {
    return this.order.filter((id) => this.tabs.get(id)?.state.workspace === this.workspaceId)
  }

  workspaceList(): Workspace[] {
    return this.workspaces
  }

  get workspace(): Workspace {
    return this.workspaces.find((w) => w.id === this.workspaceId) ?? DEFAULT_WORKSPACE
  }

  setWorkspaces(workspaces: Workspace[]): void {
    this.workspaces = workspaces
    this.emitChange()
  }

  switchWorkspace(id: string): void {
    const next = this.workspaces.find((w) => w.id === id)
    if (!next || id === this.workspaceId) return
    const previous = this.workspace
    this.parkSplit()
    if (this.activeId !== null) {
      const tab = this.tabs.get(this.activeId)
      if (tab) {
        this.floatVideo(tab)
        this.leaveFullscreen(tab)
      }
      tab?.view?.setVisible(false)
      tab?.view?.webContents.stopFindInPage('clearSelection')
      if (tab) tab.lastActiveAt = Date.now()
      this.lastInWorkspace.set(this.workspaceId, this.activeId)
    }
    this.workspaceId = id
    this.activeId = null
    const tabs = this.visible
    const last = this.lastInWorkspace.get(id)
    const target = last !== undefined && tabs.includes(last) ? last : tabs[0]
    if (target === undefined) this.create()
    else this.activate(target)
    this.options.onWorkspaceChange(next, previous)
  }

  /** The workspace's tabs join the first one, so nothing disappears with it. */
  removeWorkspace(id: string): void {
    if (id === DEFAULT_WORKSPACE.id) return
    // Its tabs move first, so switching finds them there rather than opening a new tab in an empty first workspace.
    for (const tab of this.tabs.values()) if (tab.state.workspace === id) tab.state.workspace = DEFAULT_WORKSPACE.id
    this.settleGroups()
    if (this.workspaceId === id) this.switchWorkspace(DEFAULT_WORKSPACE.id)
    this.workspaces = this.workspaces.filter((w) => w.id !== id)
    this.emitChange()
  }

  /** What's needed to suggest tabs to close in the open workspace. */
  cleanupInput(): CleanupInput[] {
    return this.visible.flatMap((id) => {
      const tab = this.tabs.get(id)!
      const url = effectiveUrl(tab.state.url)
      return tab.state.pinned || (isInternal(url) && !isNewTabUrl(url)) ? [] : [{ id, url, title: tab.state.title, lastActiveAt: tab.lastActiveAt }]
    })
  }

  /** Every loaded tab, including those in other workspaces. */
  allContents(): WebContents[] {
    return [...this.tabs.values()].flatMap((tab) => (tab.view ? [tab.view.webContents] : []))
  }

  setImmersive(id: TabId | null): void {
    this.immersiveId = id
    this.applyBounds()
  }

  create(
    url: string = NEW_TAB_URL,
    { activate = true, afterId, container = null, openedFrom }: { activate?: boolean; afterId?: TabId; container?: string | null; openedFrom?: TabId } = {}
  ): TabId {
    if (this.options.otherWindow && this.order.length > 0) {
      this.options.otherWindow(url, container)
      return this.activeId!
    }
    // Only the browser's own controls may run a script, through `openAddress` in window.ts.
    // Previews only ever run inside the assistant's frame, never as a page of their own.
    const tab = this.addTab(isJavascriptUrl(url) || isPreviewUrl(url) ? NEW_TAB_URL : url, null, afterId)
    // A site that always opens in another workspace takes the person there, unless it opens in the background.
    const routed = activate ? this.routedWorkspace(url) : null
    tab.state.container = container
    tab.state.workspace = routed ?? this.workspaceId
    if (!routed && openedFrom !== undefined) tab.openedFrom = openedFrom
    this.wake(tab)
    if (routed) this.reveal(tab.state.id)
    else if (activate || this.activeId === null) this.activate(tab.state.id)
    else this.emitChange()
    return tab.state.id
  }

  /** The workspace a site always opens in, when the person chose one and it isn't the open one. */
  private routedWorkspace(url: string, from: string = this.workspaceId): string | null {
    if (!/^https?:/i.test(url)) return null
    const id = this.options.siteWorkspace?.(url) ?? null
    return id && id !== from && this.workspaces.some((one) => one.id === id) ? id : null
  }

  /** Adds saved tabs without loading them; only the one that gets activated wakes up. */
  restore(saved: SavedTab[], activeIndex: number, split: [number, number] | null = null, splitRatio?: number): void {
    const known = (id: string | undefined) => this.workspaces.some((w) => w.id === id)
    const ids = saved.map((tab) => this.addTab(tab.url, { ...tab, workspace: known(tab.workspace) ? tab.workspace : DEFAULT_WORKSPACE.id }).state.id)
    const active = ids[activeIndex] ?? ids[0]
    if (active === undefined) return
    this.activate(active)
    const other = split?.map((index) => ids[index]).find((id) => id !== active)
    if (other === undefined || !split!.some((index) => ids[index] === active) || !this.visible.includes(other)) return
    this.startSplit(other)
    // As they sat, whichever side was open, with the divider where it was.
    this.split = [ids[split![0]]!, ids[split![1]]!]
    if (splitRatio) this.splitRatio = clampSplitRatio(splitRatio)
    this.applyBounds()
  }

  /** Tabs that reload themselves every few minutes, by id, with how often. */
  private readonly autoReloads = new Map<TabId, { minutes: number; timer: ReturnType<typeof setInterval> }>()

  /** How often a tab reloads itself, in minutes, or null. */
  autoReloadOf(id: TabId): number | null {
    return this.autoReloads.get(id)?.minutes ?? null
  }

  /**
   * Reloads a tab every `minutes`, for dashboards and live scores, or stops (null). It skips a turn
   * while the page is still loading, and the tab doesn't sleep while it's on.
   */
  setAutoReload(id: TabId, minutes: number | null): void {
    const current = this.autoReloads.get(id)
    if (current) clearInterval(current.timer)
    this.autoReloads.delete(id)
    if (!minutes || !this.tabs.has(id)) return
    const timer = setInterval(() => {
      const tab = this.tabs.get(id)
      if (!tab) return this.setAutoReload(id, null)
      if (tab.view && !tab.view.webContents.isDestroyed() && !tab.view.webContents.isLoading()) tab.view.webContents.reload()
    }, minutes * 60_000)
    timer.unref?.()
    this.autoReloads.set(id, { minutes, timer })
  }

  close(id: TabId, { remember = true }: { remember?: boolean } = {}): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.setAutoReload(id, null)

    // The other side of split view is already in sight, so it's the one that stays.
    const partner = this.split?.includes(id) ? this.split.find((side) => side !== id) : undefined
    if (this.split?.includes(id)) this.endSplit()
    const index = this.visible.indexOf(id)
    this.order.splice(this.order.indexOf(id), 1)
    this.tabs.delete(id)
    this.previews.delete(id)
    this.blockedHosts.delete(id)
    for (const other of this.tabs.values()) if (other.openedFrom === id) other.openedFrom = undefined
    if (remember && !isNewTabUrl(tab.state.url) && !isUnrepeatable(tab.state.url)) {
      const saved = this.toSaved(tab)
      this.closed = [saved, ...this.closed].slice(0, CLOSED_TABS_LIMIT)
      this.closedKeys.set(saved, { key: ++this.rememberedTotal, at: Date.now() })
    }

    this.destroyView(tab)
    this.options.onTabClosed(id)

    if (this.activeId === id) {
      this.activeId = null
      // Like Firefox/Chrome: focus the tab to the right, else the one to the left.
      // A popup goes back to the page that opened it, like closing a real window does.
      const opener = tab.openerId !== undefined && this.visible.includes(tab.openerId) ? tab.openerId : undefined
      const next = partner ?? opener ?? this.visible[index] ?? this.visible[index - 1]
      if (next !== undefined) this.activate(next)
    }
    if (this.order.length === 0 && this.options.closeWhenEmpty()) {
      this.window.close()
      return
    }
    if (this.visible.length === 0) this.create()
    this.emitChange()
  }

  /**
   * Closes several. If the open tab is one of them, the nearest that stays takes over first: closed one
   * by one, each sleeping tab next in line would be opened, and its page loaded, only to be closed.
   */
  closeMany(ids: TabId[]): void {
    const visible = this.visible
    const at = this.activeId === null ? -1 : visible.indexOf(this.activeId)
    if (this.activeId !== null && ids.includes(this.activeId)) {
      const stays = (id: TabId) => !ids.includes(id)
      const next = this.split?.find(stays) ?? visible.slice(at + 1).find(stays) ?? visible.slice(0, at).findLast(stays)
      if (next !== undefined) this.activate(next)
      // None stays (a group that's all there is, say): no tab is open while they go, so none takes over and loads.
      else {
        this.endSplit()
        this.leaveFullscreen(this.tabs.get(this.activeId)!)
        this.activeId = null
      }
    }
    for (const id of ids) this.close(id)
  }

  /** Reopens a tab's page in a container (or none), replacing the tab. */
  reopenInContainer(id: TabId, container: string | null): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.create(effectiveUrl(tab.state.url), { afterId: id, container })
    this.close(id)
  }

  /** Names groups and brings each group's tabs together, ahead of the ungrouped ones. */
  applyGroups(groups: { name: string; ids: TabId[] }[]): void {
    const grouped = groups.flatMap(({ name, ids }) =>
      ids.filter((id) => {
        const tab = this.tabs.get(id)
        // Pinned tabs stay where they were put.
        if (tab && !tab.state.pinned) tab.state.group = name
        return !!tab && !tab.state.pinned
      })
    )
    this.order = [...grouped, ...this.order.filter((id) => !grouped.includes(id))]
    // A tab left out of the sorting may have been in a group of the same name.
    this.settleGroups()
    this.settlePinned()
    this.emitChange()
  }

  /** Ungroups every tab in the open workspace. */
  clearGroups(): void {
    for (const id of this.visible) this.tabs.get(id)!.state.group = null
    this.emitChange()
  }

  /**
   * Brings each group's tabs together in their own workspace, where the first of them is, as its
   * heading is drawn above each run of them. Two workspaces often have a group of the same name
   * ("Group 1"), so a place worked out from the name alone can be among the other one's tabs.
   */
  private settleGroups(): void {
    const groupOf = (id: TabId) => {
      const { group, pinned, workspace } = this.tabs.get(id)!.state
      return group && !pinned ? JSON.stringify([workspace, group]) : null
    }
    const groups = new Map<string, TabId[]>()
    for (const id of this.order) {
      const group = groupOf(id)
      if (group !== null) groups.set(group, [...(groups.get(group) ?? []), id])
    }
    this.order = this.order.flatMap((id) => {
      const group = groupOf(id)
      if (group === null) return [id]
      const together = groups.get(group) ?? []
      groups.delete(group)
      return together
    })
  }

  /** Group names in this workspace, in the order they appear. */
  groupNames(): string[] {
    return [...new Set(this.visible.map((id) => this.tabs.get(id)?.state.group).filter((name): name is string => !!name))]
  }

  /** A name not already taken, like "Group 2". */
  freshGroupName(): string {
    const taken = new Set(this.groupNames())
    let number = 1
    while (taken.has(`Group ${number}`)) number++
    return `Group ${number}`
  }

  /** One tab dropped on another: it joins the other's group, or the two start one where the other is. */
  groupWith(id: TabId, other: TabId): void {
    const dropped = this.tabs.get(id)?.state
    const target = this.tabs.get(other)?.state
    if (!dropped || !target || id === other || dropped.pinned || target.pinned || dropped.workspace !== target.workspace) return
    if (target.group) return this.setGroup([id], target.group)
    this.order.splice(this.order.indexOf(id), 1)
    this.order.splice(this.order.indexOf(other) + 1, 0, id)
    this.setGroup([other, id], this.freshGroupName())
  }

  /**
   * Puts tabs in a group, or takes them out with null. Joining a group that already has tabs
   * moves them to its end, so a group's tabs always sit together.
   */
  setGroup(ids: TabId[], name: string | null): void {
    const clean = name?.trim().slice(0, 60) || null
    const moving = ids.filter((id) => {
      const tab = this.tabs.get(id)
      return !!tab && !tab.state.pinned
    })
    if (moving.length === 0) return
    for (const id of moving) this.tabs.get(id)!.state.group = clean
    if (clean) {
      const rest = this.order.filter((id) => !moving.includes(id))
      const last = rest.findLastIndex((id) => this.tabs.get(id)?.state.group === clean)
      // A new group starts where its first tab was; an existing one takes them at its end.
      const first = Math.min(...moving.map((id) => this.order.indexOf(id)))
      const at = last === -1 ? this.order.slice(0, first).filter((id) => !moving.includes(id)).length : last + 1
      rest.splice(at, 0, ...moving)
      this.order = rest
    } else {
      // Leaving a group puts the tab just after it, so the group stays together.
      for (const id of moving) {
        const index = this.order.indexOf(id)
        const groupName = this.tabs.get(this.order[index - 1] ?? -1)?.state.group
        if (!groupName) continue
        this.order.splice(index, 1)
        const end = this.order.findLastIndex((other) => this.tabs.get(other)?.state.group === groupName)
        this.order.splice(end + 1, 0, id)
      }
    }
    this.settleGroups()
    this.settlePinned()
    this.emitChange()
  }

  renameGroup(from: string, to: string): void {
    const name = to.trim().slice(0, 60)
    if (!name || name === from) return
    for (const id of this.visible) {
      const tab = this.tabs.get(id)!
      if (tab.state.group === from) tab.state.group = name
    }
    // The name of another group joins the two.
    this.settleGroups()
    this.emitChange()
  }

  ungroup(name: string): void {
    for (const id of this.visible) {
      const tab = this.tabs.get(id)!
      if (tab.state.group === name) tab.state.group = null
    }
    this.emitChange()
  }

  /** Returns what the group held, so it can be kept and opened again. */
  /** Every web page open in this workspace, to save as a named set. */
  /** Every tab's address in every workspace, as the page it shows (a reader or blocked page's own). */
  allUrls(): string[] {
    return this.order.flatMap((id) => {
      const tab = this.tabs.get(id)
      return tab ? [effectiveUrl(tab.state.url)] : []
    })
  }

  openTabList(): { url: string; title: string; container: string | null }[] {
    return this.visible.flatMap((id) => {
      const tab = this.tabs.get(id)
      const url = tab && effectiveUrl(tab.state.url)
      return tab && url && /^(https?|file):/i.test(url) ? [{ url, title: tab.state.title || tab.saved?.title || '', container: tab.state.container }] : []
    })
  }

  closeGroup(name: string): { url: string; title: string; container: string | null }[] {
    const ids = this.visible.filter((other) => this.tabs.get(other)?.state.group === name)
    const kept = ids.flatMap((id) => {
      const tab = this.tabs.get(id)
      return tab ? [{ url: effectiveUrl(tab.state.url), title: tab.state.title || tab.saved?.title || '', container: tab.state.container ?? null }] : []
    })
    this.closeMany(ids)
    return kept
  }

  /** A closed group's tabs, back together under its name (or a fresh one if that's taken), sleeping until looked at. */
  openGroup(name: string, saved: { url: string; title: string; container: string | null }[]): TabId[] {
    if (saved.length === 0) return []
    const taken = this.groupNames()
    let group = name
    for (let n = 2; taken.includes(group); n++) group = `${name} ${n}`
    let after = this.visible.at(-1)
    const ids: TabId[] = []
    for (const tab of saved) {
      const opened = this.addTab(tab.url, { url: tab.url, title: tab.title, container: tab.container, workspace: this.workspaceId, group, faviconUrl: null, entries: [{ url: tab.url, title: tab.title }], entryIndex: 0 }, after)
      ids.push(opened.state.id)
      after = opened.state.id
    }
    this.activate(ids[0]!)
    this.emitChange()
    return ids
  }

  /**
   * Puts one tab to sleep now, freeing its memory. The open tab hands over to a neighbour first,
   * and the last tab left can't sleep.
   */
  sleep(id: TabId): boolean {
    const tab = this.tabs.get(id)
    if (!tab?.view || tab.devTools || isUnrepeatable(tab.state.url)) return false
    if (this.split?.includes(id)) {
      // The other side of split view carries on alone, rather than a neighbour taking over.
      const other = this.split.find((side) => side !== id)!
      this.endSplit()
      if (this.activeId === id) this.activate(other)
    } else if (this.activeId === id) {
      const visible = this.visible
      const index = visible.indexOf(id)
      const next = visible[index + 1] ?? visible[index - 1]
      if (next === undefined) return false
      if (this.split) this.endSplit()
      this.activate(next)
    }
    tab.lastActiveAt = Date.now()
    tab.saved = this.toSaved(tab)
    this.destroyView(tab)
    tab.state.isSleeping = true
    tab.state.isLoading = false
    tab.state.audible = false
    tab.state.media = null
    this.emitChange()
    return true
  }

  /** Pinned tabs stay, as they're the ones someone chose to keep. */
  /** Shorter titles from the AI, shown until each page's own title changes. Null takes them all away. */
  setShortTitles(titles: Map<TabId, string> | null): void {
    for (const tab of this.tabs.values()) {
      if (titles === null) delete tab.state.shortTitle
      else if (titles.has(tab.state.id)) tab.state.shortTitle = titles.get(tab.state.id)
    }
    this.emitChange()
  }

  /** Moves tabs to another workspace. If the open tab goes, a neighbour that stays takes over. */
  moveToWorkspace(ids: TabId[], workspaceId: string): void {
    if (!this.workspaces.some((one) => one.id === workspaceId)) return
    const moving = ids.filter((id) => this.tabs.has(id) && this.tabs.get(id)!.state.workspace !== workspaceId)
    if (moving.length === 0) return
    const leaving = this.activeId !== null && moving.includes(this.activeId)
    for (const id of moving) {
      const tab = this.tabs.get(id)!
      tab.state.workspace = workspaceId
      tab.openedFrom = undefined
      if (this.split?.includes(id)) this.endSplit()
    }
    this.settleGroups()
    if (leaving) {
      const next = this.visible.at(-1)
      if (next !== undefined) this.activate(next)
      else this.create()
    } else this.emitChange()
  }

  /** Closes the unpinned tabs after this one: below it with tabs down the side, to its right across the top. */
  closeAfter(id: TabId): number {
    const visible = this.visible
    const at = visible.indexOf(id)
    if (at === -1) return 0
    const doomed = visible.slice(at + 1).filter((other) => !this.tabs.get(other)?.state.pinned)
    this.closeMany(doomed)
    return doomed.length
  }

  closeOthers(id: TabId): number {
    const doomed = this.visible.filter((other) => other !== id && !this.tabs.get(other)?.state.pinned)
    this.closeMany(doomed)
    return doomed.length
  }

  setPinned(id: TabId, pinned: boolean): void {
    const tab = this.tabs.get(id)
    if (!tab || tab.state.pinned === pinned) return
    tab.state.pinned = pinned
    if (pinned) {
      tab.state.group = null
      // Joins the end of the pinned tabs rather than wherever it was.
      this.order.splice(this.order.indexOf(id), 1)
      const lastPinned = this.order.findLastIndex((other) => this.tabs.get(other)?.state.pinned)
      this.order.splice(lastPinned + 1, 0, id)
    } else {
      this.settlePinned()
    }
    this.emitChange()
  }

  setMuted(id: TabId, muted: boolean): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    tab.state.muted = muted
    tab.mutedBySite = false
    tab.view?.webContents.setAudioMuted(muted)
    this.emitChange()
  }

  /** Now playing's play/pause and picture in picture. Resolves to how many players were found. */
  async mediaAction(id: TabId, action: 'toggle' | 'pip'): Promise<number> {
    const contents = this.tabs.get(id)?.view?.webContents
    if (!contents) return 0
    if (action === 'pip') return runMedia(contents, 'pip')
    return runMedia(contents, this.tabs.get(id)!.state.media === 'playing' ? 'pause' : 'play')
  }

  /** Every tab with something playing or just paused, in any workspace. */
  playing(): TabState[] {
    return mediaTabs(this.order.map((id) => this.tabs.get(id)!.state))
  }

  /** Takes a tab out of Now playing until its sound starts again. */
  dismissMedia(id: TabId): void {
    const tab = this.tabs.get(id)
    if (!tab?.state.media) return
    tab.state.media = null
    this.emitChange()
  }

  /** Sets the speed of every player in the tab, and keeps it for players that start later on the same page. */
  async setMediaSpeed(id: TabId, rate: number): Promise<number> {
    const tab = this.tabs.get(id)
    const contents = tab?.view?.webContents
    if (!tab || !contents) return 0
    tab.state.mediaSpeed = rate === 1 ? undefined : rate
    this.emitChange()
    return setMediaSpeed(contents, rate)
  }

  /** Every tab, in any workspace, for tab search. */
  searchRows(): TabSearchRow[] {
    return this.order.flatMap((id) => {
      const tab = this.tabs.get(id)
      if (!tab) return []
      const { title, url, faviconUrl, isLoading, pinned, audible, muted, workspace } = tab.state
      return [{
        id,
        title: title || (isNewTabUrl(url) ? 'New tab' : url),
        url: effectiveUrl(url),
        faviconUrl,
        isLoading,
        pinned,
        audible,
        muted,
        workspaceName: workspace === this.workspaceId ? null : (this.workspaces.find((w) => w.id === workspace)?.name ?? null),
        lastActiveAt: id === this.activeId ? Date.now() : tab.lastActiveAt
      }]
    })
  }

  /** Goes to a tab that may be in another workspace, which switches properly on the way. */
  reveal(id: TabId): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    // Straight to it, rather than by way of the tab last used there, which would be woken for nothing.
    this.lastInWorkspace.set(tab.state.workspace, id)
    this.switchWorkspace(tab.state.workspace)
    if (this.activeId !== id) this.activate(id)
  }

  duplicate(id: TabId): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    const copy = this.addTab(tab.state.url, this.toSaved(tab), id)
    this.activate(copy.state.id)
  }

  /** `index` counts back from the most recently closed. */
  reopenClosed(index = 0): void {
    const [saved] = this.closed.splice(index, 1)
    if (!saved) return
    // A tab comes back unfolded, as the branch it folded didn't come with it.
    const tab = this.addTab(saved.url, { ...saved, workspace: this.workspaceId }, this.activeId ?? undefined)
    this.activate(tab.state.id)
  }

  /**
   * Closes a tab and hands back a way to reopen that one tab, for a note offering it back; tabs closed
   * after it don't take its place. Null when it can't come back, as with a new tab page.
   */
  closeForUndo(id: TabId): (() => void) | null {
    const remembered = this.rememberedTotal
    this.close(id)
    const saved = this.rememberedTotal > remembered ? this.closed[0] : undefined
    if (!saved) return null
    return () => {
      // Gone already if it was reopened another way, or pushed off the end of the list.
      const index = this.closed.indexOf(saved)
      if (index !== -1) this.reopenClosed(index)
    }
  }

  /**
   * The newest `count` closed tabs back at once, in the order they sat and with their groups,
   * asleep after the open tab, as after closing several together. The open tab stays open.
   */
  reopenClosedMany(count: number): void {
    const saved = this.closed.splice(0, Math.max(0, Math.min(count, CLOSED_TABS_LIMIT))).reverse()
    let after = this.activeId ?? undefined
    for (const one of saved) {
      // A tab from a group still open goes back in with the others, so the group stays in one piece.
      const mates = one.group ? this.visible.filter((id) => this.tabs.get(id)?.state.group === one.group) : []
      after = this.addTab(one.url, { ...one, workspace: this.workspaceId }, mates.at(-1) ?? after).state.id
    }
    if (saved.length > 0) this.emitChange()
  }

  /** Counts every closed tab that can come back; the difference across a batch is how many of it can. */
  get rememberedCount(): number {
    return this.rememberedTotal
  }

  /** The newest closed tabs, for the Recently closed menu and tab search. */
  recentlyClosed(limit = 10): { title: string; url: string; key: number }[] {
    return this.closed.slice(0, limit).map((tab) => ({ title: tab.title, url: tab.url, key: this.closedKeys.get(tab)!.key }))
  }

  /** The closed tab with this key, wherever it is in the list by now. */
  reopenClosedKey(key: number): void {
    const index = this.closed.findIndex((tab) => this.closedKeys.get(tab)?.key === key)
    if (index !== -1) this.reopenClosed(index)
  }

  /** Closed tabs are history too: clearing that, or forgetting a site, takes theirs. */
  forgetClosed(gone: (url: string, closedAt: number) => boolean): void {
    const kept = this.closed.filter((tab) => !gone(tab.url, this.closedKeys.get(tab)!.at))
    if (kept.length === this.closed.length) return
    this.closed = kept
    this.emitChange()
  }

  /** `index` counts the tabs in view, which may have others in between them. */
  move(id: TabId, index: number): void {
    const from = this.order.indexOf(id)
    if (from === -1) return
    const others = this.visible.filter((other) => other !== id)
    const before = others[Math.max(0, index)]
    this.order.splice(from, 1)
    const at = before === undefined ? (others.length > 0 ? this.order.indexOf(others.at(-1)!) + 1 : this.order.length) : this.order.indexOf(before)
    this.order.splice(at, 0, id)
    this.settlePinned()
    this.regroupMoved(id)
    this.emitChange()
  }

  /**
   * A tab dragged between two tabs of a group joins it, and one dragged away from its group leaves
   * it, so a group's tabs always sit together under one heading.
   */
  private regroupMoved(id: TabId): void {
    const tab = this.tabs.get(id)
    if (!tab || tab.state.pinned) return
    const shown = this.visible
    const index = shown.indexOf(id)
    const groupAt = (offset: number) => {
      const other = this.tabs.get(shown[index + offset] ?? -1)
      return other && !other.state.pinned ? other.state.group : null
    }
    const before = groupAt(-1)
    const after = groupAt(1)
    if (before && before === after) tab.state.group = before
    else if (tab.state.group && before !== tab.state.group && after !== tab.state.group && shown.some((other) => other !== id && this.tabs.get(other)?.state.group === tab.state.group)) tab.state.group = null
  }

  activate(id: TabId): void {
    const next = this.tabs.get(id)
    if (!next) return
    // An extension or a notification can pick a tab in another workspace, which has to open as it would by hand, with its VPN and focus mode.
    if (this.activeId !== null && next.state.workspace !== this.workspaceId && this.workspaces.some((one) => one.id === next.state.workspace)) return this.reveal(id)
    // Picking a tab any other way ends a Ctrl Tab round.
    if (!this.stepping) this.cycle = null
    // A drag whose release got lost mustn't leave every tab unable to take its place.
    if (this.resizing) this.setResizing(false)
    this.workspaceId = next.state.workspace
    if (this.split?.includes(id)) {
      const previous = this.activeId === null || this.activeId === id ? undefined : this.tabs.get(this.activeId)
      this.activeId = id
      // The side picked is hidden while the other one's video covers the window.
      if (previous) this.leaveFullscreen(previous)
      this.options.onActivate(next.state)
      this.emitChange()
      return
    }
    this.parkSplit()
    // Back to one side of a pair left a moment ago: the pair comes back together.
    const pair = this.parked?.ids.includes(id) ? this.parked : null
    const partner = pair ? this.tabs.get(pair.ids.find((other) => other !== id)!) : undefined
    if (this.activeId !== null && this.activeId !== id) {
      const previous = this.tabs.get(this.activeId)
      if (previous) {
        this.floatVideo(previous)
        this.leaveFullscreen(previous)
        if (this.options.tabPreviews?.()) this.capturePreview(previous)
        previous.view?.setVisible(false)
        previous.lastActiveAt = Date.now()
        previous.view?.webContents.stopFindInPage('clearSelection')
      }
    }
    this.activeId = id
    // Back on a page whose video was floated: it comes back into the page.
    if (next.view && this.options.autoPictureInPicture?.()) void runMedia(next.view.webContents, 'leavePip')
    this.wake(next)
    next.lastActiveAt = Date.now()
    this.applyBounds()
    next.view?.setVisible(!this.hidingPages)
    if (pair && partner && partner.state.workspace === next.state.workspace) {
      this.parked = null
      this.split = [pair.ids[0], pair.ids[1]]
      this.splitRatio = pair.ratio
      this.splitLinked = pair.linked
      this.wake(partner)
      partner.lastActiveAt = Date.now()
      partner.view?.setVisible(!this.hidingPages)
      this.applyBounds()
    }
    this.options.onActivate(next.state)
    this.emitChange()
  }

  /** Ends split view as its tabs are left, to come back with either of them. */
  private parkSplit(): void {
    if (!this.split) return
    if (this.options.keepSplitPairs?.() ?? true) this.parked = { ids: [...this.split], ratio: this.splitRatio, linked: this.splitLinked }
    this.endSplit()
  }

  /** A video playing in a tab being left goes into a small window of its own, if the person has that on. */
  private floatVideo(tab: Tab): void {
    if (tab.state.media === 'playing' && tab.view && this.options.autoPictureInPicture?.()) void runMedia(tab.view.webContents, 'enterPip')
  }

  /** The two tabs of split view, for saving them as a pair. */
  splitPair(): [TabId, TabId] | null {
    return this.split ? [...this.split] : null
  }

  /** Shows `id` beside the active tab. */
  startSplit(id: TabId): void {
    const other = this.tabs.get(id)
    if (this.activeId === null || id === this.activeId || !other) return
    if (this.split) this.endSplit()
    // A pair left earlier is no longer waiting: when this one ends, it would come back at once.
    this.parked = null
    this.split = [this.activeId, id]
    // The same two sites side by side again: the divider goes back where it was left.
    const remembered = this.options.pairRatio?.(this.tabs.get(this.activeId)?.state.url ?? '', other.state.url)
    if (remembered !== undefined) this.splitRatio = remembered
    this.wake(other)
    other.lastActiveAt = Date.now()
    other.view?.setVisible(!this.hidingPages)
    this.applyBounds()
    this.emitChange()
    this.options.onSplit?.()
  }

  /**
   * Split view with `id` on the given side of the active tab, as when a tab is dropped on the page.
   * Pressing a tab to drag it opens it, so then `beside` is the one that was open before that.
   */
  splitWith(id: TabId, side: 'left' | 'right', beside: TabId | null = null): void {
    if (id === this.activeId && beside !== null && beside !== id && this.tabs.has(beside)) this.activate(beside)
    if (this.activeId === null || id === this.activeId || !this.tabs.has(id)) return
    this.startSplit(id)
    if (side === 'left') this.swapSplit()
    this.activate(id)
  }

  /** A JPEG of the page in view, small enough to send to the browser UI. */
  async capture(): Promise<string | null> {
    const contents = this.activeId === null ? undefined : this.tabs.get(this.activeId)?.view?.webContents
    if (!contents || contents.isDestroyed()) return null
    try {
      const image = await contents.capturePage()
      return image.isEmpty() ? null : `data:image/jpeg;base64,${image.toJPEG(80).toString('base64')}`
    } catch {
      return null
    }
  }

  /** The process memory behind a tab, in KB, or null while it sleeps. */
  memoryOf(id: TabId): number | null {
    const contents = this.tabs.get(id)?.view?.webContents
    if (!contents || contents.isDestroyed()) return null
    const pid = contents.getOSProcessId()
    return app.getAppMetrics().find((metric) => metric.pid === pid)?.memory.workingSetSize ?? null
  }

  /** Splits with the tab after the active one, or ends split view if it's on. */
  toggleSplit(): void {
    if (this.split) {
      this.parked = null
      this.endSplit()
      return
    }
    const tabs = this.visible
    if (this.activeId === null || tabs.length < 2) return
    const next = tabs[(tabs.indexOf(this.activeId) + 1) % tabs.length]
    if (next !== undefined) this.startSplit(next)
  }

  /** Puts the two sides of split view the other way round. */
  swapSplit(): void {
    if (!this.split) return
    this.split = [this.split[1], this.split[0]]
    this.rememberPairRatio()
    this.applyBounds()
    this.emitChange()
  }

  private rememberPairRatio(): void {
    if (!this.split) return
    const [left, right] = this.split.map((id) => this.tabs.get(id)?.state.url ?? '')
    this.options.onPairRatio?.(left!, right!, this.splitRatio)
  }

  toggleSplitLinked(): void {
    if (!this.split) return
    this.splitLinked = !this.splitLinked
    this.emitChange()
  }

  /** The right side, when the left side's links should open there. */
  private linkTarget(from: TabId): Tab | undefined {
    return this.splitLinked && this.split?.[0] === from ? this.tabs.get(this.split[1]) : undefined
  }

  /** Loads a link from the left in the right side, leaving the keyboard where the person is reading. */
  private openLinked(other: Tab, url: string): void {
    this.wake(other)
    const contents = other.view!.webContents
    this.selfLoads.delete(contents)
    void contents.loadURL(url).catch(() => undefined)
  }

  /** Ends split view, keeping this side open. The pair isn't remembered. */
  keepSplitSide(id: TabId): void {
    if (!this.split?.includes(id)) return
    this.parked = null
    if (id !== this.activeId) this.activate(id)
    this.endSplit()
  }

  setSplitRatio(ratio: number): void {
    this.splitRatio = clampSplitRatio(ratio)
    this.rememberPairRatio()
    this.applyBounds()
    this.emitChange()
  }

  endSplit(): void {
    if (!this.split) return
    for (const id of this.split) if (id !== this.activeId) this.tabs.get(id)?.view?.setVisible(false)
    this.split = null
    this.splitLinked = false
    this.applyBounds()
    this.emitChange()
  }

  /**
   * Ctrl Tab in most-recently-used order. The order is fixed while Ctrl is held, so pressing Tab
   * again goes further back, and settles when Ctrl is let go: the tabs passed over keep their place.
   */
  activateRecent(step: number): void {
    if (!this.cycle) {
      const order = this.visible.toSorted((a, b) => this.tabs.get(b)!.lastActiveAt - this.tabs.get(a)!.lastActiveAt)
      if (this.activeId !== null && order.includes(this.activeId)) order.unshift(...order.splice(order.indexOf(this.activeId), 1))
      if (order.length < 2) return
      this.cycle = { order, index: 0, times: new Map(order.map((id) => [id, this.tabs.get(id)!.lastActiveAt])) }
    }
    const cycle = this.cycle
    cycle.index = (cycle.index + step + cycle.order.length) % cycle.order.length
    const id = cycle.order[cycle.index]!
    if (!this.tabs.has(id)) return
    this.stepping = true
    try {
      this.activate(id)
    } finally {
      this.stepping = false
    }
  }

  /** Ctrl was let go after Ctrl Tab. */
  endRecentCycle(): void {
    const cycle = this.cycle
    if (!cycle) return
    this.cycle = null
    const now = Date.now()
    for (const id of cycle.order) {
      const tab = this.tabs.get(id)
      if (!tab || id === this.activeId) continue
      tab.lastActiveAt = id === cycle.order[0] ? now - 1 : (cycle.times.get(id) ?? tab.lastActiveAt)
    }
  }

  activateRelative(offset: number): void {
    const tabs = this.visible
    if (this.activeId === null || tabs.length < 2) return
    const nextIndex = (tabs.indexOf(this.activeId) + offset + tabs.length) % tabs.length
    this.activate(tabs[nextIndex]!)
  }

  /** Ctrl+1…8 picks a position; Ctrl+9 always picks the last tab. */
  activateIndex(position: number): void {
    const id = position >= 9 ? this.visible.at(-1) : this.visible[position - 1]
    if (id !== undefined) this.activate(id)
  }

  navigate(id: TabId, input: string): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    // Only the browser's own controls may run a script, through `openAddress` in window.ts.
    if (isJavascriptUrl(input) || isPreviewUrl(input.trim())) return
    const target = resolveOmniboxInput(input, this.options.engine(), this.options.keywords?.() ?? [])
    // Typed into a tab here, for a site that lives in another workspace: it opens there instead, and an empty new tab goes.
    if (this.routedWorkspace(target, tab.state.workspace)) {
      const empty = isNewTabUrl(tab.state.url)
      this.create(target, { container: tab.state.container })
      if (empty) this.close(id)
      return
    }
    if (target === `https://${input.trim()}`) this.options.onGuessedHttps?.(target)
    this.wake(tab)
    const contents = tab.view!.webContents
    this.personNavigated(id)
    // A load that fails shows the error page by itself; the promise has nothing more to say.
    void contents.loadURL(this.pageFor(contents, target)).catch(() => undefined)
    contents.focus()
  }

  /** Goes to a page of the browser's own, reusing its tab if one is open. A #fragment picks a part of it, like sc://settings/#privacy. */
  openInternal(url: string): void {
    const page = url.split('#')[0]!
    const existing = this.visible.find((id) => this.tabs.get(id)?.state.url.startsWith(page))
    if (existing !== undefined) {
      this.activate(existing)
      if (url.includes('#') && this.tabs.get(existing)?.state.url !== url) this.navigate(existing, url)
    }
    else if (this.active && isNewTabUrl(this.active.url)) this.navigate(this.active.id, url)
    else this.create(url, { afterId: this.activeId ?? undefined })
  }

  back(id: TabId): void {
    this.personNavigated(id)
    this.contents(id)?.navigationHistory.goBack()
  }

  forward(id: TabId): void {
    this.personNavigated(id)
    this.contents(id)?.navigationHistory.goForward()
  }

  private personNavigated(id: TabId): void {
    const tab = this.tabs.get(id)
    if (tab) tab.unvisited = false
    const contents = this.contents(id)
    if (contents) this.selfLoads.delete(contents)
  }

  reload(id: TabId, ignoreCache = false): void {
    // A sleeping tab has nothing to reload, so its menu's Reload wakes it instead.
    const tab = this.tabs.get(id)
    if (tab && !tab.view) {
      this.wake(tab)
      this.emitChange()
      return
    }
    // A stuck page can't reload itself: its process is busy, so it's started again, as closing it and opening it again would.
    if (tab?.state.unresponsive) return this.restart(id, true)
    this.personNavigated(id)
    const contents = this.contents(id)
    if (!contents) return
    const url = contents.getURL()
    if (url.startsWith(ERROR_PAGE_URL)) return void contents.loadURL(effectiveUrl(url)).catch(() => undefined)
    const again = () => (ignoreCache ? contents.reloadIgnoringCache() : contents.reload())
    // Chromium only calls a page stuck once it ignores a click for a while, and never while it shows
    // an alert, so Reload asks the page first. One that doesn't answer is started again instead.
    void isAlive(contents).then((alive) => {
      if (contents.isDestroyed() || this.contents(id) !== contents) return
      if (alive) again()
      else this.restart(id, true)
    })
  }

  /**
   * Starts a tab's page again in a new view and process, keeping where it was and its history: what
   * closing a stuck tab and opening it again does, without losing its place. `stuck` (the page
   * stopped answering) also ends its process, which won't let go of the page by asking.
   */
  restart(id: TabId, stuck = !!this.tabs.get(id)?.state.unresponsive): void {
    const tab = this.tabs.get(id)
    if (!tab?.view) return
    const contents = tab.view.webContents
    tab.saved = this.toSaved(tab)
    // Only a stuck process is ended: a working one may be showing other tabs of the site too.
    if (stuck && !contents.isDestroyed() && !contents.isCrashed()) {
      contents.removeAllListeners('render-process-gone')
      contents.forcefullyCrashRenderer()
    }
    this.destroyView(tab)
    tab.state.isLoading = false
    // Waking loads `saved`, so the page comes back at the same entry with its history.
    this.wake(tab)
    if (this.activeId === id || this.split?.includes(id)) {
      this.applyBounds()
      tab.view?.setVisible(!this.hidingPages)
      tab.view?.webContents.focus()
    }
    this.emitChange()
  }

  /**
   * Puts away the pages at these addresses, for clearing what their site keeps: some write a sign-in back
   * as they go, so they have to be gone first (`pagesUnloaded`). Returns what loads them again where they were.
   */
  putAway(match: (url: string) => boolean): () => void {
    const away = [...this.tabs.values()].filter(({ view }) => view && !view.webContents.isDestroyed() && match(view.webContents.getURL()))
    for (const tab of away) {
      tab.saved = this.toSaved(tab)
      this.destroyView(tab)
    }
    return () => {
      if (this.window.isDestroyed()) return
      for (const tab of away) {
        if (tab.view || this.tabs.get(tab.state.id) !== tab) continue
        // Its site was just forgotten, history and all, which a page loading by itself mustn't undo.
        tab.unvisited = true
        this.wake(tab)
        if (this.activeId === tab.state.id || this.split?.includes(tab.state.id)) {
          this.applyBounds()
          tab.view!.setVisible(!this.hidingPages)
        }
        if (this.activeId === tab.state.id) tab.view!.webContents.focus()
      }
      this.emitChange()
    }
  }

  /** Leaves reader view for the original page. */
  exitReader(id: TabId): void {
    const contents = this.contents(id)
    const url = contents?.getURL() ?? ''
    if (isReaderUrl(url)) void contents?.loadURL(effectiveUrl(url)).catch(() => undefined)
  }

  stop(id: TabId): void {
    this.contents(id)?.stop()
  }

  /** Docked beside the page, in a view of its own. Electron's docking only works for full windows. */
  toggleDevTools(id: TabId): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    if (tab.devTools) {
      tab.view?.webContents.closeDevTools()
      // Electron's `devtools-closed` can take a long time to come with a view of our own, so this doesn't wait.
      this.removeDevTools(tab, tab.devTools)
    } else {
      this.openDevTools(tab)
    }
    this.applyBounds()
    this.emitChange()
  }

  /** The page menu's Inspect. Views that aren't tabs, such as a side panel, use Chromium's own window. */
  inspect(contents: WebContents, x: number, y: number): void {
    const id = this.tabIdFor(contents)
    const tab = id === null ? undefined : this.tabs.get(id)
    if (tab && !tab.devTools) {
      this.openDevTools(tab)
      this.applyBounds()
      this.emitChange()
    }
    contents.inspectElement(x, y)
  }

  setDevToolsWidth(width: number): void {
    this.options.onDevToolsWidth(Math.max(MIN_DOCKED, Math.round(width)))
    this.applyBounds()
    this.emitChange()
  }

  private openDevTools(tab: Tab): void {
    const contents = tab.view?.webContents
    if (!contents) return
    const tools = new WebContentsView()
    tools.setVisible(false)
    tab.devTools = tools
    this.pages.addChildView(tools)
    this.options.onDevToolsCreated(tools.webContents)
    // Has to be set before it opens, on contents that haven't been anywhere yet.
    contents.setDevToolsWebContents(tools.webContents)
    // Their own close button ends their contents.
    tools.webContents.once('destroyed', () => this.removeDevTools(tab, tools))
    contents.once('devtools-closed', () => this.removeDevTools(tab, tools))
    // DevTools' own windows (the device toolbar's frame, popups from the console) never become windows here.
    tools.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // 'detach' tells DevTools it can't dock. Docked, it moves the device toolbar into a second
    // frame that Electron can only show as a separate window, and its close button reaches no window.
    // Undocked, the device toolbar emulates inside the page itself, so the viewport works.
    contents.openDevTools({ mode: 'detach', activate: true })
  }

  /** The close button on the bar above them. */
  closeShownDevTools(): void {
    const ids = [this.activeId, ...(this.split ?? [])]
    for (const id of ids) {
      if (id !== null && this.tabs.get(id)?.devTools) return this.toggleDevTools(id)
    }
  }

  private removeDevTools(tab: Tab, tools: WebContentsView): void {
    if (tab.devTools !== tools) return
    tab.devTools = undefined
    if (!this.window.isDestroyed()) this.pages.removeChildView(tools)
    const contents = tools.webContents as WebContents | undefined
    if (contents && !contents.isDestroyed()) contents.close()
    if (this.window.isDestroyed()) return
    this.applyBounds()
    this.emitChange()
  }

  /** The open tab's developer tools, or the other split tab's if only it has them. */
  private shownDevTools(): WebContentsView | undefined {
    const ids = [this.activeId, ...(this.split ?? [])]
    for (const id of ids) {
      const tools = id === null ? undefined : this.tabs.get(id)?.devTools
      if (tools) return tools
    }
    return undefined
  }

  /** How wide they're drawn, which takes the room from the page. */
  private dockedWidth(): number {
    if (!this.shownDevTools() || this.fullscreen || this.immersiveId === this.activeId) return 0
    const wanted = Math.max(MIN_DOCKED, Math.min(this.options.devToolsWidth(), this.pageRect.width - MIN_DOCKED - SPLIT_GAP))
    // Never past the page's own place, where they'd lie over a side panel.
    return Math.min(wanted, Math.max(0, this.pageRect.width - SPLIT_GAP))
  }

  /** The PDF viewer opens its own print box; everything else gets the system's. */
  print(id: TabId): void {
    const contents = this.contents(id)
    if (!contents) return
    if (contents.getURL().startsWith(PDF_PAGE_URL)) void contents.executeJavaScript("window.dispatchEvent(new Event('scb-print'))").catch(() => undefined)
    else contents.print()
  }

  /** The PDF viewer zooms its pages itself, as zooming the tab would only make its buttons bigger. True when it's one. */
  private zoomPdf(contents: WebContents, step: 1 | -1 | 0): boolean {
    if (!contents.getURL().startsWith(PDF_PAGE_URL)) return false
    void contents.executeJavaScript(`window.dispatchEvent(new CustomEvent('scb-zoom', { detail: ${step} }))`).catch(() => undefined)
    return true
  }

  zoomBy(id: TabId, direction: 1 | -1): void {
    const contents = this.contents(id)
    if (!contents || this.zoomPdf(contents, direction)) return
    const current = contents.getZoomFactor()
    const step =
      direction > 0 ? ZOOM_STEPS.find((z) => z > current + 0.001) : ZOOM_STEPS.findLast((z) => z < current - 0.001)
    if (step !== undefined) this.setZoom(id, step)
  }

  setZoom(id: TabId, factor: number): void {
    const tab = this.tabs.get(id)
    if (!tab?.view || this.zoomPdf(tab.view.webContents, 0)) return
    tab.view.webContents.setZoomFactor(factor)
    this.refreshZoom()
    if (remembersZoom(tab.state.url)) this.options.onZoom(tab.state.url, factor)
  }

  /** Chromium zooms a site as a whole, so its other tabs go along with the one that was zoomed. */
  refreshZoom(): void {
    for (const { state, view } of this.tabs.values()) if (view && !view.webContents.isDestroyed()) state.zoomPercent = Math.round(view.webContents.getZoomFactor() * 100)
    this.emitChange()
  }

  /** Every loaded tab whose address passes `match`, other workspaces too, goes to this zoom, with its zoom badge (1.1.7). */
  zoomWhere(match: (url: string) => boolean, factor: number): void {
    for (const [id, tab] of this.tabs) if (tab.view && !tab.view.webContents.isDestroyed() && match(tab.view.webContents.getURL())) this.setZoom(id, factor)
  }

  find(text: string, options: { forward: boolean; findNext: boolean; matchCase?: boolean }): void {
    if (this.activeId === null) return
    const contents = this.contents(this.activeId)
    if (!text) return contents?.stopFindInPage('clearSelection')
    // Chromium carries on the last search when only Match case changed, so that starts afresh.
    const matchCase = options.matchCase ?? false
    if (contents && this.findCase.get(contents) !== matchCase) {
      contents.stopFindInPage('keepSelection')
      this.findCase.set(contents, matchCase)
    }
    contents?.findInPage(text, { ...options, matchCase })
  }

  stopFind(): void {
    if (this.activeId !== null) this.contents(this.activeId)?.stopFindInPage('clearSelection')
  }

  /** While a sidebar is dragged, a page under the pointer would otherwise take the mouse events. */
  setResizing(resizing: boolean): void {
    this.resizing = resizing
    this.showPages()
  }

  /** While the update screen is up; pages stay out of sight whichever tab is picked meanwhile. */
  setPagesHidden(hidden: boolean): void {
    this.pagesHidden = hidden
    this.showPages()
  }

  private get hidingPages(): boolean {
    return this.resizing || this.pagesHidden
  }

  private showPages(): void {
    const hidden = this.hidingPages
    const shown = this.split ?? (this.activeId === null ? [] : [this.activeId])
    for (const id of shown) this.tabs.get(id)?.view?.setVisible(!hidden)
    this.shownDevTools()?.setVisible(!hidden)
    this.applyBounds()
    this.options.onResizing?.(hidden)
  }

  setPageRect(rect: PageRect): void {
    this.pageRect = rect
    this.applyBounds()
    this.options.onPageRect?.(rect)
  }

  /** The sidebar that hides is on its way in or out, or lies over the page. */
  setSidebarSlide(slide: SidebarSlide | null): void {
    this.slide = slide
    this.applyBounds()
  }

  get page(): PageRect {
    return this.pageRect
  }

  /** Re-fits the active tab: the page area normally, the whole window for fullscreen video. */
  applyBounds(): void {
    if (this.activeId === null || this.hidingPages) return
    const view = this.tabs.get(this.activeId)?.view
    if (!view) return
    const { width, height } = this.window.getContentBounds()
    const [left, right] = this.split ?? []
    const immersive = this.immersiveId === this.activeId
    if (immersive !== this.immersed) {
      this.immersed = immersive
      this.options.onImmersive?.(immersive)
    }
    const covers = this.fullscreen || immersive
    const shownTools = covers ? undefined : this.shownDevTools()
    for (const tab of this.tabs.values()) if (tab.devTools && tab.devTools !== shownTools) tab.devTools.setVisible(false)
    const docked = this.dockedWidth()
    const { area: whole, clip } = slidePage(this.pageRect, covers ? null : this.slide, canCoverPage(process.platform))
    // Views sit inside `pages`, so what's cut off its edges is moved back by as much.
    const frame = clip ?? UNCLIPPED
    this.pages.setBounds(frame)
    const place = (view: WebContentsView | null | undefined, rect: PageRect) => view?.setBounds({ ...rect, x: rect.x - frame.x, y: rect.y - frame.y })
    const area = { ...whole, width: Math.max(0, whole.width - (docked > 0 ? docked + SPLIT_GAP : 0)) }
    if (shownTools) {
      place(shownTools, {
        x: area.x + area.width + SPLIT_GAP,
        y: whole.y + DEVTOOLS_BAR,
        width: docked,
        height: Math.max(0, whole.height - DEVTOOLS_BAR)
      })
      shownTools.setVisible(true)
    }
    if (this.split && !covers) {
      // Each page sits under a bar the browser UI draws (PageSlot).
      const panes = splitPanes(area, this.splitRatio)
      for (const [id, pane] of [
        [left!, panes[0]],
        [right!, panes[1]]
      ] as const) {
        const side = this.tabs.get(id)?.view
        side?.setVisible(true)
        place(side, pane.page)
      }
      return
    }
    // Fullscreen video covers the window, so the other half of a split steps aside.
    if (this.split) this.tabs.get(left === this.activeId ? right! : left!)?.view?.setVisible(false)
    place(view, covers ? { x: 0, y: 0, width, height } : area)
  }

  get active(): TabState | null {
    return this.activeId === null ? null : (this.tabs.get(this.activeId)?.state ?? null)
  }

  focusActive(): void {
    if (this.activeId !== null) this.contents(this.activeId)?.focus()
  }

  contentsFor(id: TabId): WebContents | undefined {
    return this.contents(id)
  }

  /** What was blocked on a tab's current page, most first. */
  blockedHostsOf(id: TabId): { host: string; count: number }[] {
    return [...(this.blockedHosts.get(id) ?? [])].map(([host, count]) => ({ host, count })).sort((a, b) => b.count - a.count || a.host.localeCompare(b.host))
  }

  noteBlocked(webContentsId: number, url?: string): void {
    for (const [id, tab] of this.tabs) {
      if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.id === webContentsId) {
        tab.state.blockedCount++
        if (url && URL.canParse(url)) {
          const hosts = this.blockedHosts.get(id) ?? new Map<string, number>()
          const { host } = new URL(url)
          hosts.set(host, (hosts.get(host) ?? 0) + 1)
          this.blockedHosts.set(id, hosts)
        }
        this.emitChange()
      }
    }
  }

  /** The container a session belongs to, going by the tabs using it. */
  containerIn(target: Session): string | null {
    for (const tab of this.tabs.values()) if (tab.view?.webContents.session === target) return tab.state.container
    return null
  }

  /** Extensions load after tabs are restored, so tabs that needed one try again now it's here. */
  extensionReady(id: string, newTabPage: string | null): void {
    for (const { state, view } of this.tabs.values()) {
      if (!view) continue
      const contents = view.webContents
      if (isNewTabUrl(state.url) && isNewTabUrl(contents.getURL()) && newTabPage) void contents.loadURL(newTabPage).catch(() => undefined)
      const url = effectiveUrl(state.url)
      if (url.startsWith(`chrome-extension://${id}/`) && contents.getURL() !== url) void contents.loadURL(url).catch(() => undefined)
    }
  }

  /** Where a shown tab's page is drawn in the window, or null when it isn't showing. */
  shownBounds(contents: WebContents): PageRect | null {
    const id = this.tabIdFor(contents)
    const view = id === null ? undefined : this.tabs.get(id)?.view
    if (!view || !view.getVisible() || (id !== this.activeId && !this.split?.includes(id!))) return null
    const { x, y } = this.pages.getBounds()
    const bounds = view.getBounds()
    return { ...bounds, x: bounds.x + x, y: bounds.y + y }
  }

  /** Whether this page's tab has just closed and it's saying its last, such as words typed a moment ago to be saved. */
  isLeaving(contents: WebContents): boolean {
    return this.leaving.has(contents)
  }

  owns(contents: WebContents): boolean {
    return [...this.tabs.values()].some((tab) => tab.view?.webContents === contents)
  }

  tabIdFor(contents: WebContents): TabId | null {
    for (const tab of this.tabs.values()) if (tab.view?.webContents === contents) return tab.state.id
    return null
  }

  /**
   * Where a link from this tab opens: after it (or its group, whose tabs sit together), and after the
   * tabs its links already opened that still sit right behind it, so several links open in the order
   * they were clicked.
   */
  private afterOpened(id: TabId): TabId {
    const shown = this.visible
    const group = this.tabs.get(id)?.state.group
    let last = (group && shown.includes(id) && shown.findLast((other) => this.tabs.get(other)!.state.group === group)) || id
    for (let index = shown.indexOf(last) + 1; index > 0 && index < shown.length && this.tabs.get(shown[index]!)?.openedFrom === id; index++) last = shown[index]!
    return last
  }

  snapshot(): TabsSnapshot {
    return {
      tabs: this.visible.map((id) => ({ ...this.tabs.get(id)!.state })),
      activeId: this.activeId,
      splitIds: this.split ? [...this.split] : [],
      splitRatio: this.splitRatio,
      splitLinked: this.splitLinked,
      devToolsWidth: this.dockedWidth(),
      workspaces: this.workspaces,
      activeWorkspace: this.workspaceId
    }
  }

  /** What to write to disk so the session can be restored. */
  session(): { tabs: SavedTab[]; activeIndex: number; split: [number, number] | null; splitRatio: number } {
    const kept = this.order.filter((id) => !isIntro(this.tabs.get(id)!.state.url) && !isUnrepeatable(this.tabs.get(id)!.state.url))
    const left = this.split ? kept.indexOf(this.split[0]) : -1
    const right = this.split ? kept.indexOf(this.split[1]) : -1
    return {
      tabs: kept.map((id) => this.toSaved(this.tabs.get(id)!)),
      activeIndex: this.activeId === null ? 0 : Math.max(0, kept.indexOf(this.activeId)),
      split: left === -1 || right === -1 ? null : [left, right],
      splitRatio: this.splitRatio
    }
  }

  /** Unloads background tabs idle for longer than `maxIdleMs`. */
  sleepIdle(maxIdleMs: number, now = Date.now()): void {
    for (const tab of this.sleepable(maxIdleMs, now)) this.putToSleep(tab)
  }

  /**
   * The memory saver: when the computer runs short of memory, the background tabs looked at longest
   * ago sleep first, `count` at most. Returns how many went to sleep.
   */
  sleepOldest(count: number, minIdleMs: number, now = Date.now()): number {
    const oldest = this.sleepable(minIdleMs, now)
      .toSorted((a, b) => a.lastActiveAt - b.lastActiveAt)
      .slice(0, count)
    for (const tab of oldest) this.putToSleep(tab)
    return oldest.length
  }

  /** Background tabs that are awake and can sleep without losing anything that's going on. */
  private sleepable(minIdleMs: number, now: number): Tab[] {
    return [...this.tabs.values()].filter((tab) => {
      if (tab.state.id === this.activeId || this.split?.includes(tab.state.id) || !tab.view || now - Math.max(tab.lastActiveAt, tab.heardAt ?? 0) < minIdleMs) return false
      // Kept awake by the person: a site they asked for, or a tab reloading itself.
      if (this.autoReloads.has(tab.state.id) || this.options.keepAwake?.(tab.state.url)) return false
      // Nothing would bring these back: a recording under way, or a page made by another.
      if (tab.capturing || isUnrepeatable(tab.state.url)) return false
      if (tab.typed) {
        this.lookForWords(tab)
        return false
      }
      const contents = tab.view.webContents
      if (contents.isLoading() || contents.isCurrentlyAudible() || tab.devTools) return false
      // Sleeping would cut the link between a popup and its opener, which may be mid sign-in.
      const inPopupPair = (tab.openerId !== undefined && this.tabs.get(tab.openerId)?.view) || [...this.tabs.values()].some((other) => other.openerId === tab.state.id && other.view)
      return !inPopupPair
    })
  }

  /** Asks a page that was typed in whether the words are still there. Once they're sent or cleared, it can sleep at the next look. */
  private lookForWords(tab: Tab): void {
    const contents = tab.view!.webContents
    void contents.executeJavaScriptInIsolatedWorld(ALIVE_WORLD, [{ code: HOLDS_WORDS }]).then(
      (holds) => {
        if (holds === false && tab.view?.webContents === contents) tab.typed = false
      },
      () => undefined
    )
  }

  /** A page was let use the camera or microphone. Nothing says when it stops, so it stays awake until it's left. */
  noteCapture(contents: WebContents): void {
    for (const tab of this.tabs.values()) if (tab.view?.webContents === contents) tab.capturing = true
  }

  /**
   * The tab this page is in, if the page is only a download so far. It has no address, or about:blank when
   * the page that opened it had to work out the file's address first, which it may also have written in.
   */
  private onlyDownload(contents: WebContents): Tab | null {
    const id = this.tabIdFor(contents)
    const tab = id === null ? undefined : this.tabs.get(id)
    const { url } = contents.mainFrame
    return tab && !tab.arrived && !tab.saved && (!url || (url === 'about:blank' && tab.openedFrom !== undefined)) ? tab : null
  }

  /** The address of the page whose link a download came from, when that link opened a tab of its own. */
  downloadedFrom(contents: WebContents): string | null {
    const opener = this.tabs.get(this.onlyDownload(contents)?.openedFrom ?? -1)
    return opener ? effectiveUrl(opener.state.url) : null
  }

  /** A download began in this page. A tab opened only for that has nothing to show, and goes, as in Chrome. */
  downloadBegan(contents: WebContents): void {
    const tab = this.onlyDownload(contents)
    if (!tab) return
    const leave = () => {
      if (tab.arrived || tab.view?.webContents !== contents || this.window.isDestroyed()) return
      // The only tab stays, as closing it could close the window.
      if (this.order.length > 1) this.close(tab.state.id, { remember: false })
      else this.navigate(tab.state.id, NEW_TAB_URL)
    }
    // Not from inside Chromium's own download event, which still has the page in hand.
    if (!contents.mainFrame.url) return void setImmediate(leave)
    void contents.executeJavaScriptInIsolatedWorld(ALIVE_WORLD, [{ code: `!document.body?.innerHTML.trim()` }]).then(
      (empty) => {
        if (empty === true) leave()
      },
      () => undefined
    )
  }

  private putToSleep(tab: Tab): void {
    tab.saved = this.toSaved(tab)
    this.destroyView(tab)
    tab.state.isSleeping = true
    this.emitChange()
  }

  /**
   * Closes tabs unused for longer than `maxIdleMs`, for the archive. Leaves pinned, playing and
   * showing tabs, scTerra's own pages, popup pairs, and always at least one tab. Returns what closed.
   */
  archiveIdle(maxIdleMs: number, now = Date.now()): (SavedTab & { lastActiveAt: number })[] {
    const archived: (SavedTab & { lastActiveAt: number })[] = []
    for (const tab of [...this.tabs.values()]) {
      if (this.tabs.size <= 1) break
      const { state } = tab
      if (state.id === this.activeId || this.split?.includes(state.id) || state.pinned || state.audible || tab.capturing || tab.typed || now - tab.lastActiveAt < maxIdleMs) continue
      const url = effectiveUrl(state.url)
      if (!/^(https?|file):/i.test(url) || tab.devTools) continue
      const inPopupPair = tab.openerId !== undefined || [...this.tabs.values()].some((other) => other.openerId === state.id)
      if (inPopupPair) continue
      archived.push({ ...this.toSaved(tab), lastActiveAt: tab.lastActiveAt })
      // Kept in the archive, so it doesn't push the tabs the person closed out of Reopen closed tab.
      this.close(state.id, { remember: false })
    }
    return archived
  }

  /** Loads a sleeping tab without showing it, so its page can be read. Waits up to 15 seconds for it. */
  async wakeInBackground(id: TabId): Promise<WebContents | undefined> {
    const tab = this.tabs.get(id)
    if (!tab) return undefined
    if (!tab.view) {
      this.wake(tab)
      tab.lastActiveAt = Date.now()
      this.emitChange()
    }
    const contents = tab.view?.webContents
    if (contents?.isLoading()) {
      await new Promise<void>((resolve) => {
        // Whichever comes first, the other is taken away, so a page that never stops loading keeps no listeners.
        const finish = () => {
          clearTimeout(timer)
          contents.off('did-stop-loading', finish)
          resolve()
        }
        const timer = setTimeout(finish, 15_000)
        contents.once('did-stop-loading', finish)
      })
    }
    return contents && !contents.isDestroyed() ? contents : undefined
  }

  /** One tab, by hand. Null if it can't go, as with the last tab or an sc:// page. */
  archiveTab(id: TabId): (SavedTab & { lastActiveAt: number }) | null {
    const tab = this.tabs.get(id)
    if (!tab || this.tabs.size <= 1 || !/^(https?|file):/i.test(effectiveUrl(tab.state.url))) return null
    const saved = { ...this.toSaved(tab), lastActiveAt: tab.lastActiveAt }
    this.close(id)
    return saved
  }

  destroy(): void {
    for (const id of [...this.autoReloads.keys()]) this.setAutoReload(id, null)
    for (const tab of this.tabs.values()) this.destroyView(tab)
    this.tabs.clear()
    this.order = []
  }

  /** The new tab page may be an extension's. Tabs still say `sc://newtab`, so they're treated as new tabs. */
  private pageFor(contents: WebContents, url: string): string {
    return isNewTabUrl(url) ? (this.options.newTabPage(contents.session) ?? url) : url
  }

  private shownUrl(contents: WebContents, url: string): string {
    const page = this.options.newTabPage(contents.session)
    return page && url.split(/[?#]/)[0] === page ? NEW_TAB_URL : url
  }

  private contents(id: TabId): WebContents | undefined {
    return this.tabs.get(id)?.view?.webContents
  }

  private addTab(url: string, saved: SavedTab | null, afterId?: TabId): Tab {
    const tab: Tab = {
      state: {
        id: nextTabId++,
        url,
        title: saved?.title ?? '',
        faviconUrl: saved?.faviconUrl ?? null,
        isLoading: false,
        canGoBack: false,
        canGoForward: false,
        isSleeping: saved !== null,
        zoomPercent: 100,
        blockedCount: 0,
        container: saved?.container ?? null,
        group: saved?.group ?? null,
        workspace: saved?.workspace ?? this.workspaceId,
        pinned: saved?.pinned ?? false,
        audible: false,
        muted: saved?.muted ?? false
      },
      view: null,
      saved,
      lastActiveAt: saved?.lastActiveAt ?? Date.now()
    }
    this.tabs.set(tab.state.id, tab)
    const index = afterId === undefined ? -1 : this.order.indexOf(afterId)
    if (index === -1) this.order.push(tab.state.id)
    else {
      this.order.splice(index + 1, 0, tab.state.id)
      // Beside a tab of a group, it would otherwise cut the group in two.
      this.settleGroups()
    }
    this.settlePinned()
    return tab
  }

  /** Pinned tabs come first in every workspace, however the order changed. Otherwise it's left alone. */
  private settlePinned(): void {
    const isPinned = (id: TabId) => !!this.tabs.get(id)?.state.pinned
    this.order = [...this.order.filter(isPinned), ...this.order.filter((id) => !isPinned(id))]
  }

  /** A window a page opened, shown as a tab beside it. Pages with `noopener` give us no window to adopt. */
  private adoptPopup(url: string, opener: TabState, options: BrowserWindowConstructorOptions): WebContents {
    const tab = this.addTab(url, null, this.afterOpened(opener.id))
    tab.state.container = opener.container
    tab.state.workspace = opener.workspace
    tab.openedFrom = opener.id
    tab.openerId = opener.id
    tab.openedBy = { url: opener.url, at: Date.now() }
    const { webContents } = options as { webContents?: WebContents }
    this.wake(tab, webContents ? { webContents } : undefined)
    this.activate(tab.state.id)
    return tab.view!.webContents
  }

  /** A window opened by a page in a side panel: a tab after the open one, which closes when the page closes it. */
  adoptFromPanel(url: string, options: BrowserWindowConstructorOptions): WebContents {
    const tab = this.addTab(url, null, this.activeId ?? undefined)
    // No tab of ours opened it, though some page did.
    tab.openerId = -1
    const { webContents } = options as { webContents?: WebContents }
    this.wake(tab, webContents ? { webContents } : undefined)
    this.activate(tab.state.id)
    return tab.view!.webContents
  }

  private wake(tab: Tab, adopted?: { webContents: WebContents }): void {
    if (tab.view) return
    const partition = tab.state.container ? containerPartition(tab.state.container) : undefined
    if (partition) this.options.prepareSession(session.fromPartition(partition))
    const view = new WebContentsView({
      ...(adopted ?? {}),
      webPreferences: {
        partition,
        // Only exposes anything on sc:// pages; see preload/internal.ts.
        preload: join(__dirname, '../preload/internal.js'),
        // Preloads run in frames too, for ad blocking (preload/blocking.ts). They're sandboxed there as well, and get no Node.
        nodeIntegrationInSubFrames: true,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        // Enables Chromium's built-in PDF viewer.
        plugins: true,
        ...(this.options.fontSizes?.() ?? {}),
        // Chosen for the page the tab opens on, as a view's policy can't change after it's made.
        ...(this.options.quietMedia(tab.state.url) ? { autoplayPolicy: 'document-user-activation-required' as const } : {})
      }
    })
    view.setVisible(false)
    // White until its page is drawn, which in dark flashes before each of scTerra's own. A website counts on the white, so it's back before one loads.
    if (/^sc:/i.test(tab.state.url) && nativeTheme.shouldUseDarkColors) {
      view.setBackgroundColor(NATIVE_THEME.dark.background)
      view.webContents.on('did-start-navigation', ({ isMainFrame, url }) => isMainFrame && !/^sc:/i.test(url) && view.setBackgroundColor('#ffffff'))
    }
    tab.view = view
    tab.state.isSleeping = false
    this.pages.addChildView(view)
    this.wire(tab, view)
    if (tab.state.muted) view.webContents.setAudioMuted(true)
    this.options.onTabCreated(view.webContents)

    const { saved } = tab
    tab.saved = null
    const contents = view.webContents
    // A page asking to close its own window ends the tab, as it would for any window.
    if (tab.openerId !== undefined) {
      contents.on('close' as never, () => {
        if (tab.view?.webContents === contents && !this.window.isDestroyed()) this.close(tab.state.id)
      })
    }
    // Chromium is already loading a window it made for a page.
    if (adopted) return
    const load = () => {
      if (contents.isDestroyed()) return
      const page = this.pageFor(contents, tab.state.url)
      if (saved && saved.entries.length > 0 && page === tab.state.url) {
        contents.navigationHistory
          .restore({ index: saved.entryIndex, entries: saved.entries })
          // Only for a history Chromium won't take. One with an `errno` was a load: the site can't be reached, which
          // did-fail-load shows, or the person pressed Back meanwhile, and loading this page over that undid it.
          .catch((error: unknown) => (contents.isDestroyed() || (error as { errno?: number }).errno !== undefined ? undefined : contents.loadURL(saved.url).catch(() => undefined)))
      } else {
        contents.loadURL(page).catch(() => undefined)
      }
    }
    // A page that was just put away may still be writing what it keeps (a sign-in token, say), which
    // this one would otherwise start without. Only pages sharing its storage matter, and never for scTerra's own.
    if (!isInternal(tab.state.url) && [...unloading.values()].includes(contents.session)) void pagesUnloaded(contents.session).then(load)
    else load()
  }

  /**
   * A tab that's left or closed while its video is full screen sends no word that it ended, which
   * would leave every other tab covering the whole window with no toolbar.
   */
  private leaveFullscreen(tab: Tab): void {
    if (this.fullscreenId !== tab.state.id) return
    const contents = tab.view?.webContents
    if (contents && !contents.isDestroyed()) void contents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true).catch(() => undefined)
    this.setFullscreen(false)
  }

  private destroyView(tab: Tab): void {
    this.leaveFullscreen(tab)
    if (tab.devTools) this.removeDevTools(tab, tab.devTools)
    if (!tab.view) return
    takeOut(this.window, tab.view, this.pages)
    const contents = tab.view.webContents as WebContents | undefined
    if (contents && !contents.isDestroyed()) {
      this.leaving.add(contents)
      unloadPage(contents)
    }
    tab.view = null
    tab.state.audible = false
    tab.state.media = null
    // Said of the page that's gone, so the one that loads in its place starts afresh.
    tab.state.unresponsive = false
  }

  /**
   * Puts every page away before the window closes, so each runs its unload handlers while the app
   * is still there to let them finish. Tabs keep what they need to come back. Returns the sessions
   * they used, for writing storage to disk once they're done, or none if no page was open.
   */
  unloadPages(): Session[] {
    const sessions = new Set<Session>()
    for (const tab of this.tabs.values()) {
      const contents = tab.view?.webContents
      if (!contents || contents.isDestroyed()) continue
      sessions.add(contents.session)
      tab.saved = this.toSaved(tab)
      this.destroyView(tab)
      tab.state.isSleeping = true
    }
    return [...sessions]
  }

  private toSaved(tab: Tab): SavedTab {
    // Muted because its site is isn't kept: the site's own setting says so again when the page opens.
    const muted = tab.state.muted && !tab.mutedBySite
    // What was saved when it fell asleep has the page, but a tab can be pinned or moved in its sleep.
    if (tab.saved) {
      const { container, group, workspace, pinned } = tab.state
      // Older versions saved where a tab hung in the tab tree; that goes with it.
      const { parent: _parent, collapsed: _collapsed, ...kept } = tab.saved as SavedTab & { parent?: number; collapsed?: boolean }
      return { ...kept, container, group, workspace, pinned, muted, lastActiveAt: tab.lastActiveAt }
    }
    const { url, title, faviconUrl } = tab.state
    const contents = tab.view?.webContents
    const history = contents?.navigationHistory
    const all = history?.getAllEntries() ?? []
    const entries = all.filter((e) => isSavable(e.url)).map((e) => ({ url: effectiveUrl(e.url), title: e.title }))
    const entryIndex = Math.max(0, Math.min(entries.length - 1, history?.getActiveIndex() ?? 0))
    return {
      url: effectiveUrl(url),
      title,
      faviconUrl,
      entries: entries.length === all.length ? entries : [],
      entryIndex,
      container: tab.state.container,
      group: tab.state.group,
      workspace: tab.state.workspace,
      lastActiveAt: tab.lastActiveAt,
      pinned: tab.state.pinned,
      muted
    }
  }

  private wire(tab: Tab, view: WebContentsView): void {
    const { state } = tab
    const contents = view.webContents
    const sync = (patch: Partial<TabState> = {}) => {
      if (contents.isDestroyed()) return
      Object.assign(state, patch, {
        url: this.shownUrl(contents, patch.url || contents.getURL() || state.url),
        canGoBack: contents.navigationHistory.canGoBack(),
        canGoForward: contents.navigationHistory.canGoForward()
      })
      this.emitChange()
    }

    contents.on('did-start-loading', () => sync({ isLoading: true }))
    contents.on('did-stop-loading', () => {
      sync({ isLoading: false })
      if (state.id === this.activeId && isNewTabUrl(state.url)) this.options.onNewTabLoaded()
    })
    // In split view the active tab is whichever side the person is using.
    contents.on('focus', () => {
      if (this.split?.includes(state.id) && this.activeId !== state.id) {
        this.activeId = state.id
        this.emitChange()
      }
    })
    // Counted from the start: news of the page committing can arrive after its trackers were blocked.
    this.presses.set(contents, watchPresses(contents))
    contents.on('input-event', (_event, input) => {
      if (ACTIVATING_INPUT.has(input.type)) tab.unvisited = false
      if (input.type === 'mouseDown' || input.type === 'keyDown') tab.openedBy = undefined
      if (input.type === 'rawKeyDown' || input.type === 'keyDown' || input.type === 'char') tab.typed = true
    })
    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument, url }) => {
      if (!isMainFrame || isSameDocument) return
      sync({ blockedCount: 0, blockedPopups: undefined })
      this.blockedHosts.delete(tab.state.id)
      if (!/^https?:/i.test(url)) return
      // A page that keeps reloading itself (a sign-in or consent loop, or a script that never settles)
      // would otherwise spin forever and take the processor with it.
      const { times, looping } = countSelfLoad(this.selfLoads.get(contents) ?? [])
      this.selfLoads.set(contents, looping ? [] : times)
      if (!looping) return
      // Not from inside Chromium's own navigation event, which crashes if a new load starts there.
      setTimeout(() => {
        if (contents.isDestroyed()) return
        contents.stop()
        void contents.loadURL(this.options.errorUrl(url, 'This page kept reloading itself, so scTerra stopped it. Try again, or turn off tracker blocking or cookie banner rejection for this site in its site controls.')).catch(() => undefined)
      }, 0)
    })
    // Now playing is for sound: a muted video looping on a news page shouldn't bring it up.
    let playingSilently = false
    contents.on('did-navigate', (_e, url) => {
      if (remembersZoom(url)) contents.setZoomFactor(this.options.zoomFor(url))
      this.applySiteMute(tab, url)
      playingSilently = false
      if (url !== 'about:blank') tab.arrived = true
      this.options.onArrived?.(contents)
      tab.typed = tab.capturing = false
      sync({ url, faviconUrl: null, zoomPercent: Math.round(contents.getZoomFactor() * 100), media: null, mediaSpeed: undefined })
      if (!tab.unvisited) this.options.onVisit(url)
    })
    contents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return
      sync({ url })
      if (!tab.unvisited) this.options.onVisit(url)
    })
    contents.on('page-title-updated', (_e, title) => {
      // A tidied title stands for the old one only.
      sync(title === state.title ? { title } : { title, shortTitle: undefined })
      this.options.onTitle(state.url, title)
    })
    contents.on('page-favicon-updated', (_e, favicons) => {
      const pageUrl = state.url
      const wanted = favicons.find((icon) => /^(https?|data):/i.test(icon)) ?? favicons[0] ?? ''
      if (wanted) this.options.onFavicon(contents, pageUrl, wanted)
      // Fetched by the main process through the tab's session, then shown as a data address.
      void tabIcon(contents.session, wanted, pageUrl).then((icon) => {
        if (!contents.isDestroyed() && state.url === pageUrl) sync({ faviconUrl: icon ?? (wanted || null) })
      })
    })
    // Pages that name no icon at all still usually have /favicon.ico.
    contents.on('did-finish-load', () => {
      const pageUrl = state.url
      if (state.faviconUrl || !/^https?:/.test(pageUrl)) return
      void tabIcon(contents.session, '', pageUrl).then((icon) => {
        if (icon && !contents.isDestroyed() && state.url === pageUrl && !state.faviconUrl) sync({ faviconUrl: icon })
      })
    })
    contents.on('found-in-page', (_e, result) =>
      this.options.onFound({ active: result.activeMatchOrdinal, total: result.matches })
    )
    contents.on('audio-state-changed', ({ audible }) => {
      tab.heardAt = Date.now()
      const heard = audible && (playingSilently || state.media === 'paused')
      if (heard) playingSilently = false
      sync({ audible, ...(heard ? { media: 'playing' as const, mediaAt: Date.now() } : {}) })
    })
    contents.on('media-started-playing', () => {
      if (state.audible || state.media) sync({ media: 'playing', mediaAt: Date.now() })
      else playingSilently = true
      // A speed picked in Now playing carries on to the next video on the same page.
      if (state.mediaSpeed) void setMediaSpeed(contents, state.mediaSpeed)
    })
    contents.on('media-paused', () => {
      playingSilently = false
      if (state.media) sync({ media: 'paused', mediaAt: Date.now() })
    })
    contents.on('zoom-changed', (_e, direction) => this.zoomBy(state.id, direction === 'in' ? 1 : -1))

    contents.on('dom-ready', () => {
      // A page with no title of its own (a text file, say) sends no word of one, and would keep the last page's.
      const title = contents.getTitle()
      if (/^(https?|file):/i.test(state.url) && title !== state.title) sync({ title, shortTitle: undefined })
      this.options.onDomReady?.(contents)
    })
    contents.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== ABORTED && code !== BLOCKED_BY_CLIENT && !isInternal(url)) void contents.loadURL(this.options.errorUrl(url, description)).catch(() => undefined)
    })
    // Chromium's word that the page ignored input for a while, and that it's back.
    contents.on('unresponsive', () => {
      if (state.unresponsive) return
      sync({ unresponsive: true })
      this.options.onUnresponsive?.(state.url)
    })
    contents.on('responsive', () => {
      if (state.unresponsive) sync({ unresponsive: false })
    })
    contents.on('render-process-gone', (_e, { reason }) => {
      if (reason === 'clean-exit') return
      // A page that died sends no more news, and would keep its spinner and sound icon.
      sync({ isLoading: false, audible: false, media: null, unresponsive: false })
      void contents.loadURL(this.options.errorUrl(effectiveUrl(state.url), 'This page stopped working.')).catch(() => undefined)
    })

    contents.on('login', (event, details, info, respond) => {
      event.preventDefault()
      this.options.onLogin(contents, details, info, respond)
    })

    contents.on('enter-html-full-screen', () => this.setFullscreen(true, state.id))
    contents.on('leave-html-full-screen', () => {
      if (this.fullscreenId === state.id) this.setFullscreen(false)
    })
    // Clicking and typing are the person going somewhere, so those loads aren't the page's own.
    contents.on('input-event', (_e, input) => {
      if (input.type === 'mouseDown' || input.type === 'keyDown') this.selfLoads.delete(contents)
    })

    // Web pages must never reach sc:// pages, which have extra privileges.
    contents.on('will-navigate', (event) => {
      if ((isInternal(event.url) && !mayOpenInternal(contents.getURL())) || isPreviewUrl(event.url)) return event.preventDefault()
      // In linked split view, the left side stays where it is and its links open on the right.
      const other = this.linkTarget(state.id)
      if (other && /^https?:/i.test(event.url) && /^https?:/i.test(contents.getURL())) {
        event.preventDefault()
        this.openLinked(other, event.url)
      }
    })
    contents.on('will-redirect', (event) => {
      if (isInternal(event.url) || isPreviewUrl(event.url)) event.preventDefault()
    })
    contents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame && isInternal(event.url)) event.preventDefault()
      // Only scTerra's own pages may show a preview, and the preview can't leave.
      else if (!event.isMainFrame && isPreviewUrl(event.url) && !isInternal(contents.getURL())) event.preventDefault()
      else guardPreviewFrames(event)
    })

    // Links with target=_blank and window.open land in a new tab next to their opener.
    contents.setWindowOpenHandler(({ url, disposition, features }) => {
      const opener = contents.getURL()
      const fromPage = /^(https?|chrome-extension):/i.test(opener)
      // Shift-clicking a link asks for a new window with no features, which a script's popup always sets.
      if (disposition === 'new-window' && !features && /^https?:/i.test(opener) && /^https?:/i.test(url) && this.options.onPreviewLink?.(url, contents.session, state.container ?? null)) {
        return { action: 'deny' }
      }
      // A link that would open a new tab from the left of a linked split opens on the right instead.
      const other = this.linkTarget(state.id)
      if (other && disposition === 'foreground-tab' && /^https?:/i.test(url)) {
        this.openLinked(other, url)
        return { action: 'deny' }
      }
      // Sign-in popups often start blank, and are sent on their way once they're open.
      const blank = url === '' || url === 'about:blank'
      // A file the page made itself (a statement, a picture), which only its own process can show. Chromium
      // refuses another site's.
      const made = isMade(url)
      // The pop-up blocker: a website opening windows with no click or key press behind it, as
      // pop-under ads do. The address bar offers what was stopped. Extensions and sc:// pages are trusted.
      const blockedSite = /^https?:/i.test(opener) && disposition !== 'background-tab' && !!this.options.popupsBlocked?.(opener)
      // A middle or Ctrl click means the page itself, whoever it belongs to.
      const advert = disposition !== 'background-tab' && !this.options.popupsAllowed?.(opener) && !!this.options.isAdvertWindow?.(url, opener)
      if (advert) this.options.onAdvertBlocked?.(contents, url)
      if (advert || blockedSite || (/^https?:/i.test(opener) && !this.pressedRecently(contents) && !this.options.popupsAllowed?.(opener))) {
        // A blank one is a script's window, given its address once open, and one the page made may be gone by then:
        // there's nothing to offer but the site's permission.
        this.offerPopup(state, blank || made ? 'about:blank' : url)
        return { action: 'deny' }
      }
      // Chromium itself stops a site from opening extension pages that aren't meant for it.
      // An installed site's own popups stay with it, while links out go to the full browser.
      const leavesApp = !!this.options.appOrigin && !blank && !(URL.canParse(url) && new URL(url).origin === this.options.appOrigin)
      if (fromPage && !leavesApp && disposition !== 'background-tab' && (blank || made || /^(https?|chrome-extension):/i.test(url))) {
        // The real window, rather than a fresh tab at the same address: sign-in popups report
        // back through window.opener, and have to be able to close themselves.
        // It's a tab of its own, and stays when the one that opened it is closed, sleeps or moves to another window.
        return { action: 'allow', outlivesOpener: true, createWindow: (options) => this.adoptPopup(url || 'about:blank', state, options) }
      }
      // Addresses like these have no `origin` to compare, as far as `URL` is concerned.
      const sameExtension = /^chrome-extension:/i.test(url) && /^chrome-extension:/i.test(opener) && URL.canParse(url) && URL.canParse(opener) && new URL(url).host === new URL(opener).host
      const allowed = /^https?:/i.test(url) || (made && fromPage) || (isInternal(url) && mayOpenInternal(opener)) || sameExtension
      if (allowed) this.create(url, { activate: disposition !== 'background-tab', afterId: this.afterOpened(state.id), container: state.container, openedFrom: state.id })
      else if (appScheme(url)) this.options.onAppLink(contents, url, opener)
      return { action: 'deny' }
    })
  }

  /**
   * A small picture of a tab's page for its hover card, taken as it's left so nothing is drawn
   * in the background. The open tab's is taken fresh.
   */
  async preview(id: TabId): Promise<string | null> {
    const tab = this.tabs.get(id)
    if (!tab) return null
    // The open tab's is taken fresh, and so is one whose picture didn't come out as it was left.
    if (tab.view && (id === this.activeId || this.split?.includes(id) || !this.previews.has(id))) await this.capturePreview(tab)
    return this.previews.get(id) ?? null
  }

  private async capturePreview(tab: Tab): Promise<void> {
    const contents = tab.view?.webContents
    if (!contents || contents.isDestroyed() || contents.isCrashed()) return
    const id = tab.state.id
    try {
      const image = await contents.capturePage()
      if (image.isEmpty() || !this.tabs.has(id)) return
      const small = image.resize({ width: PREVIEW_WIDTH, quality: 'good' })
      this.previews.delete(id)
      this.previews.set(id, `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`)
      // The oldest go first once there are many.
      for (const old of this.previews.keys()) {
        if (this.previews.size <= MAX_PREVIEWS) break
        this.previews.delete(old)
      }
    } catch {
      // A page closing mid-capture has nothing to show.
    }
  }

  /**
   * Closes tabs showing a page another tab here already shows, keeping the open one, a pinned one,
   * or else the one looked at last. New tab pages are left alone. Returns how many closed.
   */
  closeDuplicates(): number {
    const rank = (tab: Tab) => (tab.state.id === this.activeId || this.split?.includes(tab.state.id) ? 3e15 : tab.state.pinned ? 2e15 : tab.lastActiveAt)
    const kept = new Set<string>()
    const extra: TabId[] = []
    const tabs = this.visible.map((id) => this.tabs.get(id)!).toSorted((a, b) => rank(b) - rank(a))
    for (const tab of tabs) {
      if (isNewTabUrl(tab.state.url)) continue
      const page = effectiveUrl(tab.state.url).replace(/#.*$/, '')
      if (kept.has(page) && !tab.state.pinned) extra.push(tab.state.id)
      else kept.add(page)
    }
    for (const id of extra) this.close(id)
    return extra.length
  }

  /** Titles and addresses of these tabs, in their order, for copying as links. */
  linksOf(ids: TabId[] = this.visible): { title: string; url: string }[] {
    return this.visible
      .filter((id) => ids.includes(id))
      .flatMap((id) => {
        const { title, url } = this.tabs.get(id)!.state
        const address = effectiveUrl(url)
        return /^(https?|file):/i.test(address) ? [{ title: title || address, url: address }] : []
      })
  }

  /** Takes a tab out of this window, with its back and forward list, to go to another. */
  detach(id: TabId): SavedTab | null {
    const tab = this.tabs.get(id)
    if (!tab) return null
    const saved = { ...this.toSaved(tab), group: null, workspace: undefined }
    this.close(id, { remember: false })
    return saved
  }

  /** A tab from another window, opened here and shown. */
  adopt(saved: SavedTab): TabId {
    const tab = this.addTab(saved.url, { ...saved, workspace: this.workspaceId, group: null })
    this.activate(tab.state.id)
    return tab.state.id
  }

  /** A muted site's tabs stay muted wherever they go on it, and come back when they leave it, unless muted by hand. */
  private applySiteMute(tab: Tab, url: string): void {
    const contents = tab.view?.webContents
    if (!contents || contents.isDestroyed()) return
    const muted = this.options.siteMuted?.(url) ?? false
    if (muted && !tab.state.muted) {
      tab.mutedBySite = true
      tab.state.muted = true
      contents.setAudioMuted(true)
    } else if (!muted && tab.mutedBySite) {
      tab.mutedBySite = false
      tab.state.muted = false
      contents.setAudioMuted(false)
    }
  }

  /** After a site was muted or unmuted, its open tabs follow. */
  refreshSiteMutes(): void {
    for (const tab of this.tabs.values()) this.applySiteMute(tab, tab.state.url)
    this.emitChange()
  }

  private pressedRecently(contents: WebContents): boolean {
    return this.presses.get(contents)?.() ?? false
  }

  /** Notes a window a page wasn't let open, which the address bar offers. */
  private offerPopup(state: TabState, url: string): void {
    state.blockedPopups = [...(state.blockedPopups ?? []).filter((other) => other !== url), url].slice(-MAX_BLOCKED_POPUPS)
    this.emitChange()
  }

  /** The page that opened this tab a moment ago, while nobody has clicked or typed in the tab. */
  openedByPage(contents: WebContents): string | null {
    const by = this.tabs.get(this.tabIdFor(contents) ?? -1)?.openedBy
    return by && Date.now() - by.at < POPUP_SETTLES_MS && !this.options.popupsAllowed?.(by.url) ? by.url : null
  }

  /** A tab a page opened went on to an advert, as pop-ups do that start out blank. It closes, and the page's address bar offers it. */
  closeAdvert(contents: WebContents, url: string): void {
    const tab = this.tabs.get(this.tabIdFor(contents) ?? -1)
    if (!tab) return
    const { id } = tab.state
    const opener = tab.openedFrom === undefined ? undefined : this.tabs.get(tab.openedFrom)
    // Not from inside Chromium's own request for the page.
    setTimeout(() => {
      if (this.window.isDestroyed() || !this.tabs.has(id)) return
      if (opener && this.tabs.has(opener.state.id)) {
        this.offerPopup(opener.state, url)
        if (opener.view) this.options.onAdvertBlocked?.(opener.view.webContents, url)
        if (this.activeId === id) this.activate(opener.state.id)
      }
      this.close(id)
    }, 0)
  }

  /** Opens a pop-up the blocker stopped, as a tab beside the page that asked for it. */
  openBlockedPopup(id: TabId, url: string): void {
    const tab = this.tabs.get(id)
    if (!tab || !/^https?:/i.test(url)) return
    tab.state.blockedPopups = tab.state.blockedPopups?.filter((other) => other !== url)
    if (tab.state.blockedPopups?.length === 0) tab.state.blockedPopups = undefined
    this.create(url, { afterId: this.afterOpened(id), container: tab.state.container, openedFrom: id })
  }

  /** Forgets what the blocker stopped on a page, as when its site is allowed from now on. */
  clearBlockedPopups(id: TabId): void {
    const tab = this.tabs.get(id)
    if (!tab?.state.blockedPopups) return
    tab.state.blockedPopups = undefined
    this.emitChange()
  }

  private setFullscreen(fullscreen: boolean, id: TabId | null = null): void {
    if (this.fullscreen === fullscreen && this.fullscreenId === id) return
    this.fullscreenId = fullscreen ? id : null
    this.fullscreen = fullscreen
    this.options.onFullscreen(fullscreen)
    this.applyBounds()
  }

  private emitChange(): void {
    if (this.changeQueued) return
    this.changeQueued = true
    queueMicrotask(() => {
      this.changeQueued = false
      this.options.onChange(this.snapshot())
    })
  }
}
