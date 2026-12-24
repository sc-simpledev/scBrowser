import { useEffect, useState, type DragEvent } from 'react'
import { create } from 'zustand'
import { canBookmark, dropSpot, effectiveUrl, type BarItem, type BookmarkDrop, type BookmarkPlace, type TabState } from '@scbrowser/shared'
import { linkEffect, linkIn } from '../shared/droppedLinks'
import { carriesLink } from '../state/linkDrag'
import { endTabDrag, putTabBack, useTabDrag } from '../state/tabDrag'
import { useTabs } from '../state/tabs'

export const sameItem = (a: BarItem | null | undefined, b: BarItem) => a?.kind === b.kind && a.id === b.id

interface BookmarkDrag {
  /** The bookmark or folder being dragged, from the bar or the sidebar. */
  item: BarItem | null
  /** A folder just made by dropping one bookmark on another, waiting for its name. */
  naming: number | null
}

export const useBookmarkDrag = create<BookmarkDrag>(() => ({ item: null, naming: null }))

/** A tab as something to bookmark, or null for one with nothing to keep, such as an empty new tab. */
export function tabAsLink(tab: TabState): BookmarkDrop | null {
  const url = effectiveUrl(tab.url)
  return canBookmark(url) ? { kind: 'link', url, title: (tab.title || url).slice(0, 1024) } : null
}

/** What's being dragged, as far as the bookmarks are concerned: a page's link can't be read until it's dropped. */
function draggedKind(data: DataTransfer): 'bookmark' | 'group' | 'link' | null {
  const own = useBookmarkDrag.getState().item
  if (own) return own.kind
  const tab = useTabDrag.getState().id
  if (tab !== null) {
    const state = useTabs.getState().tabs.find((one) => one.id === tab)
    return state && tabAsLink(state) ? 'link' : null
  }
  return carriesLink(data) ? 'link' : null
}

function droppedThing(data: DataTransfer): BookmarkDrop | null {
  const own = useBookmarkDrag.getState().item
  if (own) return own
  const id = useTabDrag.getState().id
  if (id !== null) {
    const tab = useTabs.getState().tabs.find((one) => one.id === id)
    return tab ? tabAsLink(tab) : null
  }
  const link = linkIn(data)
  return link && { kind: 'link', ...link }
}

export async function dropBookmark(data: DataTransfer, place: BookmarkPlace): Promise<void> {
  const thing = droppedThing(data)
  if (useTabDrag.getState().id !== null) {
    putTabBack()
    endTabDrag()
  }
  useBookmarkDrag.setState({ item: null })
  if (!thing) return
  const folder = await window.scb.invoke('bookmarks:drop', thing, place)
  if (folder !== null) useBookmarkDrag.setState({ naming: folder })
}

type Spot = 'before' | 'on' | 'after'

/**
 * Dragging within the bookmarks, and dropping links and tabs on them, for the bar (`across`) and the
 * sidebar's list alike. `item` gives a bookmark or folder its handlers, `rest` the space around them.
 */
export function useBookmarkDrops(across: boolean) {
  const [target, setTarget] = useState<{ item: BarItem; spot: Spot } | 'rest' | null>(null)
  const dragged = useBookmarkDrag((s) => s.item)
  // A drag that ended somewhere else leaves no mark behind.
  useEffect(() => {
    const clear = () => setTarget(null)
    window.addEventListener('drop', clear)
    window.addEventListener('dragend', clear)
    return () => {
      window.removeEventListener('drop', clear)
      window.removeEventListener('dragend', clear)
    }
  }, [])
  const accept = (e: DragEvent, own: boolean) => {
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = own || useTabDrag.getState().id !== null ? 'move' : linkEffect(e.dataTransfer)
  }
  const leave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTarget(null)
  }

  const item = (it: BarItem) => {
    const over = (e: DragEvent) => {
      const kind = draggedKind(e.dataTransfer)
      if (!kind) return
      accept(e, dragged !== null)
      if (sameItem(dragged, it)) return setTarget(null)
      const box = e.currentTarget.getBoundingClientRect()
      const along = across ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height
      const spot = dropSpot(kind, it.kind, along)
      setTarget((old) => (old && old !== 'rest' && old.spot === spot && sameItem(old.item, it) ? old : { item: it, spot }))
    }
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.effectAllowed = 'move'
        useBookmarkDrag.setState({ item: it, naming: null })
      },
      onDragEnd: () => {
        useBookmarkDrag.setState({ item: null })
        setTarget(null)
      },
      onDragEnter: over,
      onDragOver: over,
      onDragLeave: leave,
      onDrop: (e: DragEvent) => {
        if (!draggedKind(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        const at = target && target !== 'rest' && sameItem(target.item, it) ? target.spot : null
        setTarget(null)
        if (!at) return
        void dropBookmark(e.dataTransfer, at === 'on' ? (it.kind === 'group' ? { at: 'end', folder: it.id } : { at: 'on', bookmark: it.id }) : { at, item: it })
      }
    }
  }

  const overRest = (e: DragEvent) => {
    if (!draggedKind(e.dataTransfer)) return
    accept(e, dragged !== null)
    setTarget('rest')
  }
  /** The space around them, which puts what's dropped at the end. */
  const rest = {
    onDragEnter: overRest,
    onDragOver: overRest,
    onDragLeave: leave,
    onDrop: (e: DragEvent) => {
      if (!draggedKind(e.dataTransfer)) return
      e.preventDefault()
      setTarget(null)
      void dropBookmark(e.dataTransfer, { at: 'end', folder: null })
    }
  }

  const spotOf = (it: BarItem): Spot | null => (target && target !== 'rest' && sameItem(target.item, it) ? target.spot : null)
  /** How something shows where the drop would go: filled for on it, or a line at that side of it. */
  const mark = (it: BarItem) => {
    const spot = spotOf(it)
    if (!spot) return undefined
    if (spot === 'on') return 'bg-accent-soft text-on-accent-soft outline-2 -outline-offset-2 outline-accent'
    const line = across
      ? spot === 'before' ? 'before:inset-y-0 before:-left-0.5 before:w-0.5' : 'before:inset-y-0 before:-right-0.5 before:w-0.5'
      : spot === 'before' ? 'before:inset-x-0 before:-top-0.5 before:h-0.5' : 'before:inset-x-0 before:-bottom-0.5 before:h-0.5'
    return `relative before:absolute before:bg-accent before:content-[''] ${line}`
  }
  return { item, rest, mark, spotOf, overRest: target === 'rest', dragged }
}
