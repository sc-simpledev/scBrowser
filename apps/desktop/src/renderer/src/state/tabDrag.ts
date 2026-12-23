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

export const useTabDrag = create<TabDrag>(() => ({ id: null, picture: null }))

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
  useTabDrag.setState({ id, picture: null })
  watchForEnd()
  const { activeId, splitIds, tabs } = useTabs.getState()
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

export function endTabDrag(): void {
  stopWatching?.()
  const hadPicture = useTabDrag.getState().picture !== null
  useTabDrag.setState({ id: null, picture: null })
  if (hadPicture) void window.scb.invoke('layout:resizing', false)
}
