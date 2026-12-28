import { useEffect, useState } from 'react'

export interface PageGroup {
  /** Its address, after the page's: `sc://settings/#privacy`. It stays put when the name changes. */
  id: string
  title: string
}

/** What the sidebar and the page itself need of them. */
export interface PageParts {
  list: readonly PageGroup[]
  /** The open one, now. */
  current: () => string
  useGroup: () => string
  open: (id: string) => void
}

/** What follows the # in the address. One that isn't written as it should be, like a lone %, is read as it stands rather than leaving the page blank. */
export function fragment(): string {
  const written = location.hash.slice(1)
  try {
    return decodeURIComponent(written)
  } catch {
    return written
  }
}

/** The parts of a page that shows one at a time, picked by the address: Settings' pages, and Design's. */
export function pageGroups<const List extends readonly PageGroup[]>(list: List) {
  type Id = List[number]['id']
  const isGroup = (id: string): id is Id => list.some((group) => group.id === id)
  /** The open one, from the address's #fragment. A place on it can follow, like #privacy/clear-data. */
  const current = (): Id => {
    const id = fragment().toLowerCase().split('/')[0]!
    return isGroup(id) ? id : list[0]!.id
  }
  const useGroup = (): Id => {
    const [group, setGroup] = useState(current)
    useEffect(() => {
      const changed = () => setGroup(current())
      addEventListener('hashchange', changed)
      return () => removeEventListener('hashchange', changed)
    }, [])
    return group
  }
  const open = (id: string) => {
    // Replacing keeps Back for leaving the page, rather than stepping through every part looked at.
    history.replaceState(null, '', `#${id}`)
    dispatchEvent(new HashChangeEvent('hashchange'))
    document.querySelector('main')?.scrollTo({ top: 0 })
  }
  return { list, current, useGroup, open }
}

const SEARCHING = 'sc-settings-searching'

/** Tells the sidebar whether the page is showing search results rather than one part. */
export function announceSearching(searching: boolean) {
  dispatchEvent(new CustomEvent(SEARCHING, { detail: searching }))
}

/** The part to mark in the menu of a page that has them. While searching, results come from every part, so none of them is. */
export function useOpenPart(parts: PageParts | undefined): string | null {
  const [searching, setSearching] = useState(false)
  const [part, setPart] = useState(() => parts?.current() ?? null)
  useEffect(() => {
    const moved = () => setPart(parts?.current() ?? null)
    const searched = (event: Event) => setSearching((event as CustomEvent<boolean>).detail)
    addEventListener('hashchange', moved)
    addEventListener(SEARCHING, searched)
    return () => {
      removeEventListener('hashchange', moved)
      removeEventListener(SEARCHING, searched)
    }
  }, [parts])
  return searching ? null : part
}
