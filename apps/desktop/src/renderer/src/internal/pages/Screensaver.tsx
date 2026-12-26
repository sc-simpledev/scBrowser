import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { cx } from '@scbrowser/ui'
import type { NewTabConfig } from '@scbrowser/shared'
import { clockTime, useNow } from './newTabClock'

/** How long the pointer and the way out stay after it last moved. */
const POINTER_MS = 2500
/** Less than this is the page moving under a still pointer, as it does while the window grows. */
const POINTER_SLACK = 4
/** Keys held as it starts, such as the Enter that chose it, don't end it. */
const SETTLE_MS = 400
/** One step of the clock's drift; it goes at most four of them any way. */
const DRIFT_PX = 2

/**
 * Whether the new tab is a screensaver just now (sc://flags, Screensaver). The command palette asks for
 * it. It fills the screen the way a video does, so Escape, switching tabs and closing the window all end it.
 */
export function useScreensaver(): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const start = (asked: Event) => {
      // Says it was heard, or it's asked again.
      asked.preventDefault()
      setOn(true)
      document.documentElement.requestFullscreen().catch(() => setOn(false))
    }
    const changed = () => !document.fullscreenElement && setOn(false)
    window.addEventListener('scb-screensaver', start)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      window.removeEventListener('scb-screensaver', start)
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [])
  return on
}

/** What's over the background: the time, if it's wanted, and the way out for a moment once the pointer moves. */
export function Screensaver({ config, clock }: { config: NewTabConfig; clock: boolean }) {
  const now = useNow(config.clockSeconds)
  const [pointer, setPointer] = useState(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    let hide: ReturnType<typeof setTimeout> | undefined
    const began = performance.now()
    const leave = () => void document.exitFullscreen().catch(() => undefined)
    const key = (e: KeyboardEvent) => {
      if (e.repeat || performance.now() - began < SETTLE_MS || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
      e.preventDefault()
      leave()
    }
    const moved = ({ screenX: x, screenY: y }: PointerEvent) => {
      if (!last.current) return void (last.current = { x, y })
      if (Math.hypot(x - last.current.x, y - last.current.y) < POINTER_SLACK) return
      last.current = { x, y }
      setPointer(true)
      clearTimeout(hide)
      hide = setTimeout(() => setPointer(false), POINTER_MS)
    }
    const click = () => performance.now() - began >= SETTLE_MS && leave()
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointermove', moved)
    window.addEventListener('click', click)
    return () => {
      clearTimeout(hide)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointermove', moved)
      window.removeEventListener('click', click)
    }
  }, [])
  // A step aside each minute, so the same dots of the screen aren't lit all night: a few pixels, too
  // few to look off the middle, which a wide time (with its seconds) shows most.
  const minute = Math.floor(now.getTime() / 60_000)
  const drift = `translate(${(((minute * 7) % 9) - 4) * DRIFT_PX}px, ${(((minute * 5) % 9) - 4) * DRIFT_PX}px)`
  const time = clockTime(now, config)
  return (
    // Flex, not grid: anything too wide for it hangs over both sides alike, where a grid pushes it to the right.
    <div data-testid="screensaver" className={cx('fixed inset-0 flex items-center justify-center overflow-hidden', !pointer && 'cursor-none')}>
      {clock && (
        <div role="timer" aria-label="Clock" className="sc-newtab-text shrink-0 text-center transition-transform duration-(--sc-duration-slow)" style={{ transform: drift, '--sc-clock-chars': time.length } as CSSProperties}>
          <div className="sc-screensaver-clock">{time}</div>
          <div className="sc-newtab-quiet mt-4 text-xl">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
      )}
      <p className={cx('sc-newtab-text sc-newtab-quiet absolute inset-x-0 bottom-8 text-center text-md transition-opacity duration-(--sc-duration-slow)', pointer ? 'opacity-100' : 'opacity-0')}>Press any key to leave</p>
    </div>
  )
}
