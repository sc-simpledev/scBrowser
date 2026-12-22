import { useEffect, useRef, type RefObject } from 'react'

/** Whether a key went to a field or menu with an Esc of its own, such as a rename box or an open list. */
const hasOwnEscape = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select, [role="dialog"], [role="menu"], [role="listbox"], [role="combobox"]'))

/**
 * Esc stops what's running, wherever the focus is on the page (or inside `within`), as in Claude:
 * not only in the message box. A field, dialog or menu that has an Esc of its own keeps it, and the
 * box's own Esc, which already stops, marks the key as handled. With `seen`, only while that's on
 * screen: Terra Code carries on behind Chat, where Esc isn't meant for it.
 */
export function useEscapeStops(running: boolean, stop: () => void, within?: RefObject<HTMLElement | null>, seen?: RefObject<HTMLElement | null>): void {
  const latest = useRef(stop)
  latest.current = stop
  useEffect(() => {
    if (!running) return
    const target: HTMLElement | Window | null = within ? within.current : window
    if (!target) return
    const onKey = (event: Event) => {
      const key = event as KeyboardEvent
      if (key.key !== 'Escape' || key.defaultPrevented || key.isComposing || hasOwnEscape(key.target)) return
      if (seen && !seen.current?.checkVisibility()) return
      key.preventDefault()
      latest.current()
    }
    target.addEventListener('keydown', onKey)
    return () => target.removeEventListener('keydown', onKey)
  }, [running, within, seen])
}
