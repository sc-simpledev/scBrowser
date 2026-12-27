export type TabId = number

export interface TabState {
  id: TabId
  url: string
  title: string
  /** A shorter title from "Tidy tab titles", shown in the tab with the real one on hover, until the page's title changes. */
  shortTitle?: string
  faviconUrl: string | null
  isLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** Unloaded to save memory; wakes when activated. */
  isSleeping: boolean
  zoomPercent: number
  /** Ads and trackers stopped on the current page. */
  blockedCount: number
  /** Keeps this tab's cookies and site data apart; null is the default store. */
  container: string | null
  /** Name of the group this tab is in. */
  group: string | null
  workspace: string
  /** Kept at the start of the tabs, as just an icon. */
  pinned: boolean
  /** Playing sound right now, whether or not it's muted. */
  audible: boolean
  muted: boolean
  /** Sound or video on the page is playing, or was and is paused. Null once the page moves on. */
  media?: 'playing' | 'paused' | null
  /** The playback speed set from Now playing, when it isn't 1. */
  mediaSpeed?: number
  /** When `media` last changed, so a player paused long ago stops being offered. */
  mediaAt?: number
  /** Pop-ups this page tried to open with no click or key press behind them, newest last. */
  blockedPopups?: string[]
  /** The page has stopped answering (Chromium's hang monitor), until it does again or is started again. */
  unresponsive?: boolean
}

/** A page may open a pop-up this long after a click or key press in it, as in Chromium. */
export const POPUP_GRACE_MS = 5000
/** Blocked pop-ups kept per page, to offer from the address bar. */
export const MAX_BLOCKED_POPUPS = 5

/** A separate set of tabs, such as work or study. */
export interface Workspace {
  id: string
  name: string
  /** Turns Focus Mode on while this workspace is open. */
  focus: boolean
  /** Switches to this workspace by itself at the start of these hours, and back at the end. */
  schedule?: WorkspaceSchedule | null
  /** Turns the VPN on while this workspace is open, and off again when leaving if it turned it on. */
  vpn?: boolean
}

export interface WorkspaceSchedule {
  /** Days of the week, 0 for Sunday. */
  days: number[]
  /** Local times as `HH:MM`. A `to` before `from` runs past midnight. */
  from: string
  to: string
}

export const DEFAULT_WORKSPACE_SCHEDULE: WorkspaceSchedule = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' }

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/

export const isWorkspaceSchedule = (value: unknown): value is WorkspaceSchedule => {
  const { days, from, to } = (value ?? {}) as WorkspaceSchedule
  return Array.isArray(days) && days.length <= 7 && days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) && typeof from === 'string' && HH_MM.test(from) && typeof to === 'string' && HH_MM.test(to) && from !== to
}

/** Whether a schedule covers this moment. Hours past midnight belong to the day they started on. */
export function workspaceScheduledNow(schedule: WorkspaceSchedule, now: Date): boolean {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const at = now.getHours() * 60 + now.getMinutes()
  const from = minutes(schedule.from)
  const to = minutes(schedule.to)
  if (from < to) return schedule.days.includes(now.getDay()) && at >= from && at < to
  if (at >= from) return schedule.days.includes(now.getDay())
  return at < to && schedule.days.includes((now.getDay() + 6) % 7)
}

/** `Mon–Fri, 09:00–17:00` */
export function workspaceScheduleLabel(schedule: WorkspaceSchedule): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const sorted = [1, 2, 3, 4, 5, 6, 0].filter((day) => schedule.days.includes(day))
  const days = sorted.length === 7 ? 'Every day' : sorted.join() === '1,2,3,4,5' ? 'Mon–Fri' : sorted.join() === '6,0' ? 'Weekends' : sorted.map((day) => names[day]).join(', ')
  return `${days}, ${schedule.from}–${schedule.to}`
}

/** A saved tab set that opens by itself at a time on some days, optionally in a workspace. */
export interface Routine {
  /** The tab set it opens. */
  setId: string
  /** Days of the week, 0 for Sunday. */
  days: number[]
  /** Local time as `HH:MM`. */
  time: string
  /** Switches here first; null for whichever workspace is open. */
  workspace: string | null
  /** The local day it last ran, `YYYY-MM-DD`, so it runs once a day. */
  lastRun: string | null
}

export const MAX_ROUTINES = 20
/** A routine missed while scTerra was closed still runs if it's opened within this long. */
export const ROUTINE_GRACE_MS = 3 * 60 * 60_000

