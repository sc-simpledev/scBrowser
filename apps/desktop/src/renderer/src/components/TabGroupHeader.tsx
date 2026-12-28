import { ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'
import type { TabState } from '@scbrowser/shared'
import { isComposing } from '../shared/composing'
import { useApp } from '../state/app'
import { useTabDrop } from '../state/useTabDrop'
import { Favicon } from './Favicon'

/** How many of a folded group's tabs show as icons after its name. */
const FOLDED_ICONS = 3

/** Folds a group down to its name, or opens it again. */
export function toggleGroup(name: string) {
  const collapsed = useApp.getState().settings.collapsedTabGroups
  void window.scb.invoke('settings:set', { collapsedTabGroups: collapsed.includes(name) ? collapsed.filter((other) => other !== name) : [...collapsed, name] })
}

/**
 * A group's name above its tabs. Clicking folds it, double-clicking or Rename edits the name in
 * place, and right-clicking has the rest. Folded, it shows its first few tabs' icons, so what's
 * inside still shows without a count.
 */
export function TabGroupHeader({ name, tabs, layout }: { name: string; tabs: TabState[]; layout: 'vertical' | 'horizontal' | 'card' | 'card-across' }) {
  const collapsed = useApp((s) => s.settings.collapsedTabGroups.includes(name))
  // Own keys only: a group called "constructor" would otherwise find one on every object.
  const colour = useApp((s) => (Object.hasOwn(s.settings.tabGroupColours, name) ? s.settings.tabGroupColours[name] : undefined))
  const count = tabs.length
  /** On a card, of the new sidebar's or the new topbar's, it's the card's title. */
  const onCard = layout === 'card' || layout === 'card-across'
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  // A double-click renames, so a single click waits a moment before folding.
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Enter or Escape takes the box away, and its blur can follow: only the first of them counts.
  const finished = useRef(false)
  // A tab let go on the name joins the group, the only way in while it's folded. On a card, the card's own top takes it.
  const { over, drops } = useTabDrop((tab) => !tab.pinned && tab.group !== name && void window.scb.invoke('tabs:set-group', tab.id, name))

  const startRename = () => {
    clearTimeout(pending.current)
    finished.current = false
    setDraft(name)
    setEditing(true)
  }
  const finish = (save: boolean) => {
    if (finished.current) return
    finished.current = true
    setEditing(false)
    if (save && draft.trim() && draft.trim() !== name) void window.scb.invoke('tabs:rename-group', name, draft.trim())
  }

  if (editing) {
    return (
      <input
        autoFocus
        aria-label="Group name"
        value={draft}
        maxLength={60}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (isComposing(e) || (e.key !== 'Enter' && e.key !== 'Escape')) return
          finish(e.key === 'Enter')
          void window.scb.invoke('page:focus')
        }}
        className={cx(
          'sc-no-drag shrink-0 rounded-sm border border-outline bg-page px-2 text-xs text-ink',
          layout === 'vertical' ? 'mt-1.5 h-7.5 w-full' : layout === 'card' ? 'h-8 min-w-0 flex-1' : layout === 'card-across' ? 'h-8 w-32' : 'mx-1 h-7.5 w-32'
        )}
      />
    )
  }
  // On a card it comes after the name, and only when there's something to say: folded, or about to be.
  const chevron = (
    <ChevronRight
      aria-hidden
      size={14}
      className={cx(
        'shrink-0 transition-[transform,opacity] duration-(--sc-duration-fast)',
        !collapsed && 'rotate-90',
        onCard && !collapsed && 'opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100 [@media(hover:none)]:opacity-100'
      )}
    />
  )
  return (
    <button
      type="button"
      {...(layout === 'card' ? {} : drops)}
      aria-expanded={!collapsed}
      aria-label={`${name} group, ${count} ${count === 1 ? 'tab' : 'tabs'}`}
      title={collapsed ? `${name}: ${count} ${count === 1 ? 'tab' : 'tabs'}` : name}
      onClick={(e) => {
        clearTimeout(pending.current)
        if (e.detail > 1) return
        pending.current = setTimeout(() => toggleGroup(name), 220)
      }}
      onDoubleClick={startRename}
      onContextMenu={(e) => {
        e.preventDefault()
        void window.scb.invoke('tabs:group-menu', name).then((picked) => picked === 'rename' && startRename())
      }}
      className={cx(
        'sc-no-drag flex shrink-0 items-center gap-1.5 rounded-sm transition-colors hover:bg-hover',
        over && layout !== 'card' && 'outline-2 -outline-offset-2 outline-accent',
        // In the new sidebar it gives the button beside it its room.
        onCard ? 'h-8 px-2 text-left text-sm font-medium text-ink-nav' : 'text-xs text-ink-2',
        layout === 'card' ? 'min-w-0 flex-1 shrink!' : layout === 'card-across' ? (collapsed ? 'max-w-52' : 'max-w-40') : layout === 'vertical' ? 'mt-1.5 h-7.5 w-full px-2' : cx('mx-1 h-7.5 shrink-0 bg-hover px-2.5 text-ink-nav hover:bg-press', collapsed ? 'max-w-52' : 'max-w-36')
      )}
    >
      {!onCard && chevron}
      {colour && <span aria-hidden data-group-colour={colour} className="size-2.5 shrink-0 rounded-xs" style={{ background: `var(--sc-group-${colour})` }} />}
      <span className="min-w-0 truncate">{name}</span>
      {onCard && chevron}
      {collapsed && (
        <span aria-hidden data-testid="folded-icons" className="ml-1 flex shrink-0 items-center gap-1 opacity-80">
          {tabs.slice(0, FOLDED_ICONS).map((tab) => (
            <Favicon key={tab.id} url={tab.faviconUrl} pageUrl={tab.url} isLoading={false} small />
          ))}
          {count > FOLDED_ICONS && <span>…</span>}
        </span>
      )}
    </button>
  )
}
