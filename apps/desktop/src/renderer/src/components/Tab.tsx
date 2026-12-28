import { Moon, Volume2, VolumeX, X } from 'lucide-react'
import { type CSSProperties, type DragEvent, useCallback, useEffect, useRef } from 'react'
import { cx } from '@scbrowser/ui'
import { canGroupTabs, CONTAINERS, containerColour, isNewTabUrl, tabDragStep, type TabState } from '@scbrowser/shared'
import { useApp } from '../state/app'
import { useOverlay } from '../state/overlay'
import { useTabs } from '../state/tabs'
import { endTabDrag, holdOnto, letGoOf, pressTab, startTabDrag, useTabDrag } from '../state/tabDrag'
import { Favicon } from './Favicon'
import { oneTabsKeys } from './tabKeys'

const fullTitle = (tab: TabState) => tab.title || (isNewTabUrl(tab.url) ? 'New tab' : tab.url)
/** A title tidied by the AI when there is one; the full one shows on hover. */
const tabTitle = (tab: TabState) => tab.shortTitle || fullTitle(tab)

const HOVER_CARD_DELAY_MS = 600

/** Where a tab is, in a word: the site's host, or scTerra for its own pages. */
function placeOf(url: string): string {
  if (isNewTabUrl(url)) return 'New tab'
  if (url.startsWith('sc://')) return 'scTerra'
  try {
    return new URL(url).host.replace(/^www\./, '') || url
  } catch {
    return url
  }
}

