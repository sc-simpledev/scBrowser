import { useEffect, useRef, type KeyboardEvent } from 'react'

/**
 * A question over the page comes up by itself and leaves the page its keys. F6 brings them here (`focusQuestion`
 * in main's overlay.ts): to the box first, so what it asks is read out, and Tab goes on to its buttons. `leave` is
 * what Escape does. Spread on the question's box.
 */
export function useQuestion(leave: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Only when nothing else here has them: a menu or Ctrl K can be opened while it's up.
    const arrive = () => document.activeElement === document.body && ref.current?.focus()
    window.addEventListener('focus', arrive)
    return () => window.removeEventListener('focus', arrive)
  }, [])
  return { ref, tabIndex: -1, onKeyDown: (event: KeyboardEvent) => event.key === 'Escape' && leave() }
}
