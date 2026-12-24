import type { WebContents } from 'electron'
import { POPUP_GRACE_MS } from '@scbrowser/shared'

/** Input that counts as the person doing something on the page, as Chromium's user activation does. */
export const ACTIVATING_INPUT = new Set(['mouseDown', 'mouseUp', 'rawKeyDown', 'keyDown', 'char', 'touchStart', 'touchEnd', 'gestureTap', 'gestureTapDown'])

/**
 * Whether the person clicked or typed in this page a moment ago. For the pop-up blocker where a page isn't
 * a tab (the side panel, a link preview): a window it opens with nothing behind it would become a tab.
 */
export function watchPresses(contents: WebContents): () => boolean {
  let last = 0
  contents.on('input-event', (_event, input) => {
    if (ACTIVATING_INPUT.has(input.type)) last = Date.now()
  })
  return () => Date.now() - last < POPUP_GRACE_MS
}
