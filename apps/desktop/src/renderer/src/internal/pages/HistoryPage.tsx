import { ChevronRight, Eraser, History, Search, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSlashSearch } from '../useSlashSearch'
import { Button, cx, IconButton, Input } from '@scbrowser/ui'
import { siteOf, type HistoryEntry } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState, NoMatches } from '../EmptyState'
import { ConfirmButton } from '../ConfirmButton'
import { PageActions } from '../PageHeader'
import { LIST, LIST_LABEL, ON_HOVER, ROW, ROW_LINK } from '../lists'

const PAGE_SIZE = 200

const dayLabel = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const timeLabel = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** A site visited this many times in a day folds under one row, so a long day isn't a wall of rows. */
const FOLD_FROM = 3

type DayRow = { kind: 'page'; entry: HistoryEntry } | { kind: 'site'; host: string; entries: HistoryEntry[] }

/** A day's visits with repeated sites folded together, each at the place of its newest visit. */
export function foldBySite(visits: HistoryEntry[]): DayRow[] {
  const byHost = Map.groupBy(visits, (entry) => hostOf(entry.url))
  const placed = new Set<string>()
  const rows: DayRow[] = []
  for (const entry of visits) {
    const host = hostOf(entry.url)
    const same = byHost.get(host) ?? []
    if (host && same.length >= FOLD_FROM) {
      if (placed.has(host)) continue
      placed.add(host)
      rows.push({ kind: 'site', host, entries: same })
    } else rows.push({ kind: 'page', entry })
  }
  return rows
}

