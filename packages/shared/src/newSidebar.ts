import { isHalfRead, type ReadingItem } from './readingList'
import type { TabState } from './tabs'

/** The flag on sc://flags that brings in the new sidebar. */
export const NEW_SIDEBAR_FLAG = 'new-sidebar'
/** The same for tabs across the top. Only one of the two is on at a time. */
export const NEW_TOPBAR_FLAG = 'new-topbar'

/** Turning either of these on turns the other off, and puts tabs where it draws them. */
export const TAB_LAYOUT_FLAGS: Record<string, 'horizontal' | 'vertical'> = { [NEW_SIDEBAR_FLAG]: 'vertical', [NEW_TOPBAR_FLAG]: 'horizontal' }

/** The flags once `id` is switched, for whoever shows them. */
export function switchFlag(flags: readonly string[], id: string, on: boolean): string[] {
  const rival = on && Object.hasOwn(TAB_LAYOUT_FLAGS, id) ? Object.keys(TAB_LAYOUT_FLAGS).filter((other) => other !== id) : []
  const others = flags.filter((flag) => flag !== id && !rival.includes(flag))
  return on ? [...others, id] : others
}

/** The lists the new sidebar and topbar open without leaving the page. */
export const LIST_VIEWS = ['today', 'bookmarks', 'reading', 'history', 'chats'] as const
export type ListView = (typeof LIST_VIEWS)[number]
export const isListView = (value: unknown): value is ListView => (LIST_VIEWS as readonly unknown[]).includes(value)

/** What the new sidebar's Today shows, each list short enough to take in at a glance. */
export interface SidebarToday {
  /** Saved to read later and not read yet, what's been started first. */
  reading: ReadingItem[]
  /** Snoozed tabs, soonest first. */
  comingBack: { key: string; title: string; url: string; wakeAt: number; wakeHost: string | null }[]
  /** Closed lately, newest first. */
  closed: { key: string; title: string; url: string }[]
}

export const TODAY_LIMITS = { reading: 3, comingBack: 3, closed: 5 } as const

/** The unread pages worth offering: those started and not finished, then the newest. */
export function nextToRead(items: readonly ReadingItem[], limit: number): ReadingItem[] {
  const unread = items.filter((item) => item.readAt === null || isHalfRead(item))
  return [...unread.filter(isHalfRead), ...unread.filter((item) => !isHalfRead(item))].slice(0, limit)
}

export interface TabRun<T> {
  /** The group these tabs share, or null for tabs in none. */
  group: string | null
  tabs: { tab: T; index: number }[]
}

/** Tabs that aren't pinned, in their own order, as runs: each group's together, and what lies between them. `index` counts the pinned ones too. */
export function tabRuns<T extends Pick<TabState, 'pinned' | 'group'>>(tabs: readonly T[]): TabRun<T>[] {
  const runs: TabRun<T>[] = []
  tabs.forEach((tab, index) => {
    if (tab.pinned) return
    const last = runs.at(-1)
    if (last && last.group === tab.group) last.tabs.push({ tab, index })
    else runs.push({ group: tab.group, tabs: [{ tab, index }] })
  })
  return runs
}

/** How far two fingers go across the sidebar, in pixels, before it moves to the next workspace. */
const SWIPE_DISTANCE = 70
/** A pause this long ends a swipe, so what follows is a new one. */
const SWIPE_PAUSE_MS = 180

export interface Swipe {
  moved: number
  at: number
  /** It has done its work, and what's still coming is only the fingers' momentum. */
  spent: boolean
}

export const NO_SWIPE: Swipe = { moved: 0, at: -Infinity, spent: false }

/**
 * Takes one step of a two-finger swipe across the sidebar. `step` is 1 for the next workspace and -1
 * for the one before, once for each swipe however long it goes on. Scrolling up and down never counts.
 */
export function swiped(swipe: Swipe, deltaX: number, deltaY: number, now: number): { swipe: Swipe; step: -1 | 0 | 1 } {
  const going = now - swipe.at < SWIPE_PAUSE_MS ? swipe : { ...NO_SWIPE, at: now }
  if (Math.abs(deltaX) <= Math.abs(deltaY) || deltaX === 0) return { swipe: { ...going, at: going.spent ? now : going.at }, step: 0 }
  if (going.spent) return { swipe: { ...going, at: now }, step: 0 }
  // Turned round part way, it starts again.
  const moved = Math.sign(going.moved) === -Math.sign(deltaX) ? deltaX : going.moved + deltaX
  if (Math.abs(moved) < SWIPE_DISTANCE) return { swipe: { moved, at: now, spent: false }, step: 0 }
  return { swipe: { moved: 0, at: now, spent: true }, step: moved > 0 ? 1 : -1 }
}

const DAY_MS = 86_400_000
const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** When something was or will be, in as few words as say it: a time today, a day this week, or a date. */
export function shortWhen(time: number, now: number = Date.now(), locale?: string): string {
  const days = Math.round((startOfDay(time) - startOfDay(now)) / DAY_MS)
  const clock = new Date(time).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  if (days === 0) return clock
  if (days === -1) return 'Yesterday'
  if (days === 1) return `Tomorrow, ${clock}`
  if (Math.abs(days) < 7) return new Date(time).toLocaleDateString(locale, { weekday: 'long' })
  return new Date(time).toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(new Date(time).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}
