import { ChevronDown, RefreshCw, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Button, cx, IconButton, Input, Select } from '@scbrowser/ui'
import { intervalLabel, watchNumber, wordChanges, WATCH_INTERVALS, type PageWatch, type WatchInterval, type WordChange } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState } from '../EmptyState'
import { LIST, ON_HOVER, ROW, ROW_LINK, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageActions } from '../PageHeader'
import { SiteTile } from '../SiteTile'
import { siteLabel } from '../../shared/urls'
import { isComposing } from '../../shared/composing'

type Watch = Omit<PageWatch, 'lastText'>

const when = (time: number) => {
  const minutes = Math.round((Date.now() - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** The watched number over time, as a small line with its lowest and highest. */
function History({ watch }: { watch: Watch }) {
  const points = watch.history ?? []
  if (points.length < 2) return null
  const values = points.map((point) => point.value)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const span = high - low || 1
  const first = points[0]!.at
  const width = Math.max(1, points.at(-1)!.at - first)
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${(((point.at - first) / width) * 240).toFixed(1)},${(36 - ((point.value - low) / span) * 32).toFixed(1)}`).join(' ')
  const target = watch.target
  const targetY = target && target.value >= low && target.value <= high ? 36 - ((target.value - low) / span) * 32 : null
  const date = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
      <svg role="img" aria-label={`From ${points[0]!.value} on ${date(first)} to ${points.at(-1)!.value} now, lowest ${low}, highest ${high}`} viewBox="0 0 240 40" className="h-10 w-60 shrink-0 overflow-visible">
        {targetY !== null && <line x1="0" x2="240" y1={targetY} y2={targetY} strokeDasharray="3 3" className="stroke-outline" />}
        <path d={path} fill="none" strokeWidth="1.75" strokeLinejoin="round" className="stroke-accent" />
        <circle cx={(((points.at(-1)!.at - first) / width) * 240).toFixed(1)} cy={(36 - ((points.at(-1)!.value - low) / span) * 32).toFixed(1)} r="2.5" className="fill-accent" />
      </svg>
      <div className="flex flex-col tabular-nums">
        <span>
          Lowest <span className="font-medium text-ink">{low}</span> · highest <span className="font-medium text-ink">{high}</span>
        </span>
        <span>
          {points.length} readings since {date(first)}
        </span>
      </div>
    </div>
  )
}

/** For a watched price or count: only say so when the number passes a figure. */
function NumberAlert({ watch, reload }: { watch: Watch; reload: () => void }) {
  const [direction, setDirection] = useState(watch.target?.direction ?? 'below')
  const [figure, setFigure] = useState(watch.target ? String(watch.target.value) : '')
  const save = (nextDirection: 'below' | 'above', text: string) => {
    // Read as the page's own number is, so 12,50 means the same in both.
    const value = watchNumber(text)
    const target = value === null ? null : { direction: nextDirection, value }
    void api().invoke('watch:set-target', watch.id, target).then(reload)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>
        Number on the page: <span className="font-medium tabular-nums">{watch.value}</span>. Only tell me when it goes
      </span>
      <Select
        aria-label="Above or below"
        value={direction}
        onChange={(e) => {
          const next = e.target.value as 'below' | 'above'
          setDirection(next)
          if (figure.trim()) save(next, figure)
        }}
      >
        <option value="below">below</option>
        <option value="above">above</option>
      </Select>
      <Input aria-label="Target number" className="w-32" inputMode="decimal" placeholder="any change" value={figure} onChange={(e) => setFigure(e.target.value.replace(/[^\d.,-]/g, ''))} onBlur={() => save(direction, figure)} onKeyDown={(e) => e.key === 'Enter' && !isComposing(e) && e.currentTarget.blur()} />
      {watch.target && watch.hit && <span className="font-medium text-success">Reached</span>}
    </div>
  )
}

/**
 * What changed last time: a line that was edited shows once, its new words marked and the old ones
 * struck through; lines that came or went whole show as they were.
 */
function ChangedLines({ added, removed }: { added: string[]; removed: string[] }) {
  const pairs: { before: string; after: string; words: WordChange[] }[] = []
  const gone: string[] = []
  const fresh = [...added]
  for (const line of removed) {
    const at = fresh.findIndex((candidate) => wordChanges(line, candidate) !== null)
    if (at === -1) gone.push(line)
    else pairs.push({ before: line, after: fresh[at]!, words: wordChanges(line, fresh.splice(at, 1)[0]!)! })
  }
  return (
    <div role="group" aria-label="What changed" className="flex max-h-72 max-w-[68ch] flex-col gap-1 overflow-y-auto text-sm leading-[1.6] [overflow-wrap:anywhere] select-text">
      {pairs.map(({ words }, i) => (
        <p key={`p${i}`}>
          {words.map((part, k) =>
            part.kind === 'same' ? (
              <span key={k}>{part.text}</span>
            ) : part.kind === 'added' ? (
              <ins key={k} className="sc-diff-add">
                {part.text}
              </ins>
            ) : (
              <Fragment key={k}>
                <del className="sc-diff-del">{part.text}</del>
                {/* Old and new side by side at a line's end need a space between them to read apart. */}
                {words[k + 1]?.kind === 'added' && !/\s$/.test(part.text) && ' '}
              </Fragment>
            )
          )}
        </p>
      ))}
      {gone.map((line, i) => (
        <p key={`r${i}`}>
          <span className="sc-diff-del">{line}</span>
        </p>
      ))}
      {fresh.map((line, i) => (
        <p key={`a${i}`}>
          <span className="sc-diff-add">{line}</span>
        </p>
      ))}
    </div>
  )
}

function WatchRow({ watch, reload, focused = false }: { watch: Watch; reload: () => void; focused?: boolean }) {
  const [checking, setChecking] = useState(false)
  const [open, setOpen] = useState(watch.unseen || focused)
  const row = useRef<HTMLLIElement>(null)
  // From its notification: in view, opened, and seen.
  useEffect(() => {
    if (!focused) return
    row.current?.scrollIntoView({ block: 'center' })
    if (watch.unseen) void api().invoke('watch:seen', watch.id).then(reload)
  }, [focused]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = watch.added.length + watch.removed.length > 0
  const numbers = watch.selector && (typeof watch.value === 'number' || (watch.history ?? []).length > 1)
  const name = watch.title || siteLabel(watch.url)
  return (
    <li ref={row} data-focused={focused || undefined} className={cx('flex flex-col', focused && 'rounded-md bg-panel')}>
      <div className={cx(ROW, 'max-[720px]:flex-wrap')}>
        <SiteTile name={name} />
        <div className={ROW_TEXT}>
          <span className="flex min-w-0 items-center gap-2">
            {watch.unseen && <span role="img" aria-label="Changed" className="size-2.5 shrink-0 rounded-xs bg-accent" />}
            <a
              href={watch.url}
              className={cx(ROW_LINK, ROW_TITLE, watch.unseen && 'font-semibold')}
              onClick={(event) => {
                if (!watch.container) return void api().invoke('watch:seen', watch.id)
                event.preventDefault()
                void api().invoke('watch:open', watch.id)
              }}
            >
              {name}
            </a>
          </span>
          {/* Wraps rather than cutting off when it was last checked. */}
          <span className="text-sm text-ink-2 [overflow-wrap:anywhere]">
            {siteLabel(watch.url)}
            {watch.selector && ' · one part of the page'}
            {' · '}
            {watch.changedAt ? `Changed ${when(watch.changedAt)}` : 'No changes yet'}
            {watch.lastCheckedAt && ` · Checked ${when(watch.lastCheckedAt)}`}
          </span>
        </div>
        <div className={cx(ON_HOVER, checking && 'opacity-100')}>
          <IconButton
            size="sm"
            label={checking ? 'Checking…' : 'Check now'}
            disabled={checking}
            onClick={() => {
              setChecking(true)
              void api()
                .invoke('watch:check', watch.id)
                .finally(() => {
                  setChecking(false)
                  reload()
                })
            }}
          >
            <RefreshCw size={14} className={checking ? 'animate-spin' : undefined} />
          </IconButton>
          <IconButton size="sm" label="Stop watching" onClick={() => void api().invoke('watch:remove', watch.id).then(reload)}>
            <X size={14} />
          </IconButton>
        </div>
        {/* On a line of its own where there's no room beside the name. */}
        <span className="relative shrink-0 max-[720px]:basis-full max-[720px]:pl-11">
          <Select aria-label="How often to check" value={watch.everyMinutes} onChange={(e) => void api().invoke('watch:set-interval', watch.id, Number(e.target.value) as WatchInterval).then(reload)}>
            {WATCH_INTERVALS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {intervalLabel(minutes)}
              </option>
            ))}
          </Select>
        </span>
      </div>
      {/* The rest, under the row's words and past its tile. */}
      {(watch.error || numbers || watch.summary || changed) && (
        <div className="flex flex-col gap-2 pt-1 pr-2 pb-4 pl-13">
          {watch.error && (
            <p role="alert" className="text-sm text-danger">
              {watch.error}
            </p>
          )}
          {watch.selector && typeof watch.value === 'number' && <NumberAlert watch={watch} reload={reload} />}
          {watch.selector && <History watch={watch} />}
          {watch.summary && <p className="max-w-[68ch] select-text">{watch.summary}</p>}
          {changed && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              className="-ml-2.5 self-start"
              onClick={() => {
                setOpen(!open)
                if (watch.unseen) void api().invoke('watch:seen', watch.id).then(reload)
              }}
            >
              {open ? 'Hide what changed' : 'Show what changed'}
              <ChevronDown aria-hidden size={16} className={cx('transition-transform', open && 'rotate-180')} />
            </Button>
          )}
          {changed && open && <ChangedLines added={watch.added} removed={watch.removed} />}
        </div>
      )}
    </li>
  )
}

/** Pages checked now and then for changes, with what changed last time. */
export function WatchingPage() {
  const [watches, setWatches] = useState<Watch[] | null>(null)
  const [focusedId] = useState(() => new URLSearchParams(location.search).get('watch'))
  const load = useCallback(() => void api().invoke('watch:list').then(setWatches), [])
  useEffect(() => {
    load()
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(load, 30_000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(timer)
    }
  }, [load])
  if (!watches) return null
  const unseen = watches.filter((watch) => watch.unseen).length
  return (
    <>
      {unseen > 0 && (
        <PageActions>
          <Button onClick={() => void api().invoke('watch:seen', null).then(load)}>Mark all as seen</Button>
        </PageActions>
      )}
      {/* How to add one lives in the empty state only, so a list of watches has no paragraph above it (1.1.7). */}
      {watches.length === 0 && (
        <EmptyState>Right-click a page and pick Watch for changes. scTerra checks it out of sight now and then and tells you when its words change. Handy for prices, stock, results and changelogs.</EmptyState>
      )}
      <ul className={LIST}>
        {[...watches]
          .sort((a, b) => Number(b.unseen) - Number(a.unseen) || (b.changedAt ?? 0) - (a.changedAt ?? 0))
          .map((watch) => (
            <WatchRow key={watch.id} watch={watch} reload={load} focused={watch.id === focusedId} />
          ))}
      </ul>
    </>
  )
}
