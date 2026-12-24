import { useEffect, useState, type DragEvent } from 'react'
import type { TabState } from '@scbrowser/shared'
import { endTabDrag, useTabDrag } from './tabDrag'
import { useTabs } from './tabs'

/**
 * A place to drop a tab on, and whether one is over it, for it to say so. It says yes as the tab comes
 * in as well as while it moves: a pointer that stops the moment it arrives moves no more, and the drop
 * would be turned away. The drag is ended by hand, as a tab that leaves its place takes the end of the
 * drag with it, and the page would stay away.
 */
export function useTabDrop(act: (tab: TabState) => void) {
  const [over, setOver] = useState(false)
  const dragging = useTabDrag((s) => s.id !== null)
  useEffect(() => {
    if (!dragging) setOver(false)
  }, [dragging])
  const take = (e: DragEvent) => {
    if (useTabDrag.getState().id === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setOver(true)
  }
  return {
    over: over && dragging,
    dragging,
    drops: {
      onDragEnter: take,
      onDragOver: take,
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e: DragEvent) => {
        const { id } = useTabDrag.getState()
        const tab = useTabs.getState().tabs.find((one) => one.id === id)
        if (!tab) return
        e.preventDefault()
        act(tab)
        endTabDrag()
      }
    }
  }
}
