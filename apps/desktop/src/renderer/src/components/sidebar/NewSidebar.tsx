import { BrushCleaning, ChevronDown, Layers, PanelLeftClose, Pin, PinOff, Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type WheelEvent } from 'react'
import { cx, Icon, IconButton, Tooltip, type IconName } from '@scbrowser/ui'
import { NO_SWIPE, swiped, tabRuns, type BriefSummary, type TabRun, type TabState } from '@scbrowser/shared'
import { useApp } from '../../state/app'
import { useSidebarView, type SidebarView } from '../../state/sidebarView'
import { linkEffect } from '../../shared/droppedLinks'
import { carriesLink, useLinkDrag } from '../../state/linkDrag'
import { besideTab, putTabBack, useTabDrag } from '../../state/tabDrag'
import { useTabs } from '../../state/tabs'
import { useTabDrop } from '../../state/useTabDrop'
import { NowPlaying } from '../NowPlaying'
import { SidebarTimer } from '../SidebarTimer'
import { Tab } from '../Tab'
import { TabGroupHeader } from '../TabGroupHeader'
import { dropBookmark, tabAsLink } from '../useBookmarkDrops'
import { useVerticalBookmarks, VerticalBookmarks } from '../VerticalBookmarks'
import { SidebarPanel } from './SidebarPanel'
import { useGlide, useSlideBetween } from './useGlide'

/** The workspace's name, which opens the menu of them all, with search and folding the sidebar away beside it. */
function Top({ onCollapse }: { onCollapse: () => void }) {
  const workspace = useTabs((s) => s.workspaces.find((one) => one.id === s.activeWorkspace))
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5">
      <button
        type="button"
        aria-haspopup="menu"
        aria-label={`${workspace?.name ?? 'Workspace'}: switch, edit or add a workspace`}
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('workspaces:menu', left, bottom + 4)
        }}
        onContextMenu={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('workspaces:menu', left, bottom + 4)
        }}
        className="flex h-9 min-w-0 items-center gap-1.5 rounded-md px-2.5 text-left text-md font-semibold transition-colors hover:bg-hover"
      >
        <span className="truncate">{workspace?.name}</span>
        {workspace?.focus && <span aria-label="Focus Mode is on here" role="img" className="size-2 shrink-0 rounded-xs bg-accent" />}
        <ChevronDown aria-hidden size={14} className="shrink-0 text-ink-2" />
      </button>
      <span className="flex-1" />
      <IconButton size="sm" label="Search tabs" shortcut="Ctrl Shift E" onClick={() => void window.scb.invoke('tabs:search')}>
        <Search size={16} />
      </IconButton>
      <IconButton size="sm" label="Collapse tabs" onClick={onCollapse}>
        <PanelLeftClose size={16} />
      </IconButton>
    </div>
  )
}

/**
 * Where to let go of a tab to pin it, or to unpin a pinned one: only there while one is dragged, at the
 * foot with the other places to drop it, clear of the tabs so one moved to the end isn't pinned by accident.
 */
function PinDrop() {
  const dragged = useTabDrag((s) => s.id)
  const tab = useTabs((s) => s.tabs.find((one) => one.id === dragged))
  const { over, drops } = useTabDrop(({ id, pinned }) => void window.scb.invoke('tabs:pin', id, !pinned))
  if (!tab) return null
  const Mark = tab.pinned ? PinOff : Pin
  return (
    <div
      data-testid="pin-drop"
      {...drops}
      className={cx('flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-on-accent-soft transition-colors', over ? 'bg-track' : 'bg-accent-soft')}
    >
      <span className="grid size-5 shrink-0 place-items-center">
        <Mark aria-hidden size={16} />
      </span>
      <span className="truncate">{tab.pinned ? 'Drop here to unpin' : 'Drop here to pin'}</span>
    </div>
  )
}

