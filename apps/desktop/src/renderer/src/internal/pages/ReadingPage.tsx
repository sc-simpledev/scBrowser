import { Check, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button, cx, IconButton, Segmented, Select } from '@scbrowser/ui'
import { isHalfRead, minutesLeft, pickForMinutes, type ReadingItem } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState } from '../EmptyState'
import { LIST, ROW, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageActions } from '../PageHeader'
import { RowButtons } from '../RowButtons'
import { SiteTile } from '../SiteTile'
import { ReplyMarkdown } from '../../shared/ReplyContent'
import { siteLabel } from '../../shared/urls'

const cleanError = (error: Error) => error.message.replace(/^.*Error: /, '')
const openLink = (href: string) => void api().invoke('browser:open', href)

function ReadingRow({ item, reload }: { item: ReadingItem; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const read = item.readAt !== null
  const started = isHalfRead(item)
  const name = item.title || item.url
  return (
    <li className="flex flex-col">
      <div className={ROW}>
        <SiteTile name={name} />
        <div className={ROW_TEXT}>
          <button type="button" className={cx(ROW_LINK, ROW_TITLE, 'max-w-full text-left', read && 'text-ink-2')} onClick={() => void api().invoke('reading:open', item.id).then(reload)}>
            {name}
          </button>
          <span className={cx(ROW_META, 'max-[720px]:whitespace-normal')}>
            {siteLabel(item.url)}
            {started
              ? ` · ${Math.round(item.progress! * 100)}% read${typeof item.minutes === 'number' ? `, about ${minutesLeft(item)} min left` : ''}`
              : typeof item.minutes === 'number' && ` · ${item.minutes} min read`}{' '}
            · Saved {new Date(item.addedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
          </span>
          {/* How far down it's been read; it opens there again. */}
          {started && (
            <span role="progressbar" aria-label="Read so far" aria-valuenow={Math.round(item.progress! * 100)} aria-valuemin={0} aria-valuemax={100} className="mt-1 mb-0.5 block h-1.5 max-w-60 overflow-hidden rounded-xs bg-track">
              <span className="block h-full rounded-xs bg-accent" style={{ width: `${item.progress! * 100}%` }} />
            </span>
          )}
        </div>
        <RowButtons
          kept={
            item.summary ? (
              <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? 'Hide summary' : 'Summary'}
              </Button>
            ) : (
              busy && <span className="text-sm text-ink-2">Summarising…</span>
            )
          }
        >
          {!item.summary && !busy && (
            <Button
              size="sm"
              onClick={() => {
                setBusy(true)
                setProblem(null)
                void api()
                  .invoke('reading:summarise', item.id)
                  .then(() => {
                    setOpen(true)
                    reload()
                  })
                  .catch((error: Error) => setProblem(cleanError(error)))
                  .finally(() => setBusy(false))
              }}
            >
              Summarise
            </Button>
          )}
          <IconButton size="sm" label={read ? 'Mark as unread' : 'Mark as read'} aria-pressed={read} onClick={() => void api().invoke('reading:set-read', item.id, !read).then(reload)}>
            <Check size={16} />
          </IconButton>
          <IconButton size="sm" label="Remove from reading list" onClick={() => void api().invoke('reading:remove', item.id).then(reload)}>
            <X size={14} />
          </IconButton>
        </RowButtons>
      </div>
      {/* Under the row's words, past its tile. */}
      {problem && (
        <p role="alert" className="pr-2 pb-2 pl-13 text-sm text-danger">
          {problem}
        </p>
      )}
      {open && item.summary && (
        <div className="max-w-[68ch] pt-2 pr-2 pb-4 pl-13">
          <ReplyMarkdown text={item.summary} onOpenLink={openLink} />
        </div>
      )}
    </li>
  )
}

/** Opens something from the unread list that fits the time there is. */
function QuickRead({ items, reload }: { items: ReadingItem[]; reload: () => void }) {
  const [minutes, setMinutes] = useState(10)
  const pick = pickForMinutes(items, minutes)
  const timed = items.some((item) => (item.readAt === null || isHalfRead(item)) && typeof item.minutes === 'number')
  if (!timed) return null
  return (
    <div className="flex items-center gap-2">
      <Button
        disabled={!pick}
        title={pick ? `${pick.title || pick.url}, ${isHalfRead(pick) ? `${minutesLeft(pick)} min left` : `${pick.minutes} min`}` : undefined}
        onClick={() => pick && void api().invoke('reading:open', pick.id).then(reload)}
      >
        Read something in
      </Button>
      <Select aria-label="Minutes to read" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
        {[5, 10, 15, 30].map((choice) => (
          <option key={choice} value={choice}>
            {choice} min
          </option>
        ))}
      </Select>
    </div>
  )
}

/** Pages saved to read later. Summaries are only made when asked for, with the person's own AI. */
export function ReadingPage() {
  const [items, setItems] = useState<ReadingItem[] | null>(null)
  const [show, setShow] = useState<'unread' | 'all'>('unread')
  const [batch, setBatch] = useState<{ done: number; total: number; failed: number } | null>(null)
  const load = useCallback(() => void api().invoke('reading:list').then(setItems), [])
  useEffect(() => {
    load()
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [load])
  if (!items) return null
  const unread = items.filter((item) => item.readAt === null)
  const shown = show === 'unread' ? unread : items
  const waiting = unread.filter((item) => !item.summary)
  // One at a time, so the AI isn't sent several pages at once, and one failure doesn't stop the rest.
  const summariseAll = async () => {
    const queue = waiting
    let failed = 0
    setBatch({ done: 0, total: queue.length, failed })
    for (const [index, item] of queue.entries()) {
      await api()
        .invoke('reading:summarise', item.id)
        .catch(() => failed++)
      setBatch({ done: index + 1, total: queue.length, failed })
      load()
    }
    setTimeout(() => setBatch(null), failed ? 6000 : 2500)
  }
  if (items.length === 0) return <EmptyState>Right-click a page and pick Add to reading list to save it here.</EmptyState>
  return (
    <>
      <PageActions>
        <Segmented
          fill={false}
          label="Show"
          value={show}
          options={[
            ['unread', `Unread ${unread.length}`],
            ['all', `All ${items.length}`]
          ]}
          onChange={setShow}
        />
      </PageActions>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <QuickRead items={items} reload={load} />
          <div className="flex flex-wrap items-center gap-2">
            {batch ? (
              <span role="status" className="flex min-h-11 items-center text-ink-2 tabular-nums">
                {batch.done < batch.total ? `Summarising ${batch.done + 1} of ${batch.total}…` : `Summarised ${batch.total - batch.failed} of ${batch.total}${batch.failed ? `. ${batch.failed} couldn't be read.` : '.'}`}
              </span>
            ) : (
              <Button disabled={waiting.length === 0} title="Sends each unread page's text to your AI, one at a time." onClick={() => void summariseAll()}>
                Summarise unread{waiting.length > 0 ? ` (${waiting.length})` : ''}
              </Button>
            )}
            <Button disabled={unread.length === 0} title="Only titles, addresses and summaries go to the AI, not the pages." onClick={() => void api().invoke('reading:digest')}>
              Digest of unread
            </Button>
          </div>
        </div>
        <p className="text-sm text-ink-2">Summarise sends that page's text to your AI. A digest sends only titles, addresses and summaries.</p>
      </div>
      {shown.length === 0 && <EmptyState>All read. Nice.</EmptyState>}
      <ul className={LIST}>
        {shown.map((item) => (
          <ReadingRow key={item.id} item={item} reload={load} />
        ))}
      </ul>
    </>
  )
}
