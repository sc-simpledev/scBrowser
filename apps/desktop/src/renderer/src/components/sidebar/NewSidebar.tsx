import { BrushCleaning, Layers, PanelLeftClose, Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type WheelEvent } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { NO_SWIPE, swiped, tabRuns, type TabRun, type TabState } from '@scbrowser/shared'
import { useApp } from '../../state/app'
import { useSidebarView } from '../../state/sidebarView'
import { useTabDrag } from '../../state/tabDrag'
import { useTabs } from '../../state/tabs'
import { useTabDrop } from '../../state/useTabDrop'
import { Dock } from '../lists/Dock'
import { ListPanel } from '../lists/ListPanel'
import { NowPlaying } from '../NowPlaying'
import { PinDrop } from '../PinDrop'
import { SidebarTimer } from '../SidebarTimer'
import { Tab } from '../Tab'
import { TabGroupHeader } from '../TabGroupHeader'
import { tabKeys } from '../tabKeys'
import { useGlide, useSlideBetween } from '../useGlide'
import { useVerticalBookmarks, VerticalBookmarks } from '../VerticalBookmarks'
import { WorkspaceMarks, WorkspaceName } from '../WorkspaceMarks'

/** The workspace's name, which opens the menu of them all, with search and folding the sidebar away beside it. */
function Top({ onCollapse }: { onCollapse: () => void }) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5">
      <WorkspaceName />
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
    <div role="tablist" aria-label="Tabs" aria-orientation="vertical" onKeyDown={tabKeys(false)} className="flex min-h-0 flex-1 flex-col gap-1.5">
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
        <ListPanel key={view} view={view} onClose={() => useSidebarView.setState({ view: 'tabs' })} closeLabel="Back to tabs" />
      )}
      <NowPlaying variant="sidebar" />
      {showTimer && <SidebarTimer rail={false} />}
      <Dock open={view === 'tabs' ? null : view} onOpen={useSidebarView.getState().show} />
      <WorkspaceMarks className="-my-0.5 flex-wrap" />
    </div>
  )
}
