import type { PageRect } from '@scbrowser/shared'

/**
 * Reports where an element is in the window, now and whenever that changes, for a page that's drawn
 * over it by the main process. One that only moves tells nobody by itself, as when a panel beside it
 * opens or changes width, so everything else in its row is watched as well. Returns how to stop.
 */
export function watchPlace(element: HTMLElement, report: (rect: PageRect) => void): () => void {
  let last = ''
  const look = () => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const now = [x, y, width, height].join()
    if (now === last) return
    last = now
    report({ x, y, width, height })
  }
  const row = (element.closest('aside') ?? element).parentElement
  const sizes = new ResizeObserver(look)
  const watch = () => {
    sizes.disconnect()
    sizes.observe(element)
    for (const one of row?.children ?? []) sizes.observe(one)
  }
  const comings = new MutationObserver(() => {
    watch()
    look()
  })
  if (row) comings.observe(row, { childList: true })
  watch()
  window.addEventListener('resize', look)
  look()
  return () => {
    sizes.disconnect()
    comings.disconnect()
    window.removeEventListener('resize', look)
  }
}