/** New tab, right under the last tab and never scrolled away. */
function NewTabRow() {
  const dragging = useTabDrag((s) => s.id !== null)
  return (
    <div className={cx('group/new flex shrink-0 items-center gap-0.5 rounded-md transition-[background-color,opacity] hover:bg-hover focus-within:bg-hover', dragging && 'opacity-35')}>
      <button type="button" aria-label="New tab" onClick={() => void window.scb.invoke('tabs:create')} className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-left text-ink-nav">
        <span className="grid size-5 shrink-0 place-items-center">
          <Plus aria-hidden size={18} />
        </span>
        <span className="truncate">New tab</span>
      </button>
      {/* The two that work on the tabs above stay out of sight until the pointer or keyboard is here. */}
      <div className="flex items-center gap-0.5 pr-1 opacity-0 transition-opacity group-focus-within/new:opacity-100 group-hover/new:opacity-100 [@media(hover:none)]:opacity-100">
        <IconButton size="sm" label="Clean up tabs" onClick={() => void window.scb.invoke('tabs:cleanup')}>
          <BrushCleaning size={16} />
        </IconButton>
        <IconButton size="sm" label="Organise tabs" onClick={() => void window.scb.invoke('tabs:organise')}>
          <Layers size={16} />
        </IconButton>
      </div>
    </div>
  )
}

/** Pinned tabs as tiles, which share out the row between them. They stay put while the tabs below scroll. */
function PinnedTiles({ draggingId, onDragState }: { draggingId: number | null; onDragState: (id: number | null) => void }) {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  const pinned = tabs.filter((tab) => tab.pinned)
  const { over, drops } = useTabDrop(({ id, pinned: already }) => !already && void window.scb.invoke('tabs:pin', id, true))
  if (pinned.length === 0) return null
  return (
    <div
      data-testid="pinned-tiles"
      {...drops}
      className={cx('grid max-h-[40%] shrink-0 grid-cols-[repeat(auto-fit,minmax(2.75rem,1fr))] gap-1.5 overflow-y-auto rounded-md', over && 'outline-2 outline-accent')}
    >
      {pinned.map((tab) => (
        <Tab key={tab.id} tab={tab} index={tabs.indexOf(tab)} active={tab.id === activeId} split={splitIds.includes(tab.id)} layout="vertical" draggingId={draggingId} onDragState={onDragState} dragIcon />
      ))}
    </div>
  )
}

interface RunProps {
  run: TabRun<TabState>
  draggingId: number | null
  onDragState: (id: number | null) => void
}

function Rows({ run, draggingId, onDragState }: RunProps) {
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  return run.tabs.map(({ tab, index }) => (
    // The open tab stays at the list's edge when the rest scrolls past it, so where you are is always in sight.
    <div key={tab.id} data-row={tab.id} className={cx('shrink-0', tab.id === activeId && 'sticky top-0 bottom-0 z-1')}>
      <Tab tab={tab} index={index} active={tab.id === activeId} split={splitIds.includes(tab.id)} layout="vertical" draggingId={draggingId} onDragState={onDragState} dragIcon />
    </div>
  ))
}

/** A group on a card of its own, in its colour. Folded, it still shows its open tab, so the page in view is never hidden. */
function GroupCard({ name, run, draggingId, onDragState }: RunProps & { name: string }) {
  const folded = useApp((s) => s.settings.collapsedTabGroups.includes(name))
  // Own keys only: a group called "constructor" would otherwise find one on every object.
  const colour = useApp((s) => (Object.hasOwn(s.settings.tabGroupColours, name) ? s.settings.tabGroupColours[name] : undefined))
  const activeId = useTabs((s) => s.activeId)
  // Folded, there are no tabs in it to drop one between, so its name takes them too.
  const { over, drops } = useTabDrop((tab) => tab.group !== name && void window.scb.invoke('tabs:set-group', tab.id, name))
  const shown = folded ? { ...run, tabs: run.tabs.filter(({ tab }) => tab.id === activeId) } : run
  return (
    <section
      aria-label={`${name} group`}
      data-group-card={name}
      className="sc-group-card my-1 flex shrink-0 flex-col gap-0.5 rounded-lg p-1 first:mt-0"
      style={colour ? ({ '--sc-group-line': `var(--sc-group-${colour})` } as CSSProperties) : undefined}
    >
      <div data-testid="group-head" {...drops} className={cx('group/head flex items-center rounded-sm', over && 'outline-2 outline-accent')}>
        <TabGroupHeader name={name} tabs={run.tabs.map(({ tab }) => tab)} layout="card" />
        <IconButton
          size="sm"
          label={`New tab in ${name}`}
          className="opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100 [@media(hover:none)]:opacity-100"
          onClick={() => {
            if (folded) void window.scb.invoke('settings:set', { collapsedTabGroups: useApp.getState().settings.collapsedTabGroups.filter((one) => one !== name) })
            void window.scb.invoke('tabs:create-in-group', name)
          }}
        >
          <Plus size={16} />
        </IconButton>
      </div>
      <Rows run={shown} draggingId={draggingId} onDragState={onDragState} />
    </section>
  )
}