export function HistoryPage() {
  const searchBox = useRef<HTMLInputElement>(null)
  useSlashSearch(searchBox)
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const searched = useRef(query)
  useEffect(() => {
    searched.current = query
  }, [query])

  const load = useCallback(() => {
    void api().invoke('history:list', query, PAGE_SIZE, 0).then(setEntries)
  }, [query])
  useEffect(load, [load])

  const days = Map.groupBy(entries, (entry) => dayLabel(entry.lastVisit))
  const [openSites, setOpenSites] = useState<Set<string>>(new Set())
  // A search shows every match on its own; folding is for browsing a day.
  const folding = !query.trim()
  // Two words or more read as a description, which the AI can search by.
  const describing = query.trim().split(/\s+/).length >= 2
  // Takes out just that row, so a list the AI found stays as it is.
  const remove = (url: string) => void api().invoke('history:delete', url).then(() => setEntries((current) => current.filter((entry) => entry.url !== url)))

  return (
    <>
      {/* The search, with Ask AI in it once there's a description to ask about; recaps quieter under it. */}
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <Search aria-hidden size={15} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-faint" />
            <Input ref={searchBox} aria-label="Search history" placeholder="Search, or describe a page you remember" className={cx('h-9 w-full pl-9', describing && 'pr-28')} value={query} onChange={(e) => setQuery(e.target.value)} />
            {describing && (
              <Button
                size="sm"
                disabled={asking}
                className="absolute top-1/2 right-1 -translate-y-1/2"
                title="Finds pages from a description, sending the model your words and dates, never your history"
                onClick={() => {
                  const asked = query
                  setAsking(true)
                  setNote(null)
                  void api()
                    // The service takes up to 500 characters and turns down more.
                    .invoke('history:ask', asked.slice(0, 500))
                    .catch(() => null)
                    .then((found) => {
                      setAsking(false)
                      // The search changed while the model thought: what it found is for words no longer there.
                      if (searched.current !== asked) return
                      if (found) setEntries(found)
                      else setNote("Couldn't search with AI. Check AI settings.")
                    })
                }}
              >
                <Sparkles aria-hidden size={12} strokeWidth={1.75} />
                {asking ? 'Searching…' : 'Ask AI'}
              </Button>
            )}
          </label>
        </div>
        <PageActions>
          <ConfirmButton className="h-9 shrink-0" disabled={entries.length === 0} confirmLabel="Clear everything?" onConfirm={() => void api().invoke('history:clear').then(load)}>
            Clear all
          </ConfirmButton>
        </PageActions>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 flex items-center gap-1 text-xs text-text-faint">
            <Sparkles aria-hidden size={12} strokeWidth={1.75} />
            Recap with AI
          </span>
          <Button
            size="sm"
            title="A short recap of what you were doing yesterday, from page titles and addresses"
            onClick={() => {
              setNote(null)
              void api()
                .invoke('history:recap')
                .then((started) => !started && setNote("There's nothing from yesterday to recap, or no AI model is chosen yet."))
            }}
          >
            Recap yesterday
          </Button>
          <Button
            size="sm"
            title="A recap of the past seven days, grouped by theme, from page titles and addresses"
            onClick={() => {
              setNote(null)
              void api()
                .invoke('history:recap', 'week')
                .then((started) => !started && setNote("There's nothing from the past week to recap, or no AI model is chosen yet."))
            }}
          >
            Recap my week
          </Button>
        </div>
      </div>
      {note && (
        <p role="alert" className="text-danger">
          {note}
        </p>
      )}
      {entries.length === 0 && (query ? <NoMatches /> : <EmptyState icon={History} title="No history yet">Pages you visit appear here, newest first.</EmptyState>)}
      {[...days].map(([day, visits]) => (
        <section key={day} aria-label={day} className="flex flex-col gap-2">
          <h2 className={cx(LIST_LABEL, 'sticky top-0 z-10 -mx-1 bg-surface px-1 py-1.5')}>{day}</h2>
          <ul className={LIST}>
            {(folding ? foldBySite(visits) : visits.map((entry) => ({ kind: 'page' as const, entry }))).map((row) => {
              if (row.kind === 'page') return <VisitRow key={row.entry.url} entry={row.entry} onRemove={remove} />
              const key = `${day} ${row.host}`
              const open = openSites.has(key)
              const first = timeLabel(row.entries.at(-1)!.lastVisit)
              const last = timeLabel(row.entries[0]!.lastVisit)
              return (
                <li key={key} className="flex flex-col first:rounded-t-[inherit] last:rounded-b-[inherit]">
                  <div className="group flex items-center rounded-[inherit] transition-colors hover:bg-surface-hover">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenSites((current) => {
                      const next = new Set(current)
                      if (open) next.delete(key)
                      else next.add(key)
                      return next
                    })}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-[inherit] px-3 text-left"
                  >
                    <span className="w-16 shrink-0 text-xs text-text-faint tabular-nums">{last}</span>
                    <ChevronRight aria-hidden size={14} strokeWidth={2} className={cx('-mx-0.5 shrink-0 text-text-faint transition-transform', open && 'rotate-90')} />
                    <span className="truncate font-medium">{row.host}</span>
                    <span className="shrink-0 text-xs text-text-faint tabular-nums">{row.entries.length} pages</span>
                    {/* The span of the visits, when there is one: the newest is already at the start of the row. */}
                    {first !== last && <span className="ml-auto min-w-0 max-w-60 truncate text-xs text-text-faint tabular-nums">from {first}</span>}
                  </button>
                  {/* The page menu's Forget this site, for a site that isn't open: it asks first, the same way. */}
                  {siteOf(row.entries[0]!.url) && (
                    <span className={cx(ON_HOVER, 'pr-2')}>
                      <IconButton size="sm" label={`Forget ${siteOf(row.entries[0]!.url)}…`} onClick={() => void api().invoke('history:forget-site', row.entries[0]!.url).then((forgotten) => forgotten && load())}>
                        <Eraser size={13} strokeWidth={1.75} />
                      </IconButton>
                    </span>
                  )}
                  </div>
                  {open && (
                    <ul aria-label={`Pages on ${row.host}`} className="flex flex-col border-t border-border bg-bg/60 py-1 pl-[5.25rem]">
                      {row.entries.map((entry) => (
                        <VisitRow key={entry.url} entry={entry} onRemove={remove} hideHost nested />
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}

function VisitRow({ entry, onRemove, hideHost, nested }: { entry: HistoryEntry; onRemove: (url: string) => void; hideHost?: boolean; /** Inside a folded site, which draws its own box. */ nested?: boolean }) {
  return (
    <li className={nested ? 'group relative flex min-h-9 items-center gap-3 rounded-md pr-3 pl-2 hover:bg-surface-hover' : ROW}>
      {!nested && <span className="w-16 shrink-0 text-xs text-text-faint tabular-nums">{timeLabel(entry.lastVisit)}</span>}
      <a href={entry.url} className={cx(ROW_LINK, 'min-w-0 flex-1')}>
        {entry.title || entry.url}
      </a>
      {nested && <span className="shrink-0 text-xs text-text-faint tabular-nums">{timeLabel(entry.lastVisit)}</span>}
      {!hideHost && <span className="min-w-0 max-w-60 truncate text-xs text-text-faint">{hostOf(entry.url)}</span>}
      <div className={ON_HOVER}>
        <IconButton size="sm" label="Remove from history" onClick={() => onRemove(entry.url)}>
          <X size={12} strokeWidth={2} />
        </IconButton>
      </div>
    </li>
  )
}
