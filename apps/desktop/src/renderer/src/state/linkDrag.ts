import { create } from 'zustand'
import { hasLink } from '../shared/droppedLinks'
import { useTabDrag } from './tabDrag'

interface LinkDrag {
  /** A link from a page (or another program) is being dragged over the browser's own interface, or was just let go there. */
  over: boolean
}

export const useLinkDrag = create<LinkDrag>(() => ({ over: false }))

/** Going from one part of the interface to another leaves a gap, and the bookmarks mustn't come and go in it. */
const LEAVE_MS = 250
/** How long bookmarks that only showed for the drag stay after the drop, for what was added to be seen. */
const SHOWN_AFTER_MS = 1600
let going: ReturnType<typeof setTimeout> | null = null

function goSoon(ms: number): void {
  if (going) clearTimeout(going)
  going = setTimeout(() => {
    going = null
    useLinkDrag.setState({ over: false })
  }, ms)
}

/** Whether what's dragged is a link from elsewhere. What it is can only be read once it's dropped. */
export const carriesLink = (data: DataTransfer | null) => useTabDrag.getState().id === null && hasLink(data)

/** Watches for links dragged in from a page, so that the bookmarks can show themselves to take one. Call once at start. */
export function connectLinkDrag(): () => void {
  const seen = (e: DragEvent) => {
    if (!carriesLink(e.dataTransfer)) return
    if (going) clearTimeout(going)
    going = null
    if (!useLinkDrag.getState().over) useLinkDrag.setState({ over: true })
  }
  const left = (e: DragEvent) => {
    if (e.relatedTarget === null && useLinkDrag.getState().over) goSoon(LEAVE_MS)
  }
  const dropped = () => {
    if (useLinkDrag.getState().over) goSoon(SHOWN_AFTER_MS)
  }
  // On the way down, as whatever takes the drop keeps the event to itself.
  window.addEventListener('dragenter', seen, true)
  window.addEventListener('dragover', seen, true)
  window.addEventListener('dragleave', left, true)
  window.addEventListener('drop', dropped, true)
  return () => {
    window.removeEventListener('dragenter', seen, true)
    window.removeEventListener('dragover', seen, true)
    window.removeEventListener('dragleave', left, true)
    window.removeEventListener('drop', dropped, true)
  }
}
