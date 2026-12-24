import { create } from 'zustand'
import { useTabs } from './tabs'

interface TabDrag {
  /** The tab being dragged, from either tab layout. */
  id: number | null
  /**
   * A picture of the page in view. While a tab is dragged the real page is taken away, as a native
   * view would swallow the drag, and this stands in for it so a drop on the page can open split view.
   */
  picture: string | null
  /** The tab it's being held on the middle of, to go in a group with once let go. */
  onto: number | null
}

/** The tab that was open before the last press on another one. Pressing a tab opens it, so by the time it's dragged it's the one in view. */
let before: number | null = null

/** A tab is pressed, and may be about to be dragged. */
export function pressTab(id: number): void {
  const { activeId, splitIds } = useTabs.getState()
  before = activeId === id || splitIds.length > 0 ? null : activeId
}

/** What the dragged tab would go beside, if that's not simply the tab in view. */
export const besideTab = (id: number): number | null => (useTabs.getState().activeId === id ? before : null)

export const useTabDrag = create<TabDrag>(() => ({ id: null, picture: null, onto: null }))

/** Moves with no button held that mean the drag is over. One alone can be made up, as the page is taken away. */
const RELEASED_MOVES = 3
let stopWatching: (() => void) | null = null

/**
 * A dragged tab whose place is drawn anew part way, as when it goes into a group's card, never hears
 * that the drag ended, and the page would stay away. So the window listens too: for the drop, and for
 * the pointer moving about again, which it doesn't while something is dragged.
 */
function watchForEnd(): void {
  stopWatching?.()
  let moves = 0
  const moved = (event: MouseEvent) => {
    if (event.buttons !== 0) moves = 0
    else if (++moves >= RELEASED_MOVES) endTabDrag()
  }
  window.addEventListener('drop', endTabDrag)
  window.addEventListener('mousemove', moved)
  stopWatching = () => {
    window.removeEventListener('drop', endTabDrag)
    window.removeEventListener('mousemove', moved)
    stopWatching = null
  }
}

export async function startTabDrag(id: number): Promise<void> {
  useTabDrag.setState({ id, picture: null, onto: null })
  watchForEnd()
  const { activeId, splitIds, tabs } = useTabs.getState()
  const index = tabs.findIndex((tab) => tab.id === id)
  origin = index === -1 ? null : { id, index, group: tabs[index]!.group }
  // Only a tab other than the one in view can go beside it, and only when there's no split already.
  if ((id === activeId && !tabs.some((tab) => tab.id === besideTab(id))) || splitIds.length > 0 || tabs.length < 2) return
  const picture = await window.scb.invoke('tabs:capture')
  if (!picture || useTabDrag.getState().id !== id) return
  useTabDrag.setState({ picture })
  // Draw the picture first, then take the page away, so nothing flickers.
  requestAnimationFrame(() => {
    if (useTabDrag.getState().picture === picture) void window.scb.invoke('layout:resizing', true)
  })
}

/** A tab passed over on the way somewhere isn't one to be grouped with, so it has to be held there a moment. */
const HOLD_MS = 160
let holding: { on: number; timer: ReturnType<typeof setTimeout> } | null = null

/** The dragged tab is on the middle of this one, or of none. */
export function holdOnto(on: number | null): void {
  if (on !== null && (holding?.on === on || useTabDrag.getState().onto === on)) return
  if (holding) clearTimeout(holding.timer)
  holding = null
  if (useTabDrag.getState().onto !== null) useTabDrag.setState({ onto: null })
  if (on === null) return
  // A timer rather than the next move, as a pointer that stops still sends no more of them.
  holding = {
    on,
    timer: setTimeout(() => {
      holding = null
      if (useTabDrag.getState().id !== null) useTabDrag.setState({ onto: on })
    }, HOLD_MS)
  }
}

/** The dragged tab has left this one. The next one is told of it first, so what's held there stays. */
export function letGoOf(tab: number): void {
  if (holding?.on === tab || useTabDrag.getState().onto === tab) holdOnto(null)
}

/** Where the dragged tab was, as passing over others on its way moves it among them. */
let origin: { id: number; index: number; group: string | null } | null = null

/** Dropped somewhere that keeps a copy, such as the bookmarks, the tab goes back to where it was. */
export function putTabBack(): void {
  if (!origin) return
  const { id, index, group } = origin
  const { tabs } = useTabs.getState()
  const at = tabs.findIndex((tab) => tab.id === id)
  if (at === -1 || (at === index && tabs[at]!.group === group)) return
  void window.scb.invoke('tabs:move', id, index).then(() => {
    if (useTabs.getState().tabs.find((tab) => tab.id === id)?.group !== group) void window.scb.invoke('tabs:set-group', id, group)
  })
}

export function endTabDrag(): void {
  stopWatching?.()
  holdOnto(null)
  const hadPicture = useTabDrag.getState().picture !== null
  useTabDrag.setState({ id: null, picture: null, onto: null })
  if (hadPicture) void window.scb.invoke('layout:resizing', false)
}
