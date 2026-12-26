import { useEffect, type RefObject } from 'react'

/** With more tabs across the top than fit, the row scrolls, and keeps the open one in view. */
export function useOpenTabInView(list: RefObject<HTMLElement | null>, activeId: number | null, count: number): void {
  useEffect(() => {
    // A frame later, once new tabs have taken their room and the others have shrunk.
    const frame = requestAnimationFrame(() => {
      const row = list.current
      const tab = row?.querySelector<HTMLElement>(`[data-tab-id="${activeId}"]`)
      if (!row || !tab) return
      // Past the open tab's flares, which stick out either side of it.
      const left = tab.offsetLeft - 12
      const right = tab.offsetLeft + tab.offsetWidth + 12 - row.clientWidth
      if (row.scrollLeft > left) row.scrollLeft = left
      else if (row.scrollLeft < right) row.scrollLeft = right
    })
    return () => cancelAnimationFrame(frame)
  }, [list, activeId, count])
}
