import { useLayoutEffect, type RefObject } from 'react'

/**
 * For something that lies over what it's among: until it's gone, Tab and a screen reader can't go to
 * what's under it. With `whole` it covers the window, so that's everything else on the page.
 */
export function useCovers(ref: RefObject<HTMLElement | null>, whole = false): void {
  useLayoutEffect(() => {
    const under: HTMLElement[] = []
    for (let over: HTMLElement | null = ref.current; over && over !== document.body; over = whole ? over.parentElement : null) {
      // One that's already out of reach is somebody else's to give back.
      for (const other of over.parentElement?.children ?? []) if (other !== over && other instanceof HTMLElement && !other.inert) under.push(other)
    }
    for (const one of under) one.inert = true
    return () => {
      for (const one of under) one.inert = false
    }
  }, [ref, whole])
}
