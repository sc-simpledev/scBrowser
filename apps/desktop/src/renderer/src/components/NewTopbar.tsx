import { Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { tabRuns, type ListView, type TabRun, type TabState } from '@scbrowser/shared'
import { useApp } from '../state/app'
import { useTabDrag } from '../state/tabDrag'
import { useTabs } from '../state/tabs'
import { useTabDrop } from '../state/useTabDrop'
import { Dock } from './lists/Dock'
import { PinDrop } from './PinDrop'
import { Tab } from './Tab'
import { TabGroupHeader } from './TabGroupHeader'
import { tabKeys } from './tabKeys'
import { useGlide, useSlideBetween } from './useGlide'
import { useOpenTabInView } from './useOpenTabInView'
import { WorkspaceMarks, WorkspaceName } from './WorkspaceMarks'

/** How wide a tab would like to be, and how narrow it gets before the row scrolls (`Tab`). */
const TAB = { width: 224, least: 44 }
/** About how wide a group's name is, with its colour and arrow. It gives up no room, so the card has to know. */
const nameWidth = (name: string, folded: boolean) => Math.min(folded ? 208 : 168, 58 + name.length * 8 + (folded ? 64 : 0))

interface Dragging {
  draggingId: number | null
  onDragState: (id: number | null) => void
}

/** Pinned tabs as tiles, which stay put while the tabs beside them scroll. Another dropped on them is pinned as well. */
function PinnedTiles({ draggingId, onDragState }: Dragging) {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  const { over, drops } = useTabDrop(({ id, pinned }) => !pinned && void window.scb.invoke('tabs:pin', id, true))
  const pinned = tabs.filter((tab) => tab.pinned)
  if (pinned.length === 0) return null
  return (
    // Many of them scroll too, rather than leave the other tabs no room.
    <div data-testid="pinned-tiles" {...drops} className={cx('flex max-w-[40%] shrink-0 gap-1 overflow-x-auto rounded-md [scrollbar-width:none]', over && 'outline-2 -outline-offset-2 outline-accent')}>
      {pinned.map((tab) => (
        <Tab key={tab.id} tab={tab} index={tabs.indexOf(tab)} active={tab.id === activeId} split={splitIds.includes(tab.id)} layout="horizontal" draggingId={draggingId} onDragState={onDragState} dragIcon tile />
      ))}
    </div>
  )
}

/** Tabs in no group, or one group on a card in its colour. Folded, a group still shows its open tab, so the page in view is never hidden. */
function Run({ run, draggingId, onDragState }: Dragging & { run: TabRun<TabState> }) {
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  const name = run.group
  const folded = useApp((s) => name !== null && s.settings.collapsedTabGroups.includes(name))
  // Own keys only: a group called "constructor" would otherwise find one on every object.
  const colour = useApp((s) => (name !== null && Object.hasOwn(s.settings.tabGroupColours, name) ? s.settings.tabGroupColours[name] : undefined))
  const shown = run.tabs
    .filter(({ tab }) => !folded || tab.id === activeId)
    .map(({ tab, index }) => (
      <Tab key={tab.id} tab={tab} index={index} active={tab.id === activeId} split={splitIds.includes(tab.id)} layout="horizontal" draggingId={draggingId} onDragState={onDragState} dragIcon />
    ))
  if (name === null) return shown
  // It gives up less room than its width says, for its tabs to stay as wide as the others.
  const title = nameWidth(name, folded)
  const wide = shown.length * TAB.width
  return (
    <section
      aria-label={`${name} group`}
      data-group-card={name}
      className="sc-group-card flex items-center gap-1 rounded-md p-0.5"
      style={{ flexShrink: wide / (wide + title), minWidth: title + shown.length * TAB.least, ...(colour ? { '--sc-group-line': `var(--sc-group-${colour})` } : {}) } as CSSProperties}
    >
      <TabGroupHeader name={name} tabs={run.tabs.map(({ tab }) => tab)} layout="card-across" />
      {shown}
    </section>
  )
}

/** Which list is open under the bar. The overlay draws it, and closes it by itself when something else is pressed. */
function useOpenList(): ListView | null {
  const [open, setOpen] = useState<ListView | null>(null)
  useEffect(() => window.scb.on('ui:lists-open', setOpen), [])
  return open
}

/**
 * The new topbar (sc://flags, New topbar): the new sidebar's ideas for tabs across the top. The
 * workspace's name, pinned tabs as tiles, groups on cards, New tab after the last tab, and the dock,
 * whose lists open over the page under its buttons.
 */
export function NewTopbar() {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const at = useTabs((s) => s.workspaces.findIndex((one) => one.id === s.activeWorkspace))
  const folded = useApp((s) => s.settings.collapsedTabGroups)
  const compact = useApp((s) => s.compact)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  // A drop that takes the tab from its place ends the drag without the tab hearing of it.
  const dragged = useTabDrag((s) => s.id)
  useEffect(() => {
    if (dragged === null) setDraggingId(null)
  }, [dragged])
  const list = useRef<HTMLDivElement>(null)
  const runs = tabRuns(tabs)
  useOpenTabInView(list, activeId, tabs.length)
  useGlide(list, `${runs.map((run) => `${run.group ?? ''}:${run.tabs.map(({ tab }) => tab.id).join()}`).join('|')}/${folded.join()}/${at}`, draggingId !== null, true)
  useSlideBetween(list, at)
  const open = useOpenList()
  return (
    <div data-testid="new-topbar" className="sc-drag sc-wco-inset relative z-10 flex h-(--sc-tabstrip-height) shrink-0 items-center gap-1.5 px-1.5">
      <div className="sc-no-drag flex max-w-44 min-w-0 shrink-0 items-center">
        <WorkspaceName />
        <WorkspaceMarks across />
      </div>
      <div role="tablist" aria-label="Tabs" onKeyDown={tabKeys(true)} className="flex h-full min-w-0 items-center gap-1.5">
        <PinnedTiles draggingId={draggingId} onDragState={setDraggingId} />
        <div
          ref={list}
          onWheel={(e) => {
            if (e.deltaY !== 0 && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) e.currentTarget.scrollLeft += e.deltaY
          }}
          className="relative flex h-full min-w-0 items-center gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] empty:hidden"
        >
          {runs.map((run, index) => (
            <Run key={run.group ? `${run.group}:${index}` : `loose:${index}`} run={run} draggingId={draggingId} onDragState={setDraggingId} />
          ))}
        </div>
      </div>
      <IconButton label="New tab" shortcut="Ctrl T" className="sc-no-drag shrink-0" onClick={() => void window.scb.invoke('tabs:create')}>
        <Plus size={18} />
      </IconButton>
      {/* Always leave a strip of empty space to drag the window by. */}
      <div className="flex min-w-10 flex-1 justify-end">
        <PinDrop className="sc-no-drag min-w-0 shrink" />
      </div>
      <IconButton label="Search tabs" shortcut="Ctrl Shift E" className="sc-no-drag shrink-0" onClick={() => void window.scb.invoke('tabs:search')}>
        <Search size={18} />
      </IconButton>
      {!compact && (
        <Dock
          open={open}
          onOpen={(view, button) => {
            const { x, y, width, height } = button.getBoundingClientRect()
            void window.scb.invoke('lists:toggle', view, { x, y, width, height })
          }}
          className="sc-no-drag [&>span]:w-8.5"
        />
      )}
    </div>
  )
}
