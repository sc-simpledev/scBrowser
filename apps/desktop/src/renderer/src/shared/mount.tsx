import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

/** Drawn again at once this many times a minute, and after a wait from then on. */
const AT_ONCE = 3
const WINDOW_MS = 60_000
const WAIT_MS = 5000

/**
 * Draws the browser's interface, or the popups over it. An error while drawing takes away everything React
 * drew, and these pages stay for as long as their window does, so there'd be no toolbar, or no menus and
 * popups, until scTerra was started again. It's drawn afresh instead: the main process has what it shows.
 */
export function mount(view: ReactNode): void {
  let failures: number[] = []
  const draw = () => {
    const root = createRoot(document.getElementById('root')!, {
      onUncaughtError: (error) => {
        console.error(error)
        const now = Date.now()
        failures = [...failures.filter((at) => now - at < WINDOW_MS), now]
        setTimeout(
          () => {
            root.unmount()
            draw()
          },
          failures.length <= AT_ONCE ? 0 : WAIT_MS
        )
      }
    })
    root.render(<StrictMode>{view}</StrictMode>)
  }
  draw()
}
