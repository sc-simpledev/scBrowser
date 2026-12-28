import { ChevronRight, Eraser, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSlashSearch } from '../useSlashSearch'
import { Button, cx, IconButton, Input } from '@scbrowser/ui'
import { siteOf, type HistoryEntry } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState, NoMatches } from '../EmptyState'
import { ConfirmButton } from '../ConfirmButton'
import { PageActions } from '../PageHeader'
import { LIST, LIST_LABEL, ON_HOVER, ROW, ROW_END, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { SiteTile } from '../SiteTile'

const PAGE_SIZE = 200

const dayLabel = (time: number) => {
  const day = new Date(time).toDateString()
  const now = new Date()
  if (day === now.toDateString()) return 'Today'
  if (day === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return 'Yesterday'
  return new Date(time).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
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
  const [found, setEntries] = useState<HistoryEntry[] | null>(null)
  const entries = found ?? []
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const searched = useRef(query)
  useEffect(() => {
    searched.current = query
  }, [query])

  /** The search the rows are for, which trails the box by a moment. */
  const listed = useRef(query)
  /** How many pages back it goes, and whether there may be more. The AI's own matches are all there is. */
  const wanted = useRef(PAGE_SIZE)
  const [more, setMore] = useState(false)
  const load = useCallback(() => {
    void (async () => {
      const entries: HistoryEntry[] = []
      const { current: most } = wanted
      // As many at a time as are handed over at once.
      while (entries.length < most) {
        const next = await api().invoke('history:list', query, PAGE_SIZE, entries.length)
        entries.push(...next)
        if (next.length < PAGE_SIZE) break
      }
      // The search changed meanwhile, and its own answer is on the way.
      if (searched.current !== query) return
      listed.current = query
      setMore(entries.length >= most)
      setEntries(entries)
    })()
  }, [query])
  useEffect(() => {
    wanted.current = PAGE_SIZE
  }, [query])
  useEffect(load, [load])
  // Pages visited in other tabs meanwhile show on coming back. A search stays as it was, as the AI may have found it.
  useEffect(() => {
    if (query) return
    const again = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load, query])

  const days = Map.groupBy(entries, (entry) => dayLabel(entry.lastVisit))
  const [openSites, setOpenSites] = useState<Set<string>>(new Set())
  // A search shows every match on its own; folding is for browsing a day.
  const folding = !query.trim()
  // Two words or more read as a description, which the AI can search by.
  const describing = query.trim().split(/\s+/).length >= 2
  // Takes out just that row, so a list the AI found stays as it is.
  const remove = (url: string) => void api().invoke('history:delete', url).then(() => setEntries((current) => (current ?? []).filter((entry) => entry.url !== url)))

  // Nothing until it's read, so a full history never opens on the words for an empty one.
  if (!found) return null
  // Emptying the box after a search that found nothing isn't an empty history: the box has to stay.
  if (entries.length === 0 && !query && !listed.current && !note) return <EmptyState>Pages you visit appear here, newest first.</EmptyState>
  return (
    <>
      {/* The search, with Ask AI in it once there's a description to ask about; recaps under it. */}
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Input ref={searchBox} aria-label="Search history" placeholder="Search, or describe a page you remember" className={cx(describing && 'pr-28')} value={query} onChange={(e) => setQuery(e.target.value)} />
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
                  .then((matches) => {
                    setAsking(false)
                    // The search changed while the model thought: what it found is for words no longer there.
                    if (searched.current !== asked) return
                    setMore(false)
                    if (matches) setEntries(matches)
                    else setNote("Couldn't search with AI. Check AI setup.")
                  })
              }}
            >
              {asking ? 'Searching…' : 'Ask AI'}
            </Button>
          )}
        </div>
        <PageActions>
          <ConfirmButton disabled={entries.length === 0 && !query} confirmLabel="Clear everything?" onConfirm={() => void api().invoke('history:clear').then(load)}>
            Clear all
          </ConfirmButton>
        </PageActions>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            title="A short recap with AI of what you were doing yesterday, from page titles and addresses"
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
            title="A recap with AI of the past seven days, grouped by theme, from page titles and addresses"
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
      {entries.length === 0 && <NoMatches />}
      {[...days].map(([day, visits]) => (
        <section key={day} aria-label={day} className="flex flex-col">
          <h2 className={cx(LIST_LABEL, 'sc-page-fill sticky top-0 z-10 py-1.5')}>{day}</h2>
          <ul className={LIST}>
            {(folding ? foldBySite(visits) : visits.map((entry) => ({ kind: 'page' as const, entry }))).map((row) => {
              if (row.kind === 'page') return <VisitRow key={row.entry.url} entry={row.entry} onRemove={remove} />
              const key = `${day} ${row.host}`
              const open = openSites.has(key)
              const first = timeLabel(row.entries.at(-1)!.lastVisit)
              const last = timeLabel(row.entries[0]!.lastVisit)
              return (
                <li key={key} className="flex flex-col">
                  <div className={ROW}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() =>
                        setOpenSites((current) => {
                          const next = new Set(current)
                          if (open) next.delete(key)
                          else next.add(key)
                          return next
                        })
                      }
                      className="flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0"
                    >
                      <SiteTile name={row.host.replace(/^www\./, '')} />
                      <span className={ROW_TEXT}>
                        <span className={ROW_TITLE}>{row.host}</span>
                        {/* The span of the visits, when there is one: the newest is already at the end of the row. */}
                        <span className={ROW_META}>
                          {row.entries.length} pages{first !== last && ` from ${first}`}
                        </span>
                      </span>
                      <ChevronRight aria-hidden size={18} className={cx('shrink-0 text-ink-2 transition-transform', open && 'rotate-90')} />
                    </button>
                    {/* The page menu's Forget this site, for a site that isn't open: it asks first, the same way. */}
                    {siteOf(row.entries[0]!.url) && (
                      <span className={ON_HOVER}>
                        <IconButton size="sm" label={`Forget ${siteOf(row.entries[0]!.url)}…`} onClick={() => void api().invoke('history:forget-site', row.entries[0]!.url).then((forgotten) => forgotten && load())}>
                          <Eraser size={16} />
                        </IconButton>
                      </span>
                    )}
                    <span className={ROW_END}>{last}</span>
                  </div>
                  {open && (
                    <ul aria-label={`Pages on ${row.host}`} className="flex flex-col pl-11">
                      {row.entries.map((entry) => (
                        <VisitRow key={entry.url} entry={entry} onRemove={remove} nested />
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {more && (
        <Button
          className="self-start"
          onClick={() => {
            wanted.current += PAGE_SIZE
            load()
          }}
        >
          Show older pages
        </Button>
      )}
    </>
  )
}

function VisitRow({ entry, onRemove, nested }: { entry: HistoryEntry; onRemove: (url: string) => void; /** Under its site's row, which already names the site. */ nested?: boolean }) {
  const title = entry.title || entry.url
  return (
    <li className={cx(ROW, nested && 'min-h-10')}>
      {!nested && <SiteTile name={title} />}
      <span className={ROW_TEXT}>
        <a href={entry.url} className={cx(ROW_LINK, nested ? 'block' : ROW_TITLE)}>
          {title}
        </a>
        {!nested && <span className={ROW_META}>{hostOf(entry.url)}</span>}
      </span>
      <div className={ON_HOVER}>
        <IconButton size="sm" label="Remove from history" onClick={() => onRemove(entry.url)}>
          <X size={14} />
        </IconButton>
      </div>
      <span className={ROW_END}>{timeLabel(entry.lastVisit)}</span>
    </li>
  )
}
