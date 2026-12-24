import type { WebContents } from 'electron'
import { POPUP_GRACE_MS } from '@scbrowser/shared'

/** Input that counts as the person doing something on the page, as Chromium's user activation does. */
export const ACTIVATING_INPUT = new Set(['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'char', 'touchStart', 'touchEnd', 'gestureTap', 'gestureTapDown'])

const WORLD = 1998
/** How long after a press the page is asked whether it has got to it, and what counts as having been busy. */
const ASK_AFTER_MS = 1000
const BUSY_MS = 500
/** A press waits this long at most on a page too busy to answer. */
const BUSY_GRACE_MS = 60_000

/**
 * Whether the person clicked or typed in this page a moment ago, for the pop-up blocker. A press is seen here
 * as it's sent, and a page with its hands full gets to it later: the few seconds count from then, as in
 * Chrome, or a link pressed on a slow page was stopped as an advert's.
 */
export function watchPresses(contents: WebContents): () => boolean {
  let last = 0
  let asking = false
  let timer: NodeJS.Timeout | undefined
  const ask = () => {
    if (contents.isDestroyed()) return
    asking = true
    const [pressed, asked] = [last, Date.now()]
    const heard = () => {
      asking = false
      if (last === pressed && Date.now() - asked > BUSY_MS) last = Date.now()
    }
    void contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: '0' }]).then(heard, heard)
  }
  contents.on('input-event', (_event, input) => {
    if (!ACTIVATING_INPUT.has(input.type)) return
    last = Date.now()
    // Once typing pauses, rather than at every key.
    clearTimeout(timer)
    timer = setTimeout(ask, ASK_AFTER_MS)
  })
  contents.once('destroyed', () => clearTimeout(timer))
  return () => Date.now() - last < (asking ? BUSY_GRACE_MS : POPUP_GRACE_MS)
}