export const isRoutine = (value: unknown): value is Routine => {
  const { setId, days, time, workspace, lastRun } = (value ?? {}) as Routine
  return typeof setId === 'string' && setId.length > 0 && setId.length <= 64 && Array.isArray(days) && days.length >= 1 && days.length <= 7 && days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) && typeof time === 'string' && HH_MM.test(time) && (workspace === null || (typeof workspace === 'string' && workspace.length <= 64)) && (lastRun === null || (typeof lastRun === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastRun)))
}

const localDayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** Whether a routine should run now: a day of its, its time reached today, not yet run today, and not too long ago. */
export function routineDue(routine: Routine, now: Date): boolean {
  if (!routine.days.includes(now.getDay()) || routine.lastRun === localDayKey(now)) return false
  const [hours, minutes] = routine.time.split(':').map(Number) as [number, number]
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes)
  const since = now.getTime() - at.getTime()
  return since >= 0 && since <= ROUTINE_GRACE_MS
}

/** The routine marked as run today. */
export const routineRan = (routine: Routine, now: Date): Routine => ({ ...routine, lastRun: localDayKey(now) })

/** "Mon–Fri at 09:00", in the words workspace hours use. */
export function routineLabel(routine: Pick<Routine, 'days' | 'time'>): string {
  return `${workspaceScheduleLabel({ days: routine.days, from: routine.time, to: routine.time }).replace(/, \d\d:\d\d–\d\d:\d\d$/, '')} at ${routine.time}`
}

export const DEFAULT_WORKSPACE: Workspace = { id: 'main', name: 'Personal', focus: false }

export interface TabsSnapshot {
  tabs: TabState[]
  activeId: TabId | null
  /** The two tabs shown side by side, if split view is on. */
  splitIds: TabId[]
  /** The left tab's share of split view's width. */
  splitRatio: number
  /** Links clicked on the left side of split view open on the right. */
  splitLinked: boolean
  /** How wide the open tab's developer tools are drawn, or 0 when they aren't showing. */
  devToolsWidth: number
  workspaces: Workspace[]
  activeWorkspace: string
}

/** Rectangle (in CSS pixels of the chrome UI) where the active page should be drawn. */
export interface PageRect {
  x: number
  y: number
  width: number
  height: number
}

/** The sidebar that hides, on its way in or out, or lying over the page: how far it reaches into the window. */
export interface SidebarSlide {
  edge: number
  /** Whether it goes over the page, rather than moving it along. */
  over: boolean
}

/** A Mac can't show part of a page's view, so there the sidebar always moves the page. */
export const canCoverPage = (platform: string): boolean => platform !== 'darwin'

/**
 * Where the page goes while the sidebar slides: `rect` is its place with the sidebar away. The page
 * keeps its size, so a heavy one isn't laid out again at every step, and `clip` is the part that shows.
 */
export function slidePage(rect: PageRect, slide: SidebarSlide | null, clips: boolean): { area: PageRect; clip: PageRect | null } {
  if (!slide) return { area: rect, clip: null }
  const right = rect.x + rect.width
  const edge = Math.min(Math.max(slide.edge, rect.x), right)
  const shown = { ...rect, x: edge, width: right - edge }
  if (!clips) return { area: shown, clip: null }
  return { area: slide.over ? rect : { ...rect, x: edge }, clip: shown }
}

/** The strip left between the two tabs in split view, where its divider sits. */
export const SPLIT_GAP = 6
/** The bar drawn by the browser UI above docked developer tools, holding their title and close button. */
export const DEVTOOLS_BAR = 36
export const SPLIT_RATIO = { min: 0.2, max: 0.8, standard: 0.5 }

export const clampSplitRatio = (ratio: number) => Math.min(SPLIT_RATIO.max, Math.max(SPLIT_RATIO.min, ratio))

/** How many pairs of sites keep the divider where it was last left. */
export const SPLIT_PAIRS_KEPT = 60

/** The divider's place for a pair of sites, left then right, from those saved; the other way round mirrors it. */
export function pairSplitRatio(saved: Record<string, number>, left: string, right: string): number | undefined {
  const same = saved[`${left} ${right}`]
  if (Number.isFinite(same)) return clampSplitRatio(same!)
  const mirrored = saved[`${right} ${left}`]
  return Number.isFinite(mirrored) ? clampSplitRatio(1 - mirrored!) : undefined
}

