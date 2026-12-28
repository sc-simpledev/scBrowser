import { useEffect } from 'react'
import { focusTitle } from './navKeys'

/** How long after a key what it did can still take away what had the keyboard. Later than that, nobody asked for it. */
const AFTER_MS = 3000

const CONTROL = 'a[href], button, input, select, textarea, [tabindex]'
const usable = (element: Element | undefined | null): element is HTMLElement => element instanceof HTMLElement && element.checkVisibility() && !element.matches(':disabled') && element.closest('[inert]') === null

/** Where an element stands: its place in each one round it, the nearest first. */
function trailOf(element: Element) {
  const trail: { parent: Element; index: number }[] = []
  for (let at = element; at.parentElement && at !== document.body; at = at.parentElement) trail.push({ parent: at.parentElement, index: [...at.parentElement.children].indexOf(at) })
  return trail
}

/**
 * Keeps the keyboard on the page when a key takes away what had it: a row deleted from a list, a form that
 * closes, a button that can't be pressed while it works. Left alone it drops to nothing: no ring shows where
 * Tab goes on from, and a screen reader is back at the top. A deleted row's place is taken by the next row
 * itself, not its delete button; a form gives the keys back to the button it opened from.
 *
 * It only looks for a moment after a key, so a reply being written or a list that refreshes by itself costs
 * nothing and never moves anybody. After a press of the mouse, or with the toolbar in use, there's nothing to keep.
 */
export function useKeepFocus() {
  useEffect(() => {
    let last: { element: HTMLElement; trail: ReturnType<typeof trailOf> } | null = null
    /** The button that had the keys and can't be pressed just now. */
    let busy: HTMLElement | null = null
    /** What took the keys when something opened, and the button it opened from. */
    let opened: { by: HTMLElement; from: HTMLElement } | null = null
    /** Whether the last key only goes from one thing to the next. */
    let moving = false
    /** The keyboard was moved from under a key that's still down, which mustn't press what it's on now as well. */
    let held = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    const changed = new MutationObserver(() => {
      // Once what closed has had its own say: many put the keyboard back by themselves.
      frame ||= requestAnimationFrame(() => setTimeout(check))
    })
    const rest = () => {
      clearTimeout(timer)
      timer = undefined
      if (!busy) changed.disconnect()
    }
    const watch = () => {
      if (!timer && !busy) changed.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] })
      clearTimeout(timer)
      timer = setTimeout(rest, AFTER_MS)
    }
    const move = (to: HTMLElement) => {
      held = true
      if (!to.matches(CONTROL)) {
        to.tabIndex = -1
        to.dataset.landed = ''
      }
      to.focus()
    }
    const check = () => {
      frame = 0
      const at = document.activeElement
      // A button just turned off is still said to have it, until the page is next drawn.
      if (!last || (!timer && !busy) || !document.hasFocus() || (at && at !== document.body && !at.matches(':disabled'))) return
      const { element, trail } = last
      if (element.isConnected) {
        if (element.matches(':disabled')) {
          // Off until something's typed again, as after adding one of several, or only while it works, and then it has the keys again.
          const box = element.closest('form')?.querySelector<HTMLInputElement>('input:enabled, textarea:enabled')
          if (box?.value === '') box.focus()
          else busy = element
        } else if (busy === element) element.focus({ preventScroll: true })
        return
      }
      if (opened && !opened.by.isConnected && usable(opened.from)) return move(opened.from)
      for (const { parent, index } of trail) {
        if (!parent.isConnected) continue
        const [now, before] = [parent.children[index], parent.children[index - 1]]
        // Another control in the same place, the row it was one part of, or what comes next.
        const place = usable(now) && now.matches(CONTROL) ? now : parent.matches('li') ? parent : [now, before].find((one) => usable(one) && one.textContent!.trim() !== '')
        if (!usable(place)) continue
        return place.querySelector('h1') ? focusTitle() : move(place)
      }
      focusTitle()
    }
    const keyed = (event: KeyboardEvent) => {
      if (held && event.repeat) return event.preventDefault()
      held = false
      moving = /^(Tab|Arrow.*|Home|End|Page.*)$/.test(event.key)
      watch()
    }
    const pressed = () => {
      busy = null
      rest()
    }
    const note = ({ target, relatedTarget }: FocusEvent) => {
      if (!(target instanceof HTMLElement)) return
      // Taken there by what a key did, not by Tab, which only goes round a form, nor by the mouse.
      if (!moving) opened = timer && relatedTarget instanceof HTMLElement ? { by: target, from: relatedTarget } : null
      last = { element: target, trail: trailOf(target) }
      busy = null
      if (!timer) changed.disconnect()
    }
    addEventListener('keydown', keyed, true)
    addEventListener('pointerdown', pressed, true)
    addEventListener('focusin', note)
    return () => {
      cancelAnimationFrame(frame)
      pressed()
      removeEventListener('keydown', keyed, true)
      removeEventListener('pointerdown', pressed, true)
      removeEventListener('focusin', note)
    }
  }, [])
}
