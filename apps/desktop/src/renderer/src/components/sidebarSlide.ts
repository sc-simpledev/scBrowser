import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { SidebarSlide } from '@scbrowser/shared'

/** Pages are placed by the main process, a frame or two behind what's drawn here. */
const LEAD_MS = 32
/** The strip left at the window's edge, in pixels, which the page starts after. */
const EDGE = 6

/** Gentle at the end. Softer than `--sc-ease-out`, as a whole sidebar moving half its way in one frame reads as a jump. */
export const slideEase = (t: number): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3

/** How far out the sidebar is, from 0 to 1, `elapsed` ms after it set off from `from` towards `to`. */
export const slideAt = (from: number, to: number, elapsed: number, duration: number): number => (duration <= 0 ? to : from + (to - from) * slideEase(elapsed / duration))

/** A CSS time in milliseconds. The build writes the tokens' `200ms` as `.2s`. */
export function cssTime(value: string): number {
  const amount = Number.parseFloat(value)
  if (!Number.isFinite(amount)) return 0
  return /\ds\s*$/i.test(value) ? amount * 1000 : amount
}

/** A quarter longer than the longest motion token, for the distance. From the token, so it's 0 with the system's reduced motion and in Performance Mode. */
const slideDuration = () => 1.25 * cssTime(getComputedStyle(document.documentElement).getPropertyValue('--sc-duration-slow'))

/** Moves what the browser draws round the pages, such as split view's bars, by as much as the pages. */
function shiftPages(edge: number): void {
  const { style } = document.documentElement
  if (edge > EDGE) style.setProperty('--sc-page-shift', `${edge - EDGE}px`)
  else style.removeProperty('--sc-page-shift')
}

/**
 * The sidebar that hides sliding in and out. While it moves, and all the time it's out when it goes
 * over the page, it's drawn over the page's place and the main process is told how far it reaches
 * (`layout:sidebar-slide`), so the page is moved along, or cut off, right at its edge.
 *
 * `away`: not drawn at all. `moving`: over the page's place. `out`: in the row beside the page, or over it.
 */
export function useSidebarSlide(shown: boolean, hides: boolean, over: boolean, ready: boolean): { phase: 'away' | 'moving' | 'out'; aside: RefObject<HTMLElement | null> } {
  const aside = useRef<HTMLElement>(null)
  const [phase, setPhase] = useState<'away' | 'moving' | 'out'>(shown ? 'out' : 'away')
  /** 0 with the sidebar away, 1 with it out. */
  const progress = useRef(shown ? 1 : 0)
  const frame = useRef(0)
  /** Whether the settings had come by the last look: hidden from the start, it's gone at once rather than sliding away as the window opens. */
  const wasReady = useRef(ready)
  const told = useRef<SidebarSlide | null | undefined>(undefined)

  const tell = useCallback((slide: SidebarSlide | null) => {
    const last = told.current
    if (last !== undefined && last?.edge === slide?.edge && last?.over === slide?.over) return
    told.current = slide
    void window.scb.invoke('layout:sidebar-slide', slide)
  }, [])
  const draw = () => {
    const element = aside.current
    if (element) element.style.transform = progress.current >= 1 ? '' : `translateX(${(progress.current - 1) * element.offsetWidth}px)`
  }

  // One left over from a sidebar that's gone, or a page that was reloaded, would leave the page cut off.
  useEffect(() => {
    tell(null)
    return () => {
      cancelAnimationFrame(frame.current)
      // Gone half way, as when the tabs move to the top, it would leave split view's bars beside their pages.
      shiftPages(0)
      void window.scb.invoke('layout:sidebar-slide', null)
    }
  }, [tell])

  useLayoutEffect(() => {
    const to = shown ? 1 : 0
    if (!hides) {
      progress.current = 1
      setPhase('out')
      return
    }
    // Already there, as when it's sent back before its first frame; or hidden from the start.
    if (progress.current === to || !wasReady.current) {
      progress.current = to
      setPhase(shown ? 'out' : 'away')
      return
    }
    // Beside the page, it's about to leave the row: the page is held where it is as its place widens.
    if (to === 0 && progress.current === 1) tell({ edge: aside.current?.offsetWidth ?? 0, over })
    setPhase('moving')
    const from = progress.current
    // Turned round half way, it has less far to go.
    const duration = slideDuration() * Math.abs(to - from)
    let start: number | null = null
    const step = (now: number) => {
      start ??= now
      const elapsed = now - start
      progress.current = elapsed >= duration ? to : slideAt(from, to, elapsed, duration)
      draw()
      const width = aside.current?.offsetWidth ?? 0
      // Going away, the page follows from a little ahead, so the bare frame never shows between them.
      const reach = to === 0 ? slideAt(from, to, elapsed + LEAD_MS, duration) : progress.current
      const edge = Math.round(width * reach)
      tell({ edge, over })
      if (!over) shiftPages(edge)
      if (progress.current === to) setPhase(to === 1 ? 'out' : 'away')
      else frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, hides])

  useEffect(() => {
    wasReady.current = ready
  }, [ready])

  // Settled beside the page or gone, the page's place says it all.
  useLayoutEffect(() => {
    if (phase !== 'moving') shiftPages(0)
  }, [phase])

  // Drawn first where it has got to, so it never flashes up at its full width.
  useLayoutEffect(draw, [phase])

  useLayoutEffect(() => {
    if (phase === 'moving') return
    const element = aside.current
    if (phase === 'out' && hides && over && element) {
      // It can still change width while it's out: dragged, or folded to a rail.
      const observer = new ResizeObserver(() => tell({ edge: element.offsetWidth, over: true }))
      observer.observe(element)
      return () => observer.disconnect()
    }
    // Two frames on, once the page's new place has been told (PageSlot).
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => tell(null))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [phase, hides, over, tell])

  return { phase, aside }
}
