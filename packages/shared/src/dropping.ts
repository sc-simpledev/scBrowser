import type { BarItem } from './library'
import type { TabState } from './tabs'
import { isJavascriptUrl } from './url'

/** Scripts kept as bookmarks carry their whole code in their address, so they run long. */
export const MAX_BOOKMARK_URL = 65_536
export const MAX_BOOKMARK_TITLE = 1024

export interface DroppedLink {
  url: string
  title: string
}

/** What was let go of over the bookmarks: one of them, or a link from a page or a tab. */
export type BookmarkDrop = BarItem | ({ kind: 'link' } & DroppedLink)

/** Where it was let go: last in a folder (null is the bar), beside something, or on another bookmark, which puts the two in a folder. */
export type BookmarkPlace = { at: 'end'; folder: number | null } | { at: 'before' | 'after'; item: BarItem } | { at: 'on'; bookmark: number }

export const canBookmark = (url: string) => url.length <= MAX_BOOKMARK_URL && (/^(https?|file):/i.test(url) || /^sc:\/\/(?!newtab)/i.test(url) || isJavascriptUrl(url))

/** `javascript: code` is a script too, but typed that way it reads as a search. */
const tidyScript = (url: string) => (/^javascript:/i.test(url) ? `javascript:${url.slice('javascript:'.length).replace(/^(\s|%20)+/, '')}` : url)

/**
 * The link in what's being dragged, or null when there isn't one worth keeping. `list` and `plain`
 * are its text/uri-list and text/plain; `anchor` is the link in its HTML. A page's script buttons come
 * with "about:blank#blocked" as their address, so theirs is read from the other two.
 */
export function droppedLink({ list, plain, anchor }: { list: string; plain: string; anchor: DroppedLink | null }): DroppedLink | null {
  const listed = list.split(/\r?\n/).find((line) => line.trim() && !line.startsWith('#'))?.trim() ?? ''
  const words = plain.trim()
  const url = [listed, anchor?.url.trim() ?? '', words].map(tidyScript).find(canBookmark)
  if (!url) return null
  const named = anchor?.title.replace(/\s+/g, ' ').trim()
  const title = named && named !== url ? named : isJavascriptUrl(url) ? 'Script' : url
  return { url, title: title.slice(0, MAX_BOOKMARK_TITLE) }
}

const isBarItem = (value: unknown): value is BarItem => {
  const v = value as Partial<BarItem> | null
  return !!v && (v.kind === 'bookmark' || v.kind === 'group') && Number.isInteger(v.id)
}

export function isBookmarkDrop(value: unknown): value is BookmarkDrop {
  const v = value as { kind?: unknown; url?: unknown; title?: unknown } | null
  if (!v || typeof v !== 'object') return false
  if (v.kind !== 'link') return isBarItem(v)
  return typeof v.url === 'string' && canBookmark(v.url) && typeof v.title === 'string' && v.title.length <= MAX_BOOKMARK_TITLE
}

export function isBookmarkPlace(value: unknown): value is BookmarkPlace {
  const v = value as { at?: unknown; folder?: unknown; item?: unknown; bookmark?: unknown } | null
  if (!v || typeof v !== 'object') return false
  if (v.at === 'end') return v.folder === null || Number.isInteger(v.folder)
  if (v.at === 'on') return Number.isInteger(v.bookmark)
  return (v.at === 'before' || v.at === 'after') && isBarItem(v.item)
}

/** How far in from each end of a tab or bookmark its middle starts, where a drop lands on it rather than beside it. */
export const DROP_EDGE = 0.25

/**
 * Where on something `along` (0 to 1, across it) is. A folder takes anything on its middle; a bookmark
 * takes only another bookmark, so adding a link beside one never makes a folder by accident.
 */
export function dropSpot(moved: 'bookmark' | 'group' | 'link', over: 'bookmark' | 'group', along: number): 'before' | 'on' | 'after' {
  if (over === 'group' || moved === 'bookmark') {
    if (along > DROP_EDGE && along < 1 - DROP_EDGE) return 'on'
  }
  return along < 0.5 ? 'before' : 'after'
}

/** Whether dropping one tab on the other would put them together: not already in one group, and neither pinned. */
export const canGroupTabs = (dragged: TabState | undefined, over: TabState): boolean =>
  !!dragged && dragged.id !== over.id && !dragged.pinned && !over.pinned && (over.group === null || dragged.group !== over.group)

/**
 * What a tab held over another does. In the middle of one it could be grouped with, it waits to be let
 * go; past that, on the far side from where it came, it takes the other's place.
 */
export function tabDragStep(groups: boolean, from: number, to: number, along: number): 'group' | 'move' | null {
  if (groups && along > DROP_EDGE && along < 1 - DROP_EDGE) return 'group'
  if (from < to && along > (groups ? 1 - DROP_EDGE : 0.5)) return 'move'
  if (from > to && along < (groups ? DROP_EDGE : 0.5)) return 'move'
  return null
}