function TabList() {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const at = useTabs((s) => s.workspaces.findIndex((one) => one.id === s.activeWorkspace))
  const folded = useApp((s) => s.settings.collapsedTabGroups)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  // A drop that takes the tab from its place ends the drag without the tab hearing of it.
  const dragged = useTabDrag((s) => s.id)
  useEffect(() => {
    if (dragged === null) setDraggingId(null)
  }, [dragged])
  const list = useRef<HTMLDivElement>(null)
  const runs = tabRuns(tabs)
  useGlide(list, `${runs.map((run) => `${run.group ?? ''}:${run.tabs.map(({ tab }) => tab.id).join()}`).join('|')}/${folded.join()}/${at}`, draggingId !== null)
  useSlideBetween(list, at)
  // Opened from elsewhere, such as Ctrl Tab, a tab in a long list comes into sight.
  useEffect(() => {
    list.current?.querySelector(`[data-tab-id="${activeId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])
  return (
    <div role="tablist" aria-label="Tabs" aria-orientation="vertical" className="flex min-h-0 flex-1 flex-col gap-1.5">
      <PinnedTiles draggingId={draggingId} onDragState={setDraggingId} />
      <div
        ref={list}
        // As tall as its tabs, so New tab comes straight after them, until there are more than fit. Its
        // scrollbar takes the sidebar's own margin, so the rows line up with what's above and below them.
        className="sc-scroll-quiet relative -mr-2 flex min-h-0 shrink flex-col gap-0.5 overflow-y-auto [scrollbar-gutter:stable] empty:hidden"
      >
        {runs.map((run, index) =>
          run.group ? (
            <GroupCard key={`${run.group}:${index}`} name={run.group} run={run} draggingId={draggingId} onDragState={setDraggingId} />
          ) : (
            <Rows key={`loose:${index}`} run={run} draggingId={draggingId} onDragState={setDraggingId} />
          )
        )}
      </div>
      <NewTabRow />
      {/* Like Firefox, double-clicking the empty space opens a new tab. */}
      <div data-testid="empty-space" className="min-h-0 flex-1" onDoubleClick={() => void window.scb.invoke('tabs:create')} />
      <PinDrop />
    </div>
  )
}

const VIEWS: { id: Exclude<SidebarView, 'tabs'>; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Today', icon: 'calendar' },
  { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks' },
  { id: 'reading', label: 'Reading list', icon: 'reading' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'chats', label: 'Chats', icon: 'assistant' }
]

/** How long a button shows that a tab dropped on it was taken. */
const TAKEN_MS = 1300

/** One of the dock's buttons. The reading list and bookmarks take a tab dropped on them; while one's dragged, the rest step back. */
function DockButton({ id, label, icon, dot }: { id: Exclude<SidebarView, 'tabs'>; label: string; icon: IconName; dot: boolean }) {
  const open = useSidebarView((s) => s.view === id)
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
        onClick={() => useSidebarView.getState().show(id)}
        className={cx('relative h-8 w-auto min-w-0 flex-1 shrink rounded-sm', ((dragging && takes) || linkOver) && 'bg-accent-soft text-on-accent-soft')}
      >
        <Icon name={taken ? 'tick' : icon} />
        {dot && <span aria-hidden className="absolute top-1 right-[calc(50%-14px)] size-2 rounded-xs bg-accent" />}
      </IconButton>
    </span>
  )
}

/** The lists that open in the sidebar without leaving the page. */
function Dock() {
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
    <div role="toolbar" aria-label="Lists" className="flex shrink-0 gap-0.5 rounded-md bg-tile p-1">
      {views.map((view) => (
        <DockButton key={view.id} {...view} dot={view.id === 'today' && (brief?.unseen ?? 0) > 0} />
      ))}
    </div>
  )
}

/** One of the workspaces, as a mark at the foot. A tab dropped on it moves there. */
function WorkspaceMark({ id, name, index, open }: { id: string; name: string; index: number; open: boolean }) {
  const { over, dragging, drops } = useTabDrop((tab) => {
    if (open) return
    // Dragging a tab opened it, so the one that was open before is gone back to first.
    const before = besideTab(tab.id)
    if (before !== null) void window.scb.invoke('tabs:activate', before)
    void window.scb.invoke('tabs:to-workspace', tab.id, id)
  })
  return (
    <Tooltip label={name} shortcut={index < 9 ? `Ctrl Alt ${index + 1}` : undefined}>
      <button
        type="button"
        aria-label={name}
        aria-pressed={open}
        {...drops}
        onClick={() => void window.scb.invoke('workspaces:switch', id)}
        onContextMenu={(e) => {
          const { left, top } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('workspaces:edit', id, left, top - 8)
        }}
        className="group/mark grid h-6 place-items-center rounded-sm px-1.5"
      >
        <span
          aria-hidden
          className={cx(
            'block h-2 rounded-xs transition-[width,background-color] duration-(--sc-duration-slow)',
            open ? 'w-5 bg-accent' : over ? 'w-5 bg-accent' : dragging ? 'w-3 bg-ink-nav' : 'w-2 bg-outline group-hover/mark:bg-ink-nav'
          )}
        />
      </button>
    </Tooltip>
  )
}

function WorkspaceMarks() {
  const workspaces = useTabs((s) => s.workspaces)
  const active = useTabs((s) => s.activeWorkspace)
  if (workspaces.length < 2) return null
  return (
    <div role="toolbar" aria-label="Workspaces" className="-my-0.5 flex shrink-0 flex-wrap items-center justify-center">
      {workspaces.map(({ id, name }, index) => (
        <WorkspaceMark key={id} id={id} name={name} index={index} open={id === active} />
      ))}
    </div>
  )
}

/** Two fingers across the sidebar go to the workspace that way, as in Dia and Arc. */
function useWorkspaceSwipe() {
  const swipe = useRef(NO_SWIPE)
  return (e: WheelEvent) => {
    // A mouse's wheel with Shift held also goes sideways, in steps; that's fine as a way to do it too.
    const next = swiped(swipe.current, e.deltaX, e.deltaY, performance.now())
    swipe.current = next.swipe
    if (next.step === 0) return
    const { workspaces, activeWorkspace } = useTabs.getState()
    const to = workspaces[workspaces.findIndex((one) => one.id === activeWorkspace) + next.step]
    if (to) void window.scb.invoke('workspaces:switch', to.id)
  }
}

/**
 * The new sidebar (sc://flags, New sidebar): pinned tabs as tiles that stay put, groups on cards, New
 * tab under the last tab, and a dock of lists that open here instead of over the page. Dragging a tab
 * turns its parts into places to drop it. Folded to a rail it's the usual one.
 */
export function NewSidebar({ onCollapse }: { onCollapse: () => void }) {
  const view = useSidebarView((s) => s.view)
  const showTimer = useApp((s) => s.settings.sidebarTimer)
  const sideBookmarks = useVerticalBookmarks()
  const onWheel = useWorkspaceSwipe()
  return (
    <div data-testid="new-sidebar" onWheel={onWheel} className="flex min-h-0 flex-1 flex-col gap-1.5">
      {view === 'tabs' ? (
        <>
          <Top onCollapse={onCollapse} />
          {sideBookmarks && <VerticalBookmarks />}
          <TabList />
        </>
      ) : (
        <SidebarPanel key={view} view={view} />
      )}
      <NowPlaying variant="sidebar" />
      {showTimer && <SidebarTimer rail={false} />}
      <Dock />
      <WorkspaceMarks />
    </div>
  )
}
