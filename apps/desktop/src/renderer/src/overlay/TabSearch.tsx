import { Archive, AlarmClock, History, Pin, Search, TextSearch, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'
import { matchPutAway, matchTabs, MIN_TAB_TEXT_QUERY, PALETTE_POPUP, type PutAwayTab, type TabSearchRow, type TabTextMatch } from '@scbrowser/shared'
import { Favicon } from '../components/Favicon'
import { isComposing } from '../shared/composing'

const ROW_HEIGHT = 52
/** Pages are read after a short pause in typing, not on every key. */
const TEXT_DELAY_MS = 220

type Item = { kind: 'tab'; row: TabSearchRow } | { kind: 'text'; row: TabSearchRow; match: TabTextMatch } | { kind: 'away'; away: PutAwayTab }

const AWAY_WORDS = { closed: 'Closed', archived: 'Archived', snoozed: 'Snoozed' } as const
const AWAY_ICONS = { closed: History, archived: Archive, snoozed: AlarmClock } as const

/** Matches inside pages for the typed words, read in the main process; stale answers are dropped. */
function useTextMatches(query: string): TabTextMatch[] {
  const [matches, setMatches] = useState<TabTextMatch[]>([])
  useEffect(() => {
    const words = query.trim()
    if (words.length < MIN_TAB_TEXT_QUERY) return setMatches([])
    let current = true
    const timer = setTimeout(() => {
      void window.scbOverlay.invoke('overlay:tab-search-text', words).then((found) => current && setMatches(found))
    }, TEXT_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [query])
  return matches
}

export function TabSearch({ rows, putAway, x, y }: { rows: TabSearchRow[]; putAway: PutAwayTab[]; x: number; y: number }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const byKeyboard = useRef(false)
  const found = useMemo(() => matchTabs(query, rows), [query, rows])
  const textMatches = useTextMatches(query)
  // Title and address matches first, then words inside pages, in the order the tabs are used.
  const items = useMemo((): Item[] => {
    const byId = new Map(rows.map((row) => [row.id, row]))
    const inPages = textMatches.flatMap((match) => {
      const row = byId.get(match.id)
      return row ? [{ kind: 'text' as const, row, match }] : []
    })
    const away = matchPutAway(query, putAway).map((one) => ({ kind: 'away' as const, away: one }))
    return [...found.map((row) => ({ kind: 'tab' as const, row })), ...inPages.toSorted((a, b) => b.row.lastActiveAt - a.row.lastActiveAt), ...away]
  }, [found, textMatches, rows, putAway, query])
  // Closing a row can leave the selection past the end.
  const current = Math.min(selected, Math.max(0, items.length - 1))
  const firstText = items.findIndex((item) => item.kind === 'text')
  const firstAway = items.findIndex((item) => item.kind === 'away')

  /** `back` for Escape, which gives the keys to what had them. A press somewhere else has them already. */
  const close = (back: boolean) => void window.scbOverlay.invoke('overlay:tab-search-close', back)
  const pick = (item: Item | undefined) => {
    if (!item) return
    if (item.kind === 'away') void window.scbOverlay.invoke('overlay:tab-search-reopen', item.away.key)
    else if (item.kind === 'text') void window.scbOverlay.invoke('overlay:tab-search-pick', item.row.id, query.trim())
    else void window.scbOverlay.invoke('overlay:tab-search-pick', item.row.id)
  }

  useEffect(() => {
    inputRef.current?.focus()
    const away = () => close(false)
    window.addEventListener('blur', away)
    return () => window.removeEventListener('blur', away)
  }, [])

  // Only the keyboard scrolls the list: following the pointer would move rows out from under it.
  useEffect(() => {
    if (byKeyboard.current) listRef.current?.querySelector(`[data-item="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return (
    <div
      role="dialog"
      aria-label="Search tabs"
      className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden"
      style={{ left: x, top: y, width: PALETTE_POPUP.width, maxWidth: `calc(100vw - ${x + PALETTE_POPUP.inset}px)`, height: PALETTE_POPUP.height, maxHeight: `calc(100vh - ${y + PALETTE_POPUP.inset}px)` }}
    >
      <Search aria-hidden size={18} className="pointer-events-none absolute top-4.25 left-4.5 text-ink-2" />
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded
        // The keys stay here, so a screen reader is told which row the arrows are on.
        aria-controls={listId}
        aria-activedescendant={items.length > 0 ? `${listId}-${current}` : undefined}
        aria-label="Search tabs"
        placeholder="Search tabs and the words in them"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setSelected(0)
        }}
        onKeyDown={(e) => {
          if (isComposing(e)) return
          if (e.key === 'Escape') close(true)
          if (e.key === 'Enter') pick(items[current])
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            byKeyboard.current = true
            if (items.length > 0) setSelected((current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
          }
        }}
        className="h-13 shrink-0 bg-transparent pr-4 pl-12 text-md text-ink outline-none"
      />
      <ul ref={listRef} id={listId} role="listbox" aria-label="Tabs" className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto p-1.5">
        {items.length === 0 && (
          <li className="px-3 py-2 text-ink-2">{query.trim().length >= MIN_TAB_TEXT_QUERY ? 'No tab has those words.' : 'No matching tabs.'}</li>
        )}
        {items.map((item, index) => {
          if (item.kind === 'away') {
            const { away } = item
            const Icon = AWAY_ICONS[away.kind]
            return (
              <li key={away.key} role="presentation" className="contents">
                {index === firstAway && (
                  <div role="presentation" className="px-3 pt-3 pb-1 text-xs text-ink-2">
                    Closed and put away
                  </div>
                )}
                <div
                  role="option"
                  id={`${listId}-${index}`}
                  data-item={index}
                  aria-selected={index === current}
                  aria-label={`${away.title}, ${AWAY_WORDS[away.kind].toLowerCase()}`}
                  style={{ minHeight: ROW_HEIGHT }}
                  onMouseMove={(e) => {
                    if (e.movementX === 0 && e.movementY === 0) return
                    byKeyboard.current = false
                    setSelected(index)
                  }}
                  onClick={() => pick(item)}
                  className={cx('flex items-center gap-3 rounded-sm px-3 py-1', index === current && 'bg-soft')}
                >
                  <span className="grid size-4.5 shrink-0 place-items-center text-ink-2">
                    <Icon aria-hidden size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ink-nav">{away.title}</span>
                    <span className="block truncate text-xs text-ink-2">{away.url}</span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-2">{index === current ? 'Reopen' : AWAY_WORDS[away.kind]}</span>
                </div>
              </li>
            )
          }
          const { row } = item
          return (
            <li key={`${item.kind}:${row.id}`} role="presentation" className="contents">
              {index === firstText && (
                <div role="presentation" className="flex items-center gap-2 px-3 pt-3 pb-1 text-xs text-ink-2">
                  <TextSearch aria-hidden size={14} />
                  In pages
                </div>
              )}
              <div
                role="option"
                id={`${listId}-${index}`}
                data-item={index}
                aria-selected={index === current}
                style={{ minHeight: ROW_HEIGHT }}
                // Rows sliding under a still pointer fire mouse events too; only real movement counts.
                onMouseMove={(e) => {
                  if (e.movementX === 0 && e.movementY === 0) return
                  byKeyboard.current = false
                  setSelected(index)
                }}
                onClick={() => pick(item)}
                className={cx('group flex items-center gap-3 rounded-sm px-3 py-1', index === current && 'bg-soft')}
              >
                <Favicon url={row.faviconUrl} pageUrl={row.url} isLoading={row.isLoading} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{row.title}</span>
                  {item.kind === 'text' ? (
                    <span className="block truncate text-xs text-ink-2">
                      {item.match.before}
                      <mark className="bg-transparent font-semibold text-ink">{item.match.match}</mark>
                      {item.match.after}
                    </span>
                  ) : (
                    <span className="block truncate text-xs text-ink-2">{row.url}</span>
                  )}
                </span>
                {item.kind === 'text' && item.match.count > 1 && <span className="shrink-0 text-xs text-ink-2 tabular-nums">{item.match.count >= 99 ? '99+' : item.match.count} matches</span>}
                {row.workspaceName && <span className="max-w-28 shrink-0 truncate text-xs text-ink-2">{row.workspaceName}</span>}
                {row.pinned && <Pin role="img" aria-label="Pinned" size={16} className="shrink-0 text-ink-2" />}
                {row.muted ? (
                  <VolumeX role="img" aria-label="Muted" size={16} className="shrink-0 text-ink-2" />
                ) : (
                  row.audible && <Volume2 role="img" aria-label="Playing sound" size={16} className="shrink-0 text-accent-ink" />
                )}
                {item.kind === 'tab' && (
                  <button
                    type="button"
                    aria-label={`Close ${row.title}`}
                    // The keys stay in the search box: the row, and this button with it, is about to go.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation()
                      void window.scbOverlay.invoke('overlay:tab-search-remove', row.id)
                    }}
                    className={cx('grid size-7 shrink-0 place-items-center rounded-sm text-ink-2 transition-[background-color,opacity] hover:bg-hover focus-visible:opacity-100', index === current ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
                  >
                    <X aria-hidden size={16} />
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
