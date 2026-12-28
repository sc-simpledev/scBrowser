import type { KeyboardEvent } from 'react'
import { moveKeys } from '@scbrowser/ui'

const buttonsOf = (row: HTMLElement) => (row.matches('button') ? [row] : [...row.querySelectorAll<HTMLElement>('button:not([disabled])')].filter((button) => button.checkVisibility()))

/**
 * The arrow keys in a popup's list (`data-row` on each row, or on the button that is one): up and down go to
 * the next row's main button, and left and right through the smaller ones on it. From a search box over the
 * list, down goes into it, and up from its first row is back in the box.
 */
export function rowKeys(event: KeyboardEvent<HTMLElement>): void {
  const target = event.target as HTMLElement
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')].flatMap((row) => buttonsOf(row).slice(0, 1))
  const search = event.currentTarget.querySelector<HTMLElement>('input[type="search"]')
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const row = target.closest<HTMLElement>('[data-row]')
    if (row) moveKeys(event, buttonsOf(row), true)
    return
  }
  const [from, to] = [target === search && event.key === 'ArrowDown', target === rows[0] && event.key === 'ArrowUp']
  const next = from ? rows[0] : to ? search : null
  if (!next) return void moveKeys(event, rows)
  event.preventDefault()
  next.focus()
}
