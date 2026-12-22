import { useEffect, useState } from 'react'

/**
 * For a dialog: once it closes, the keyboard goes back to what had it when it opened, unless closing
 * it already put the keyboard somewhere else.
 */
export function useFocusBack(): void {
  const [from] = useState(() => document.activeElement)
  useEffect(
    () => () => {
      if (from instanceof HTMLElement && (!document.activeElement || document.activeElement === document.body)) from.focus()
    },
    [from]
  )
}