/** Keeps the divider's place for a pair of sites, newest last, dropping the oldest past the limit. */
export function withPairSplitRatio(saved: Record<string, number>, left: string, right: string, ratio: number): Record<string, number> {
  const { [`${left} ${right}`]: _same, [`${right} ${left}`]: _mirrored, ...others } = saved
  return Object.fromEntries([...Object.entries(others), [`${left} ${right}`, clampSplitRatio(ratio)] as const].slice(-SPLIT_PAIRS_KEPT))
}

/** How wide split view's left tab is, inside a page area this wide. */
export const splitLeftWidth = (width: number, ratio: number) => Math.floor((width - SPLIT_GAP) * ratio)

/** The bar on each side of split view, naming its tab. The two sides meet the window's edges, as one page does. */
export const SPLIT_BAR = 36

export interface SplitPane {
  /** The whole side, its bar included. */
  card: PageRect
  /** Where the page itself goes, under its bar. */
  page: PageRect
}

/** The width both sides share, inside a page area this wide. */
export const splitRoom = (width: number) => Math.max(0, width - SPLIT_GAP)

/** Both sides of split view, left then right, in the coordinates `area` is in. */
export function splitPanes(area: PageRect, ratio: number): [SplitPane, SplitPane] {
  const room = splitRoom(area.width)
  const leftWidth = Math.floor(room * ratio)
  const pane = (x: number, width: number): SplitPane => ({
    card: { x, y: area.y, width, height: area.height },
    page: { x, y: area.y + SPLIT_BAR, width, height: Math.max(0, area.height - SPLIT_BAR) }
  })
  return [pane(area.x, leftWidth), pane(area.x + leftWidth + SPLIT_GAP, room - leftWidth)]
}

/** A row in tab search, which covers every workspace. */
export interface TabSearchRow {
  id: TabId
  title: string
  url: string
  faviconUrl: string | null
  isLoading: boolean
  pinned: boolean
  audible: boolean
  muted: boolean
  /** Null for tabs in the open workspace of this window; otherwise where the tab is, like "Work" or "Window 2 · Work". */
  workspaceName: string | null
  lastActiveAt: number
}

/** Where a tab's page has the words searched for, from Tab search's look inside pages. */
export interface TabTextMatch {
  id: TabId
  /** The words around the first match, cut to a line. */
  before: string
  match: string
  after: string
  /** How many times the page has them, up to 99. */
  count: number
}

/** Tab search only looks inside pages for this much typed, so a letter or two doesn't read every tab. */
export const MIN_TAB_TEXT_QUERY = 3
export const MAX_TAB_TEXT_QUERY = 200

/** Tabs holding every word of the query, most recently used first when there's nothing to go on. */
/** Quiet colours a tab group can take, shown as a dot by its name and on the line down its tabs. Never the accent. */
export const TAB_GROUP_COLOURS = ['blue', 'green', 'yellow', 'red', 'purple', 'grey'] as const
export type TabGroupColour = (typeof TAB_GROUP_COLOURS)[number]
export const TAB_GROUP_COLOUR_NAMES: Record<TabGroupColour, string> = { blue: 'Blue', green: 'Green', yellow: 'Yellow', red: 'Red', purple: 'Purple', grey: 'Grey' }
export const isTabGroupColour = (v: unknown): v is TabGroupColour => typeof v === 'string' && (TAB_GROUP_COLOURS as readonly string[]).includes(v)

/** A tab that isn't open any more but can come back from tab search: closed, archived or snoozed. */
export interface PutAwayTab {
  /** `closed:<n>` (the closed tab's own number), `archived:<id>` or `snoozed:<id>`. */
  key: string
  kind: 'closed' | 'archived' | 'snoozed'
  title: string
  url: string
}

/** How many closed, archived and snoozed tabs tab search lists under the open ones. */
export const PUT_AWAY_LIMIT = 6

/** Closed, archived and snoozed tabs with every typed word in their title or address; none until something is typed. */
export function matchPutAway(query: string, rows: readonly PutAwayTab[]): PutAwayTab[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return rows.filter((row) => words.every((word) => `${row.title} ${row.url}`.toLowerCase().includes(word))).slice(0, PUT_AWAY_LIMIT)
}

