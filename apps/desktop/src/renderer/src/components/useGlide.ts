import { useLayoutEffect, useRef, type RefObject } from 'react'
import { cssTime } from './sidebarSlide'

/** More new rows than this at once aren't a tab opening but another workspace, or tabs brought back. */
const FEW = 3
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

/** From the motion token, so nothing moves with the system's reduced motion or in Performance Mode. */
export const glideTime = () => cssTime(getComputedStyle(document.documentElement).getPropertyValue('--sc-duration-slow'))

/**
 * Rows marked `data-row` go to their new places rather than jumping there when `order` changes: one
 * closed lets those below it up, and one opened fades in. `still` holds them, as while a tab is
 * dragged, when a row on the move would slip from under the pointer and be passed again. `across` is
 * for tabs along the top.
 */
export function useGlide(list: RefObject<HTMLElement | null>, order: string, still: boolean, across = false): void {
  const places = useRef<Map<string, number> | null>(null)
  useLayoutEffect(() => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
    const before = places.current
    // Where a row lies, whatever it's in the middle of doing: a transform doesn't change this.
    const now = new Map(rows.map((row) => [row.dataset.row!, across ? row.offsetLeft : row.offsetTop]))
    places.current = now
    const duration = glideTime()
    if (!before || still || duration === 0) return
    const moved = (by: number) => `translate${across ? 'X' : 'Y'}(${by}px)`
    const opened = rows.filter((row) => !before.has(row.dataset.row!))
    for (const row of rows) {
      const from = before.get(row.dataset.row!)
      const by = from === undefined ? 0 : from - now.get(row.dataset.row!)!
      if (by !== 0) row.animate([{ transform: moved(by) }, { transform: 'none' }], { duration, easing: EASE })
      else if (from === undefined && opened.length <= FEW) row.animate([{ opacity: 0, transform: moved(-6) }, { opacity: 1, transform: 'none' }], { duration, easing: EASE })
    }
  }, [list, order, still, across])
}

/** Another workspace's tabs come in from the side it lies on. */
export function useSlideBetween(list: RefObject<HTMLElement | null>, at: number): void {
  const last = useRef(at)
  useLayoutEffect(() => {
    const by = Math.sign(at - last.current)
    last.current = at
    const duration = glideTime()
    if (by === 0 || duration === 0) return
    list.current?.animate([{ opacity: 0, transform: `translateX(${by * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: duration * 1.25, easing: EASE })
  }, [list, at])
}
