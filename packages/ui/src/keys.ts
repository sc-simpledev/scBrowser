import type { KeyboardEvent } from 'react'

/** Whether keys pressed here are typed into something, and so aren't the menu's round it. */
const typedInto = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

const held = (event: KeyboardEvent) => event.ctrlKey || event.altKey || event.metaKey

/** What a row is called: without its hint, its key, or the letter that can stand in for its picture. */
const called = (row: HTMLElement) => (row.getAttribute('aria-label') ?? row.querySelector('[data-row-name]')?.textContent ?? row.textContent ?? '').trim().toLowerCase()

/**
 * The arrow keys, Home, End and letters in a list of `rows`: up and down (`across`, left and right) go to the
 * one before or after and wrap round, and a letter goes to the next row starting with it. Gives whether it
 * moved. From something between two rows, such as a button at the end of one, it's the row on either side.
 */
export function moveKeys(event: KeyboardEvent<HTMLElement>, rows: HTMLElement[], across = false): boolean {
  const { key } = event
  if (rows.length === 0 || held(event) || typedInto(event.target)) return false
  const here = document.activeElement as HTMLElement
  const at = rows.indexOf(here)
  // The list itself, which has the keys when it opens, holds every row and so comes before them all.
  const before = at < 0 ? rows.findLastIndex((row) => !here.contains(row) && row.compareDocumentPosition(here) & Node.DOCUMENT_POSITION_FOLLOWING) : at - 1
  const next = () => {
    if (key === 'Home') return rows[0]
    if (key === 'End') return rows.at(-1)
    if (key === (across ? 'ArrowRight' : 'ArrowDown')) return rows[((at < 0 ? before : at) + 1) % rows.length]
    if (key === (across ? 'ArrowLeft' : 'ArrowUp')) return rows.at(before)
    if (key.length !== 1 || !/\S/.test(key)) return undefined
    const letter = key.toLowerCase()
    return [...rows.slice(at + 1), ...rows.slice(0, at + 1)].find((row) => called(row).startsWith(letter))
  }
  const row = next()
  if (!row) return false
  event.preventDefault()
  row.focus()
  return true
}

const ROWS = '[role^="menuitem"]:not([disabled],[aria-disabled="true"]),[role="option"]:not([aria-disabled="true"])'

export const menuRows = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>(ROWS)]

/** `moveKeys` for a menu's rows. In a text box in the menu every key is the box's own, but for up and down out of it. */
export function menuKeys(event: KeyboardEvent<HTMLElement>) {
  const { key, target } = event
  const rows = menuRows(event.currentTarget)
  if (target instanceof HTMLInputElement && (key === 'ArrowDown' || key === 'ArrowUp')) {
    if (rows.length === 0 || held(event)) return
    event.preventDefault()
    return rows.at(key === 'ArrowDown' ? 0 : -1)!.focus()
  }
  // A button takes Space by itself. A row that's a link only takes Enter.
  if (key === ' ' && target instanceof HTMLAnchorElement && rows.includes(target)) {
    event.preventDefault()
    return target.click()
  }
  moveKeys(event, rows)
}

/**
 * The arrow keys, Home and End in a set of choices (`role="radiogroup"`): each moves to a choice and picks
 * it, as in any set of radio buttons. With `pick` false it only moves there, and Space or Enter picks: for
 * choices that do something at once, where passing over one on the way to another mustn't.
 */
export function radioKeys(event: KeyboardEvent<HTMLElement>, pick = true) {
  const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
  if ((!forward && !['ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key)) || held(event)) return
  const choices = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])')]
  const at = choices.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : (at + (forward ? 1 : -1) + choices.length) % choices.length
  choices[next]!.focus()
  if (pick) choices[next]!.click()
}
