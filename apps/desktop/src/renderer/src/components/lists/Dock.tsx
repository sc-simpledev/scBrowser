import { useEffect, useState, type DragEvent } from 'react'
import { cx, Icon, IconButton, type IconName } from '@scbrowser/ui'
import type { BriefSummary, ListView, TabState } from '@scbrowser/shared'
import { linkEffect } from '../../shared/droppedLinks'
import { carriesLink, useLinkDrag } from '../../state/linkDrag'
import { putTabBack } from '../../state/tabDrag'
import { useTabDrop } from '../../state/useTabDrop'
import { dropBookmark, tabAsLink } from '../useBookmarkDrops'

const VIEWS: { id: ListView; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Today', icon: 'calendar' },
  { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks' },
  { id: 'reading', label: 'Reading list', icon: 'reading' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'chats', label: 'Chats', icon: 'assistant' }
]

/** How long a button shows that a tab dropped on it was taken. */
const TAKEN_MS = 1300

/** One of the dock's buttons. The reading list and bookmarks take a tab dropped on them; while one's dragged, the rest step back. */
function DockButton({ id, label, icon, dot, open, onOpen }: { id: ListView; label: string; icon: IconName; dot: boolean; open: boolean; onOpen: (id: ListView, button: HTMLElement) => void }) {
  const [taken, setTaken] = useState(false)
  useEffect(() => {
    if (!taken) return
    const timer = setTimeout(() => setTaken(false), TAKEN_MS)
    return () => clearTimeout(timer)
  }, [taken])
  const takes = id === 'reading' || id === 'bookmarks'
  const keep = (tab: TabState) => {
    putTabBack()
    const link = tabAsLink(tab)
    if (id === 'reading') void window.scb.invoke('reading:add-tab', tab.id)
    else if (link) void window.scb.invoke('bookmarks:drop', link, { at: 'end', folder: null })
    setTaken(id === 'reading' ? /^(https?|file):/i.test(tab.url) : link !== null)
  }
  const { over, dragging, drops } = useTabDrop(keep)
  // Bookmarks takes a link from a page as well.
  const [linkHere, setLinkHere] = useState(false)
  const linkOver = useLinkDrag((s) => s.over) && id === 'bookmarks'
  useEffect(() => {
    if (!linkOver) setLinkHere(false)
  }, [linkOver])
  const overLink = (e: DragEvent) => {
    if (!carriesLink(e.dataTransfer)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = linkEffect(e.dataTransfer)
    setLinkHere(true)
  }
  const links = {
    onDragEnter: (e: DragEvent) => (carriesLink(e.dataTransfer) ? overLink(e) : drops.onDragEnter(e)),
    onDragOver: (e: DragEvent) => (carriesLink(e.dataTransfer) ? overLink(e) : drops.onDragOver(e)),
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setLinkHere(false)
      drops.onDragLeave(e)
    },
    onDrop: (e: DragEvent) => {
      if (!carriesLink(e.dataTransfer)) return drops.onDrop(e)
      e.preventDefault()
      setLinkHere(false)
      setTaken(true)
      void dropBookmark(e.dataTransfer, { at: 'end', folder: null })
    }
  }
  return (
    <span {...(id === 'bookmarks' ? links : takes ? drops : {})} className={cx('flex min-w-0 flex-1 rounded-sm transition-opacity', dragging && !takes && 'opacity-35', (over || linkHere) && 'outline-2 outline-accent')}>
      <IconButton
        label={dot ? `${label}: a new brief` : label}
        aria-pressed={open}
        onClick={(e) => onOpen(id, e.currentTarget)}
        className={cx('relative h-8 w-auto min-w-0 flex-1 shrink rounded-sm', ((dragging && takes) || linkOver) && 'bg-accent-soft text-on-accent-soft')}
      >
        <Icon name={taken ? 'tick' : icon} />
        {dot && <span aria-hidden className="absolute top-1 right-[calc(50%-14px)] size-2 rounded-xs bg-accent" />}
      </IconButton>
    </span>
  )
}

/** The lists that open without leaving the page: in the new sidebar, or under the new topbar. */
export function Dock({ open, onOpen, className }: { open: ListView | null; onOpen: (id: ListView, button: HTMLElement) => void; className?: string }) {
  const [brief, setBrief] = useState<BriefSummary | null>(null)
  const [isPrivate, setPrivate] = useState(false)
  useEffect(() => {
    void window.scb.invoke('briefs:summary').then(setBrief)
    void window.scb.invoke('browser:is-private').then(setPrivate)
    return window.scb.on('briefs:changed', setBrief)
  }, [])
  // A private window keeps no history, reading list or chats.
  const views = isPrivate ? VIEWS.filter(({ id }) => id === 'today' || id === 'bookmarks') : VIEWS
  return (
    <div role="toolbar" aria-label="Lists" className={cx('flex shrink-0 gap-0.5 rounded-md bg-tile p-1', className)}>
      {views.map((view) => (
        <DockButton key={view.id} {...view} dot={view.id === 'today' && (brief?.unseen ?? 0) > 0} open={open === view.id} onOpen={onOpen} />
      ))}
    </div>
  )
}