export function matchTabs(query: string, rows: TabSearchRow[]): TabSearchRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = rows.filter((row) => {
    const text = `${row.title} ${row.url} ${row.workspaceName ?? ''}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
  return found.toSorted((a, b) => b.lastActiveAt - a.lastActiveAt)
}

export interface CleanupInput {
  id: TabId
  url: string
  title: string
  lastActiveAt: number
}

export interface CleanupRow {
  id: TabId
  title: string
  url: string
  reason: string
}

const DAY_MS = 86_400_000
export const STALE_TAB_DAYS = 7

/** Tabs that are safe to suggest closing without asking any AI. The open tab is never offered. */
export function suggestCleanup(tabs: CleanupInput[], activeId: TabId | null, now = Date.now()): CleanupRow[] {
  const newest = new Map<string, CleanupInput>()
  for (const tab of tabs) {
    const kept = newest.get(tab.url)
    if (!kept || tab.id === activeId || (kept.id !== activeId && tab.lastActiveAt > kept.lastActiveAt)) newest.set(tab.url, tab)
  }
  return tabs.flatMap((tab) => {
    if (tab.id === activeId) return []
    const row = { id: tab.id, title: tab.title || tab.url, url: tab.url }
    if (newest.get(tab.url)?.id !== tab.id) return [{ ...row, reason: 'Open twice' }]
    const days = Math.floor((now - tab.lastActiveAt) / DAY_MS)
    return days >= STALE_TAB_DAYS ? [{ ...row, reason: `Not opened for ${days} days` }] : []
  })
}

/** Playback speeds offered from Now playing. */
export const MEDIA_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const

/**
 * Which tab Now playing should show: one playing that isn't on screen, else the one paused most
 * recently, if that was in the last half hour, else none. Tabs on screen are already in reach.
 */
export function nowPlayingTab<T extends Pick<TabState, 'id' | 'media' | 'mediaAt'>>(tabs: readonly T[], onScreen: readonly TabId[], now = Date.now()): T | null {
  const away = mediaTabs(tabs, now).filter((tab) => !onScreen.includes(tab.id))
  return away.find((tab) => tab.media === 'playing') ?? away.toSorted((a, b) => (a.mediaAt ?? 0) - (b.mediaAt ?? 0)).at(-1) ?? null
}

/** Every tab that's playing, or was paused in the last half hour, in the order given. */
export const mediaTabs = <T extends Pick<TabState, 'media' | 'mediaAt'>>(tabs: readonly T[], now = Date.now()): T[] =>
  tabs.filter((tab) => tab.media === 'playing' || (tab.media === 'paused' && now - (tab.mediaAt ?? now) < PAUSED_SHOWN_MS))

/** A tab with sound or video, for Now playing on the new tab. */
export interface MediaRow {
  id: TabId
  title: string
  url: string
  icon: string | null
  playing: boolean
  muted: boolean
  speed: number
  at: number
}

/** The one to show while the others are folded away: playing before paused, then the one that changed last. */
export const frontMedia = (rows: readonly MediaRow[]): MediaRow | null => rows.toSorted((a, b) => Number(b.playing) - Number(a.playing) || b.at - a.at)[0] ?? null

/** A paused player stays in Now playing this long, then leaves it until it plays again. */
export const PAUSED_SHOWN_MS = 30 * 60_000

/** One page as a Markdown link, `[Title](address)`, with what would break the link escaped. */
export function markdownLink(title: string, url: string): string {
  const text = title.replace(/\s+/g, ' ').trim().replace(/([\\[\]])/g, '\\$1') || url
  // Brackets would end a Markdown link early, and encodeURIComponent leaves them be.
  return `[${text}](${url.replace(/[ ()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)})`
}

/** Tabs' links to paste elsewhere: one address as it is, more as a Markdown list of titled links. */
export function linksMarkdown(links: readonly { title: string; url: string }[]): string {
  if (links.length === 1) return links[0]!.url
  return links.map((link) => `- ${markdownLink(link.title, link.url)}`).join('\n')
}

/** Sites with this many ungrouped tabs or more get a group of their own from Group by site. */
export const SITE_GROUP_MIN = 3

/**
 * Group by site, worked out on this computer: every site with `min` or more tabs that aren't
 * pinned or already in a group, named after the site (without "www."), most tabs first. Groups
 * the person made are left as they are.
 */
export function siteGroups(tabs: readonly { id: number; url: string; pinned: boolean; group: string | null }[], min = SITE_GROUP_MIN): { name: string; ids: number[] }[] {
  const bySite = new Map<string, number[]>()
  for (const tab of tabs) {
    if (tab.pinned || tab.group || !/^https?:\/\//i.test(tab.url) || !URL.canParse(tab.url)) continue
    const site = new URL(tab.url).hostname.replace(/^www\./, '')
    if (!site) continue
    bySite.set(site, [...(bySite.get(site) ?? []), tab.id])
  }
  return [...bySite]
    .filter(([, ids]) => ids.length >= min)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([name, ids]) => ({ name, ids }))
}
