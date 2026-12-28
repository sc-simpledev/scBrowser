import { useEffect, useState } from 'react'

export interface PageGroup {
  /** Its address, after the page's: `sc://settings/#privacy`. It stays put when the name changes. */
  id: string
  title: string
}

/** What the sidebar and the page itself need of them. */
export interface PageParts {
  list: readonly PageGroup[]
  useGroup: () => string
  open: (id: string) => void
}

/** The parts of a page that shows one at a time, picked by the address: Settings' pages, and Design's. */
export function pageGroups<const List extends readonly PageGroup[]>(list: List) {
  type Id = List[number]['id']
  const isGroup = (id: string): id is Id => list.some((group) => group.id === id)
  /** The open one, from the address's #fragment. A place on it can follow, like #privacy/clear-data. */
  const current = (): Id => {
    const id = decodeURIComponent(location.hash.slice(1)).toLowerCase().split('/')[0]!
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
  return { list, useGroup, open }
}

const SEARCHING = 'sc-settings-searching'

/** Tells the sidebar whether the page is showing search results rather than one part. */
export function announceSearching(searching: boolean) {
  dispatchEvent(new CustomEvent(SEARCHING, { detail: searching }))
}

export function useSettingsSearching(): boolean {
  const [searching, setSearching] = useState(false)
  useEffect(() => {
    const changed = (event: Event) => setSearching((event as CustomEvent<boolean>).detail)
    addEventListener(SEARCHING, changed)
    return () => removeEventListener(SEARCHING, changed)
  }, [])
  return searching
}
