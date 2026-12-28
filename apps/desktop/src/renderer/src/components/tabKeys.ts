import type { KeyboardEvent } from 'react'
import { moveKeys } from '@scbrowser/ui'

const tabsIn = (list: Element) => [...list.querySelectorAll<HTMLElement>('[role="tab"]')]

/** The arrow keys, Home and End among the tabs, down the side or `across` the top. Letters are left alone: on a new tab they start a search. */
export const tabKeys = (across: boolean) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key.length > 1) moveKeys(event, tabsIn(event.currentTarget), across)
}

/** Enter or Space opens the tab that has the keys, and Delete closes it and goes to the one after. */
export function oneTabsKeys(event: KeyboardEvent<HTMLElement>, open: () => void, close: () => void): void {
  const here = event.currentTarget
  if (event.target !== here || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
  if (event.key === 'Enter' || event.key === ' ') open()
  else if (event.key === 'Delete') {
    const tabs = tabsIn(here.closest('[role="tablist"]')!)
    const at = tabs.indexOf(here)
    ;(tabs[at + 1] ?? tabs[at - 1])?.focus()
    close()
  } else return
  event.preventDefault()
}