const memoryText = (kb: number) => (kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(kb / 1024))} MB`)

/** The second line of a side tab's hover card: where it is, and what it's costing. */
function cardDetail(tab: TabState, memoryKb: number | null): string {
  const parts = [placeOf(tab.url)]
  if (tab.isSleeping) parts.push('Sleeping')
  else if (memoryKb) parts.push(`${memoryText(memoryKb)} memory`)
  if (tab.muted) parts.push('Muted')
  return parts.join(' · ')
}

/**
 * A small card beside a side tab after the pointer rests on it: the whole title, the site and how
 * much memory it uses. Drawn in the overlay like tooltips, so it clears the moment the pointer moves on.
 */
function useHoverCard(tab: TabState, enabled: boolean, placement: 'right' | 'below', withPreview: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const shown = useRef(false)
  /** Still under the pointer, checked once the memory figure comes back. */
  const inside = useRef(false)
  const current = useRef(tab)
  current.current = tab
  const hide = useCallback(() => {
    clearTimeout(timer.current)
    inside.current = false
    if (!shown.current) return
    shown.current = false
    useOverlay.getState().setTooltip(null)
  }, [])
  useEffect(() => hide, [hide])
  const show = (element: HTMLElement) => {
    clearTimeout(timer.current)
    if (!enabled) return
    inside.current = true
    timer.current = setTimeout(async () => {
      const latest = current.current
      const [memory, image] = await Promise.all([
        latest.isSleeping ? null : window.scb.invoke('tabs:memory', latest.id).catch(() => null),
        withPreview ? window.scb.invoke('tabs:preview', latest.id).catch(() => null) : null
      ])
      if (!element.isConnected || !inside.current) return
      const { x, y, width, height } = element.getBoundingClientRect()
      shown.current = true
      useOverlay.getState().setTooltip({ anchor: { x, y, width, height }, label: fullTitle(latest), detail: cardDetail(latest, memory), placement, ...(image ? { image } : {}) })
    }, HOVER_CARD_DELAY_MS)
  }
  return { show, hide }
}

interface TabProps {
  tab: TabState
  active: boolean
  /** Showing beside the active tab in split view. */
  split: boolean
  layout: 'horizontal' | 'vertical' | 'rail'
  index: number
  draggingId: number | null
  onDragState: (id: number | null) => void
  /** In a group down the side: set in under the group's name, with a line down the group's edge. */
  grouped?: boolean
  /** Only its icon follows the pointer when it's dragged, beside it, so what it could be dropped on stays in sight. */
  dragIcon?: boolean
  /** A quiet fill of its own while it isn't open, as pinned tabs down the side have, so an icon alone still reads as something to press. */
  tile?: boolean
}

/** Shows when a tab has sound or is muted, and switches that with a click. */
function AudioButton({ tab, corner }: { tab: TabState; corner: boolean }) {
  if (!tab.audible && !tab.muted) return null
  const Icon = tab.muted ? VolumeX : Volume2
  return (
    <button
      type="button"
      aria-label={tab.muted ? 'Unmute tab' : 'Mute tab'}
      title={tab.muted ? 'Unmute tab' : 'Mute tab'}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => void window.scb.invoke('tabs:mute', tab.id, !tab.muted)}
      className={cx(
        'grid shrink-0 place-items-center rounded-sm transition-colors hover:bg-hover',
        tab.muted ? 'text-ink-2' : 'text-accent-ink',
        // Tabs that are only an icon carry it on a corner.
        corner ? 'absolute top-0.5 right-0.5 size-4.5 rounded-xs bg-page' : 'size-6 @max-[64px]:hidden'
      )}
    >
      <Icon aria-hidden size={corner ? 10 : 13} />
    </button>
  )
}

/** The rail has no room for a button, so the favicon turns into an X when the pointer is on it. */
function FaviconCloseButton({ tab, active, onClose }: { tab: TabState; active: boolean; onClose: () => void }) {
  return (
    <span className="group/icon relative grid size-5 shrink-0 place-items-center">
      <span className="grid place-items-center group-hover/icon:opacity-0 group-focus-within/icon:opacity-0">
        <Favicon url={tab.faviconUrl} pageUrl={tab.url} isLoading={tab.isLoading} />
      </span>
      <button
        type="button"
        aria-label="Close tab"
        tabIndex={active ? 0 : -1}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={onClose}
        className="absolute -inset-0.5 grid place-items-center rounded-sm bg-soft-hover text-ink opacity-0 transition-opacity group-hover/icon:opacity-100 focus-visible:opacity-100"
      >
        <X size={14} />
      </button>
    </span>
  )
}

export function Tab({ tab, active, split, layout, index, draggingId, onDragState, grouped = false, dragIcon = false, tile = false }: TabProps) {
  const close = () => void window.scb.invoke('tabs:close', tab.id)
  const side = layout !== 'horizontal'
  const iconOnly = tab.pinned || layout === 'rail'
  const container = CONTAINERS.find((c) => c.id === tab.container)
  const sleepButton = useApp((s) => s.settings.tabSleepButton) && !iconOnly && !tab.isSleeping
  const groupColour = useApp((s) => (tab.group && Object.hasOwn(s.settings.tabGroupColours, tab.group) ? s.settings.tabGroupColours[tab.group] : undefined))
  const inset = grouped && layout === 'vertical' && !tab.pinned ? 18 : 0
  // Side tabs get a hover card; across the top, the title is already most of what's there, unless it brings a picture of the page.
  const previews = useApp((s) => s.settings.tabPreviews)
  const card = useHoverCard(tab, side || previews, side ? 'right' : 'below', previews)
  // Picked with Ctrl or Shift, along with others.
  const picked = useTabs((s) => s.selected.length > 1 && s.selected.includes(tab.id))
  // Another tab is held on this one, to go in a group with it.
  const joining = useTabDrag((s) => s.onto === tab.id)
  const draggedOver = (e: DragEvent) => {
    if (draggingId === null) return
    e.preventDefault()
    if (draggingId === tab.id) return holdOnto(null)
    const rect = e.currentTarget.getBoundingClientRect()
    // Pinned side tabs sit in rows, where it's across that counts.
    const along = side && !(tab.pinned && layout === 'vertical') ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width
    const dragged = useTabs.getState().tabs.find((other) => other.id === draggingId)
    const from = Number(e.currentTarget.closest('[role="tablist"]')?.querySelector(`[data-tab-id="${draggingId}"]`)?.getAttribute('data-index'))
    const step = tabDragStep(canGroupTabs(dragged, tab), from, index, along)
    holdOnto(step === 'group' ? tab.id : null)
    if (step === 'move') void window.scb.invoke('tabs:move', draggingId, index)
  }

  return (
    <div
      role="tab"
      aria-selected={active}
      // Only its icon shows when pinned or in the narrow rail, so the title is its name.
      aria-label={iconOnly ? fullTitle(tab) : undefined}
      tabIndex={active ? 0 : -1}
      onKeyDown={(e) => oneTabsKeys(e, () => void window.scb.invoke('tabs:activate', tab.id), close)}
      title={side || previews ? undefined : fullTitle(tab)}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        const icon = e.currentTarget.firstElementChild
        if (dragIcon && icon) e.dataTransfer.setDragImage(icon, -12, -8)
        card.hide()
        onDragState(tab.id)
        void startTabDrag(tab.id)
      }}
      onDragEnd={() => {
        onDragState(null)
        endTabDrag()
      }}
      onPointerEnter={(e) => card.show(e.currentTarget)}
      onPointerLeave={card.hide}
      // Coming in counts as well as moving: a pointer that stops as it arrives sends no more moves.
      onDragEnter={draggedOver}
      onDragOver={draggedOver}
      onDragLeave={(e) => {
        if (draggingId !== null && !e.currentTarget.contains(e.relatedTarget as Node | null)) letGoOf(tab.id)
      }}
      onDrop={(e) => {
        if (draggingId === null) return
        e.preventDefault()
        if (joining) void window.scb.invoke('tabs:group-with', draggingId, tab.id)
      }}
      data-tab-id={tab.id}
      data-index={index}
      data-row={layout === 'horizontal' ? tab.id : undefined}
      onMouseDown={(e) => {
        card.hide()
        if (e.button !== 0) return
        // Ctrl (⌘ on a Mac) or Shift picks tabs to act on together, without leaving the open one.
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
          e.preventDefault()
          useTabs.getState().pick(tab.id, e.shiftKey)
          return
        }
        useTabs.getState().clearSelection()
        pressTab(tab.id)
        void window.scb.invoke('tabs:activate', tab.id)
      }}
      onAuxClick={(e) => {
        if (e.button === 1) close()
      }}
      onContextMenu={() => {
        card.hide()
        const { selected } = useTabs.getState()
        if (selected.length > 1 && selected.includes(tab.id)) void window.scb.invoke('tabs:selection-menu', selected)
        else void window.scb.invoke('tabs:context-menu', tab.id)
      }}
      data-picked={picked || undefined}
      data-active={active || undefined}
      data-joining={joining || undefined}
      data-grouped={(grouped && layout === 'vertical' && !tab.pinned) || undefined}
      style={{
        ...(inset > 0 ? { marginLeft: inset, width: `calc(100% - ${inset}px)` } : {}),
        ...(groupColour ? ({ '--sc-group-line': `var(--sc-group-${groupColour})` } as CSSProperties) : {})
      }}
      className={cx(
        'sc-no-drag group @container relative flex items-center',
        'transition-[background-color,color,box-shadow] duration-(--sc-duration-fast)',
        'rounded-md',
        // Across the top, quiet lines part the tabs that aren't open (sc-htab in index.css).
        layout === 'horizontal' && !tile && 'sc-htab',
        // A size container has no width of its own to offer the strip, so it says how wide it would like to be.
        layout === 'horizontal' && !tab.pinned && 'min-w-10 flex-[0_1_224px] gap-2.5 pr-1.5 pl-3 [contain-intrinsic-inline-size:224px]',
        layout === 'horizontal' && tab.pinned && 'w-11 shrink-0 justify-center',
        layout === 'horizontal' && 'h-9',
        tile && !active && 'bg-tile hover:bg-soft-hover',
        layout === 'vertical' && !tab.pinned && 'h-9 w-full shrink-0 gap-2.5 pr-1.5 pl-2.5',
        // A pinned tile has a quiet fill of its own, so an icon alone still reads as something to press.
        layout === 'vertical' && tab.pinned && 'h-10 w-full justify-center',
        layout === 'vertical' && tab.pinned && !active && 'bg-tile hover:bg-soft-hover',
        layout === 'rail' && 'size-9 shrink-0 justify-center self-center',
        draggingId === tab.id && 'opacity-50',
        (picked || joining) && 'outline-2 -outline-offset-2 outline-accent',
        active
          ? 'sc-open font-semibold'
          : picked || joining
            ? 'bg-accent-soft text-on-accent-soft'
            : split
              ? 'bg-hover text-ink'
              : 'text-ink-nav hover:bg-hover'
        // The open tab takes the page's own colour, so the two read as one thing.
      )}
    >
      {layout === 'rail' && !tab.pinned ? (
        <FaviconCloseButton tab={tab} active={active} onClose={close} />
      ) : layout === 'vertical' && !tab.pinned ? (
        // The same box as the New tab row's icon, so the two line up.
        <span className="grid size-5 shrink-0 place-items-center">
          <Favicon url={tab.faviconUrl} pageUrl={tab.url} isLoading={tab.isLoading} />
        </span>
      ) : (
        <Favicon url={tab.faviconUrl} pageUrl={tab.url} isLoading={tab.isLoading} />
      )}
      {!iconOnly && (
        <span className={cx('min-w-0 flex-1 truncate @max-[64px]:hidden', tab.isSleeping && 'text-ink-2')}>
          {tabTitle(tab)}
        </span>
      )}
      {container && (
        <span
          role="img"
          aria-label={`${container.name} container`}
          title={`${container.name} container`}
          className={cx('size-2.5 shrink-0 rounded-xs', iconOnly && 'absolute right-1 bottom-1')}
          style={{ backgroundColor: containerColour(container.hue) }}
        />
      )}
      <AudioButton tab={tab} corner={iconOnly} />
      {!iconOnly && (
        // Laid over the title's end until the pointer or keyboard is here, so a title has the whole tab to be read in.
        <span
          className={cx(
            'flex shrink-0 items-center gap-0.5 @max-[64px]:hidden',
            !active && 'absolute right-1.5 opacity-0 group-focus-within:static group-focus-within:opacity-100 group-hover:static group-hover:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100'
          )}
        >
          {sleepButton && (
            <button
              type="button"
              aria-label="Sleep tab"
              tabIndex={active ? 0 : -1}
              title="Sleep tab, to free its memory"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => void window.scb.invoke('tabs:sleep', tab.id)}
              className="flex size-6 shrink-0 items-center justify-center rounded-sm text-ink-2 hover:bg-hover hover:text-ink @max-[96px]:hidden"
            >
              <Moon size={14} />
            </button>
          )}
          <button
            type="button"
            aria-label="Close tab"
            // The open tab is the one stop on the way through; the rest are reached with the arrow keys, and closed with Delete.
            tabIndex={active ? 0 : -1}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={close}
            className="flex size-6 shrink-0 items-center justify-center rounded-sm text-ink-2 hover:bg-hover hover:text-ink"
          >
            <X size={14} />
          </button>
        </span>
      )}
    </div>
  )
}
