import { useCallback, useEffect, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react'
import { moveKeys } from '@scbrowser/ui'

/** The links of a list of pages that can be seen: Settings' parts are put away where there's only room for icons. */
export const navLinks = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('.sc-nav-item')].filter((link) => link.checkVisibility())

/** One Tab stop for the whole list, on the link that has the keyboard, or else the open page's (the last of them: a part comes after its page). */
function settle(list: HTMLElement | null) {
  if (!list) return
  const links = navLinks(list)
  const stop = links.find((link) => link === document.activeElement) ?? links.findLast((link) => link.getAttribute('aria-current') === 'page') ?? links[0]
  for (const link of links) link.tabIndex = link === stop ? 0 : -1
}

/**
 * For a list of links to pages: the arrow keys, Home, End and letters go through it, and Tab goes past it in
 * one press, as there can be thirty of them before the page itself. `across` is for one in a row.
 */
export function useNavKeys<List extends HTMLElement>(across = false) {
  const list = useRef<List>(null)
  // After every render, as another page may be the open one.
  useLayoutEffect(() => settle(list.current))
  useEffect(() => {
    // A window made narrow puts some of them away.
    const resized = () => settle(list.current)
    addEventListener('resize', resized)
    return () => removeEventListener('resize', resized)
  }, [])
  const onKeyDown = useCallback((event: KeyboardEvent<List>) => void moveKeys(event, navLinks(event.currentTarget), across), [across])
  const onFocus = useCallback((event: FocusEvent<List>) => settle(event.currentTarget), [])
  // Left, it's the open page's link that Tab comes back to.
  const onBlur = useCallback((event: FocusEvent<List>) => !event.currentTarget.contains(event.relatedTarget) && settle(event.currentTarget), [])
  return { ref: list, onKeyDown, onFocus, onBlur }
}

/** Puts the keyboard on the page's title, as opening a page does: it's read out, and Tab goes on into what's under it. Not if it has gone somewhere else by the time the title is drawn. */
export function focusTitle() {
  const before = document.activeElement
  requestAnimationFrame(() => {
    const now = document.activeElement
    const title = document.querySelector<HTMLElement>('main h1')
    if (!title || (now !== before && now !== document.body)) return
    title.tabIndex = -1
    title.focus({ preventScroll: true })
  })
}
