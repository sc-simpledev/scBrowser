import { useSyncExternalStore } from 'react'

/*
 * The look set at sc://design is written as marks on the page's root (`lookMarks` in @scbrowser/shared).
 * Most of it is CSS. What a look draws differently, rather than only in another style, asks here.
 */
const listeners = new Set<() => void>()
let watcher: MutationObserver | null = null

/** Tells of any change to the marks, such as a look put on from Ctrl K. */
export function watchMarks(listener: () => void): () => void {
  listeners.add(listener)
  if (!watcher) {
    watcher = new MutationObserver(() => listeners.forEach((tell) => tell()))
    watcher.observe(document.documentElement, { attributes: true })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    watcher?.disconnect()
    watcher = null
  }
}

/** A mark on the page's root, such as `data-icons`, kept up as it changes. Null while it isn't there: the look scTerra comes with. */
export const useMark = (name: `data-${string}`): string | null =>
  useSyncExternalStore(
    watchMarks,
    () => document.documentElement.getAttribute(name),
    () => null
  )
