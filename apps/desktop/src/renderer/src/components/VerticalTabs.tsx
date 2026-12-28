import { BrushCleaning, Copy, Layers, Minus, PanelLeftClose, PanelLeftOpen, Plus, Search, Square, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { canCoverPage, NEW_SIDEBAR_FLAG, sidebarBackground } from '@scbrowser/shared'
import { ResizeHandle } from '../shared/ResizeHandle'
import { useApp } from '../state/app'
import { useFlag } from '../state/flags'
import { useTabDrag } from '../state/tabDrag'
import { useTabs } from '../state/tabs'
import { Tab } from './Tab'
import { TabGroupHeader } from './TabGroupHeader'
import { tabKeys } from './tabKeys'
import { VerticalBookmarks, useVerticalBookmarks } from './VerticalBookmarks'
import { WorkspaceBar } from './WorkspaceBar'
import { SidebarTimer } from './SidebarTimer'
import { useSidebarSlide } from './sidebarSlide'
import { NowPlaying } from './NowPlaying'
import { NewSidebar } from './sidebar/NewSidebar'

const MIN_SIDEBAR = 180
const MAX_SIDEBAR = 480
/** How long the pointer may be away before a revealed sidebar hides again, so a quick slip past its edge doesn't close it. */
const HIDE_DELAY_MS = 350

/**
 * The sidebar that hides itself: a strip at the window's left edge (the page's own view would
 * swallow the pointer, so the strip is the browser's) reveals it, and leaving it, or clicking into
 * the page, hides it again.
 */
function useAutoHide(enabled: boolean, sizing: boolean): { shown: boolean; reveal: () => void; leave: () => void } {
  const [shown, setShown] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** One of scTerra's menus is open, such as a tab's: it takes the keys and the pointer, and the sidebar stays under it. */
  const menuOpen = useRef(false)
  /** Its edge is being dragged, which carries on with the pointer past the widest it goes. */
  const held = useRef(sizing)
  held.current = sizing
  /**
   * The button is down in it. Pressing a tab opens it, whose page takes the keyboard at once, but the
   * tab may be about to be dragged: going is put off (`away`) until the button is let go.
   */
  const pressed = useRef(false)
  const away = useRef(false)
  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  /** A group's name is being typed in it, which hiding would take away half written. */
  const typing = () => document.hasFocus() && !!document.activeElement?.matches('[data-chrome-left] input')
  /** A tab dragged from it needs it there: without the tab, the end of the drag never comes and the page stays away. */
  const dragging = () => useTabDrag.getState().id !== null
  /** Sliding out under a pointer that has already stopped sends no word of it, so the system is asked. */
  const underPointer = async () => {
    const box = document.querySelector('aside[data-chrome-left]')?.getBoundingClientRect()
    if (!box) return false
    const { x, y } = await window.scb.invoke('window:pointer')
    return x >= box.left && x < box.right && y >= box.top && y < box.bottom
  }
  const leave = () => {
    clear()
    const waiting = setTimeout(async () => {
      const stays = held.current || pressed.current || typing() || dragging() || (await underPointer())
      // The pointer came or went again while it was asked about.
      if (timer.current !== waiting) return
      if (stays) return leave()
      if (!menuOpen.current) setShown(false)
    }, HIDE_DELAY_MS)
    timer.current = waiting
  }
  useEffect(() => {
    if (!enabled) setShown(false)
    // A click in the page takes focus from the browser's own view.
    const hide = () => {
      if (menuOpen.current || dragging()) return
      if (pressed.current) {
        away.current = true
        return
      }
      clear()
      setShown(false)
    }
    const press = (event: MouseEvent) => {
      pressed.current = event.button === 0 && !!(event.target as Element | null)?.closest?.('[data-chrome-left]')
      away.current = false
    }
    const release = (event: Event) => {
      pressed.current = false
      if (event.type === 'mouseup' && away.current) hide()
      away.current = false
    }
    window.addEventListener('blur', hide)
    window.addEventListener('mousedown', press, true)
    window.addEventListener('mouseup', release, true)
    // From here on the drag itself keeps it.
    window.addEventListener('dragstart', release)
    // Pressing a tab opens it, which gives its page the keyboard: a drag that starts then brings the sidebar back.
    const offDrag = useTabDrag.subscribe((now, last) => {
      if (now.id === last.id) return
      if (now.id === null) return leave()
      clear()
      setShown(true)
    })
    // From the page, which has the pointer: it's out until the pointer moves on there or leaves the page, or comes into it and leaves.
    const offReach = window.scb.on('ui:sidebar-reach', (near) => {
      if (!near) return leave()
      clear()
      setShown(true)
    })
    const offMenu = window.scb.on('ui:menu-open', (open) => {
      menuOpen.current = open
      // Closed, it goes as if the pointer had just left, unless the pointer comes back to it.
      if (!open) leave()
    })
    return () => {
      window.removeEventListener('blur', hide)
      window.removeEventListener('mousedown', press, true)
      window.removeEventListener('mouseup', release, true)
      window.removeEventListener('dragstart', release)
      offDrag()
      offReach()
      offMenu()
      clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled])
  return {
    shown: enabled ? shown : true,
    reveal: () => {
      clear()
      setShown(true)
    },
    leave
  }
}

/**
 * The window's own buttons, at the top of the sidebar while the toolbar hides (the system's would sit
 * over the page). A Mac keeps its traffic lights, so the row only makes room for them. The row moves
 * the window when dragged.
 */
function WindowButtons({ rail }: { rail: boolean }) {
  const control = (action: 'minimize' | 'maximize' | 'close') => () => void window.scb.invoke('window:control', action)
  const [maximized, setMaximized] = useState(false)
  if (window.scb.platform === 'darwin') return <div aria-hidden className="sc-drag h-7 shrink-0" />
  const button = 'sc-no-drag grid size-7 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover'
  return (
    <div role="group" aria-label="Window" className={cx('sc-drag flex shrink-0 items-center gap-0.5 pb-1', rail ? 'flex-col' : 'h-8 justify-end')}>
      <button type="button" aria-label="Minimise window" className={button} onClick={control('minimize')}>
        <Minus aria-hidden size={16} />
      </button>
      <button
        type="button"
        aria-label={maximized ? 'Restore window' : 'Maximise window'}
        className={button}
        onClick={() => {
          control('maximize')()
          setMaximized(!maximized)
        }}
      >
        {maximized ? <Copy aria-hidden size={14} /> : <Square aria-hidden size={14} />}
      </button>
      <button type="button" aria-label="Close window" className={cx(button, 'hover:bg-danger hover:text-on-danger')} onClick={control('close')}>
        <X aria-hidden size={16} />
      </button>
    </div>
  )
}

export function VerticalTabs() {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  // A narrow window has no room for titles, whatever the setting says.
  const compact = useApp((s) => s.compact)
  const collapsed = useApp((s) => s.settings.verticalTabsCollapsed) || compact
  const savedWidth = useApp((s) => s.settings.sidebarWidth)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const newTab = () => void window.scb.invoke('tabs:create')
  const searchTabs = () => void window.scb.invoke('tabs:search')
  const pinnedCount = tabs.filter((tab) => tab.pinned).length
  const toggle = () => void window.scb.invoke('settings:set', { verticalTabsCollapsed: !collapsed })
  const sideBookmarks = useVerticalBookmarks()
  const showTimer = useApp((s) => s.settings.sidebarTimer)
  const folded = useApp((s) => s.settings.collapsedTabGroups)
  // The rail has no tree to fold, so everything shows there.
  const autoHide = useApp((s) => s.settings.sidebarAutoHide)
  const color = useApp((s) => s.settings.sidebarColor)
  const overPage = useApp((s) => s.settings.sidebarOverPage) && canCoverPage(window.scb.platform)
  const peek = useAutoHide(autoHide, dragWidth !== null)
  const { phase, aside } = useSidebarSlide(peek.shown, autoHide, overPage, useApp((s) => s.ready))
  /** Drawn over the page's place rather than beside it. */
  const floats = autoHide && (phase === 'moving' || (phase === 'out' && overPage))
  const hidingToolbar = useApp((s) => s.settings.toolbarAutoHide)
  const background = sidebarBackground(color)
  // Folded to a rail there's room for icons alone, which is this one's either way.
  const renewed = useFlag(NEW_SIDEBAR_FLAG) && !collapsed

  const usual = (
    <>
      {sideBookmarks && <VerticalBookmarks rail={collapsed} />}
      <div
        role="tablist"
        aria-label="Tabs"
        aria-orientation="vertical"
        onKeyDown={tabKeys(false)}
        // Like Firefox, double-clicking the empty space opens a new tab.
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) void window.scb.invoke('tabs:create')
        }}
        className="group/tabs sc-scroll-quiet flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto"
      >
        {/* Pinned tabs are tiles, a grid of the sites kept open, as Arc and Zen keep theirs. */}
        {pinnedCount > 0 && (
          <div className={cx('shrink-0', collapsed ? 'flex flex-col items-center gap-0.5 pb-2' : 'grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5 pb-2')}>
            {tabs.slice(0, pinnedCount).map((tab, index) => (
              <Tab
                key={tab.id}
                tab={tab}
                index={index}
                active={tab.id === activeId}
                split={splitIds.includes(tab.id)}
                layout={collapsed ? 'rail' : 'vertical'}
                draggingId={draggingId}
                onDragState={setDraggingId}
              />
            ))}
          </div>
        )}
        {tabs.map((tab, index) => index < pinnedCount ? null : (
          <Fragment key={tab.id}>
            {tab.group !== (tabs[index - 1]?.group ?? null) &&
              (collapsed ? (
                <div aria-hidden className="mx-3 my-1.5 h-0.5 shrink-0 bg-press" />
              ) : tab.group ? (
                <TabGroupHeader name={tab.group} tabs={tabs.filter((other) => other.group === tab.group)} layout="vertical" />
              ) : (
                // Out of a group again: a gap says so, without a heading to read.
                <div role="presentation" className="h-2 shrink-0" />
              ))}
            {/* A folded group still shows its open tab, so the page in view is never hidden. */}
            {!(tab.group && folded.includes(tab.group) && tab.id !== activeId && !collapsed) && <Tab
              tab={tab}
              index={index}
              active={tab.id === activeId}
              split={splitIds.includes(tab.id)}
              layout={collapsed ? 'rail' : 'vertical'}
              draggingId={draggingId}
              onDragState={setDraggingId}
              grouped={!!tab.group && !collapsed}
            />}
          </Fragment>
        ))}
        {collapsed ? (
          <IconButton label="New tab" shortcut="Ctrl T" className="size-9 self-center" onClick={newTab}>
            <Plus size={18} />
          </IconButton>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5">
            {/* Laid out like a tab, so the icon and text line up with the tabs above. */}
            <button
              type="button"
              onClick={newTab}
              className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-ink-nav transition-colors hover:bg-hover"
            >
              <span className="grid size-5 shrink-0 place-items-center">
                <Plus aria-hidden size={18} />
              </span>
              <span className="truncate">New tab</span>
            </button>
            {/* The two that work on the tabs above stay out of sight until the pointer or keyboard is among the tabs. */}
            <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within/tabs:opacity-100 group-hover/tabs:opacity-100 [@media(hover:none)]:opacity-100">
              <IconButton size="sm" label="Clean up tabs" onClick={() => void window.scb.invoke('tabs:cleanup')}>
                <BrushCleaning size={16} />
              </IconButton>
              <IconButton size="sm" label="Organise tabs" onClick={() => void window.scb.invoke('tabs:organise')}>
                <Layers size={16} />
              </IconButton>
            </div>
          </div>
        )}
      </div>
      <NowPlaying variant={collapsed ? 'rail' : 'sidebar'} />
      {showTimer && <SidebarTimer rail={collapsed} />}
      {collapsed && (
        <div className="shrink-0 self-center pt-1">
          <WorkspaceBar direction="column" showAdd />
        </div>
      )}
      {collapsed ? (
        <>
          <IconButton label="Search tabs" shortcut="Ctrl Shift E" className="size-9 self-center" onClick={searchTabs}>
            <Search size={18} />
          </IconButton>
          {!compact && (
            <IconButton label="Expand tabs" className="size-9 self-center" onClick={toggle}>
              <PanelLeftOpen size={18} />
            </IconButton>
          )}
        </>
      ) : (
        <div className="flex shrink-0 items-center gap-0.5 pt-1">
          <div className="min-w-0 flex-1">
            <WorkspaceBar direction="row" showAdd />
          </div>
          <IconButton size="sm" label="Search tabs" shortcut="Ctrl Shift E" onClick={searchTabs}>
            <Search size={16} />
          </IconButton>
          <IconButton size="sm" label="Collapse tabs" onClick={toggle}>
            <PanelLeftClose size={16} />
          </IconButton>
        </div>
      )}
    </>
  )

  // Hidden, only a thin strip is left, which brings the sidebar out when the pointer reaches it. It keeps
  // its place while the sidebar is over the page, so the page's own place doesn't change.
  const strip = autoHide && (phase === 'away' || floats) && (
    <div aria-hidden data-testid="sidebar-edge" onMouseEnter={peek.reveal} onMouseLeave={peek.leave} className="w-1.5 shrink-0" style={background ? { background } : undefined} />
  )
  if (phase === 'away') return strip

  return (
    <>
      {strip}
      <aside
        ref={aside}
        data-chrome-left
        aria-label="Sidebar"
        onMouseEnter={autoHide ? peek.reveal : undefined}
        onMouseLeave={autoHide ? peek.leave : undefined}
        className={cx(
          'flex flex-col gap-1.5 px-2 pt-0.5 pb-2 ease-out',
          floats ? 'absolute inset-y-0 left-0 z-10 bg-frame' : 'relative',
          // Nothing here can cast a shadow on a page, so a line marks where the sidebar ends over it.
          autoHide && overPage && 'border-r border-soft-hover',
          // One left wide on a big screen mustn't take a small window's page, or push the panels past its edge.
          collapsed ? 'w-13 shrink-0' : 'max-w-[45%] min-w-45 shrink',
          dragWidth === null && 'transition-[width] duration-(--sc-duration-base)'
        )}
        style={{ ...(collapsed ? {} : { width: dragWidth ?? savedWidth }), ...(background ? { background } : {}) }}
      >
        {!collapsed && (
          <ResizeHandle
            label="Sidebar width"
            edge="right"
            width={dragWidth ?? savedWidth}
            min={MIN_SIDEBAR}
            max={MAX_SIDEBAR}
            onWidth={setDragWidth}
            onCommit={(sidebarWidth) => {
              void window.scb.invoke('settings:set', { sidebarWidth })
              setDragWidth(null)
            }}
            onDragging={(dragging) => void window.scb.invoke('layout:resizing', dragging)}
          />
        )}
        {hidingToolbar && <WindowButtons rail={collapsed} />}
        {renewed ? <NewSidebar onCollapse={toggle} /> : usual}
      </aside>
    </>
  )
}
