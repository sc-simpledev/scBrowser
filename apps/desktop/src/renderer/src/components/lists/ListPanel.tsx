import { ExternalLink, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cx, Icon, IconButton, Input } from '@scbrowser/ui'
import { isCodeChat, isHalfRead, minutesLeft, shortWhen, type BriefSummary, type ChatSummary, type HistoryEntry, type ListView, type ReadingItem, type SidebarToday } from '@scbrowser/shared'
import { rowKeys } from '../../shared/rowKeys'
import { siteLabel } from '../../shared/urls'
import { useApp } from '../../state/app'
import { useTabs } from '../../state/tabs'
import { Favicon } from '../Favicon'
import { SidebarTimer } from '../SidebarTimer'
import { VerticalBookmarks } from '../VerticalBookmarks'

const PANELS: Record<ListView, { title: string; page: string | null; find?: string }> = {
  today: { title: 'Today', page: null },
  bookmarks: { title: 'Bookmarks', page: 'sc://bookmarks/' },
  reading: { title: 'Reading list', page: 'sc://reading/' },
  history: { title: 'History', page: 'sc://history/', find: 'Find in history' },
  chats: { title: 'Chats', page: 'sc://assistant/', find: 'Find a chat' }
}

/** How long typing rests before the list is asked for again. */
const TYPING_MS = 140
/** How long tabs are left to settle before a list that follows them is asked for again. */
const SETTLE_MS = 400

/** A list from the main process, asked for again when tabs open, close or go somewhere, which is what changes these. */
function useList<T>(ask: () => Promise<T>, delay: number): [T | null, () => void] {
  const [list, setList] = useState<T | null>(null)
  const asked = useRef(0)
  const load = useCallback(() => {
    const mine = ++asked.current
    void ask()
      .then((next) => {
        // One asked for before the last word was typed can come after it.
        if (mine === asked.current) setList(next)
      })
      .catch(() => undefined)
  }, [ask])
  const places = useTabs((s) => s.tabs.map((tab) => `${tab.id}${tab.url}`).join('\n'))
  const first = useRef(true)
  useEffect(() => {
    const timer = setTimeout(load, first.current ? 0 : delay)
    first.current = false
    return () => clearTimeout(timer)
  }, [load, delay, places])
  useEffect(() => () => void asked.current++, [])
  return [list, load]
}

/** A site's icon from a tab or bookmark that has it, so drawing a list contacts nobody; otherwise its first letter. */
function SiteMark({ url }: { url: string }) {
  const site = siteLabel(url)
  const open = useTabs((s) => s.tabs.find((tab) => tab.faviconUrl && siteLabel(tab.url) === site)?.faviconUrl ?? null)
  const saved = useApp((s) => s.bookmarks.find((bookmark) => bookmark.icon && siteLabel(bookmark.url) === site)?.icon ?? null)
  if (open ?? saved) return <Favicon url={open ?? saved} pageUrl={url} isLoading={false} />
  if (url.startsWith('sc://')) return <Favicon url={null} pageUrl={url} isLoading={false} />
  return <span className="grid size-5 place-items-center rounded-xs bg-soft-hover text-xs font-semibold text-ink-nav uppercase">{site.charAt(0)}</span>
}

function Row({ mark, title, meta, onOpen, onBackground, children }: { mark: ReactNode; title: string; meta?: string; onOpen: () => void; onBackground?: () => void; children?: ReactNode }) {
  return (
    <div data-row="" className="group/row flex shrink-0 items-center rounded-md pr-1 transition-colors focus-within:bg-hover hover:bg-hover">
      <button
        type="button"
        title={title}
        onClick={onOpen}
        // The middle button opens it behind the page, as a link's does.
        onAuxClick={(e) => e.button === 1 && onBackground?.()}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left"
      >
        <span className="grid size-5 shrink-0 place-items-center text-ink-nav">{mark}</span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm">{title}</span>
          {meta && <span className="truncate text-xs text-ink-2">{meta}</span>}
        </span>
      </button>
      {children && (
        <span className="hidden shrink-0 items-center gap-0.5 group-focus-within/row:flex group-hover/row:flex [@media(hover:none)]:flex">{children}</span>
      )}
    </div>
  )
}

const Label = ({ children }: { children: ReactNode }) => <h3 className="shrink-0 px-2.5 pt-2 pb-1 text-xs! leading-normal! font-regular! tracking-normal! text-ink-2">{children}</h3>
const Empty = ({ children }: { children: ReactNode }) => <p className="px-2.5 py-1.5 text-sm text-ink-2">{children}</p>

const openPage = (url: string) => void window.scb.invoke('tabs:create', url)
const openBehind = (url: string) => /^https?:/i.test(url) && void window.scb.invoke('tabs:open-in-background', url)

function ReadingRow({ item, reload }: { item: ReadingItem; reload: () => void }) {
  const left = minutesLeft(item)
  const read = item.readAt !== null && !isHalfRead(item)
  const meta = [siteLabel(item.url), isHalfRead(item) ? `${Math.round(item.progress! * 100)}% read` : null, left && !read ? `${left} min` : null].filter(Boolean).join(' · ')
  const act = (done: Promise<unknown>) => void done.then(reload)
  return (
    <Row mark={<SiteMark url={item.url} />} title={item.title || item.url} meta={meta} onOpen={() => act(window.scb.invoke('reading:open', item.id))} onBackground={() => openBehind(item.url)}>
      <IconButton size="sm" label={read ? 'Mark as unread' : 'Mark as read'} onClick={() => act(window.scb.invoke('reading:set-read', item.id, !read))}>
        {read ? <RotateCcw size={14} /> : <Icon name="tick" size={16} />}
      </IconButton>
      <IconButton size="sm" label="Remove from the reading list" onClick={() => act(window.scb.invoke('reading:remove', item.id))}>
        <X size={16} />
      </IconButton>
    </Row>
  )
}

const askToday = () => window.scb.invoke('sidebar:today')

/** What's waiting: a brief, reading to carry on with, tabs coming back, and ones just closed. */
function Today() {
  const [today, reload] = useList(askToday, SETTLE_MS)
  const [brief, setBrief] = useState<BriefSummary | null>(null)
  const timerBelow = useApp((s) => s.settings.sidebarTimer)
  useEffect(() => {
    void window.scb.invoke('briefs:summary').then(setBrief)
    return window.scb.on('briefs:changed', setBrief)
  }, [])
  if (!today) return null
  const bringBack = (key: string) => void window.scb.invoke('sidebar:bring-back', key).then(reload)
  const { reading, comingBack, closed } = today
  return (
    <>
      {/* The timer has its own place under the tabs when it's turned on there. */}
      {!timerBelow && <SidebarTimer rail={false} />}
      {brief?.latest && brief.unseen > 0 && (
        <>
          <Label>{brief.unseen > 1 ? `${brief.unseen} new briefs` : 'New brief'}</Label>
          <Row mark={<Icon name="briefs" />} title={brief.latest.title} meta={shortWhen(brief.latest.createdAt)} onOpen={() => void window.scb.invoke('briefs:open')} />
        </>
      )}
      {reading.length > 0 && (
        <>
          <Label>{reading.some(isHalfRead) ? 'Carry on reading' : 'To read'}</Label>
          {reading.map((item) => (
            <ReadingRow key={item.id} item={item} reload={reload} />
          ))}
        </>
      )}
      {comingBack.length > 0 && (
        <>
          <Label>Coming back</Label>
          {comingBack.map((tab) => (
            <Row key={tab.key} mark={<SiteMark url={tab.url} />} title={tab.title} meta={tab.wakeHost ? `When you open ${tab.wakeHost}` : shortWhen(tab.wakeAt)} onOpen={() => bringBack(tab.key)} />
          ))}
        </>
      )}
      {closed.length > 0 && (
        <>
          <Label>Just closed</Label>
          {closed.map((tab) => (
            <Row key={tab.key} mark={<SiteMark url={tab.url} />} title={tab.title} meta={siteLabel(tab.url)} onOpen={() => bringBack(tab.key)} />
          ))}
        </>
      )}
      {!brief?.unseen && reading.length + comingBack.length + closed.length === 0 && <Empty>Pages you save, snooze or close wait for you here.</Empty>}
    </>
  )
}

const askReading = () => window.scb.invoke('reading:list')

function Reading() {
  const [items, reload] = useList(askReading, SETTLE_MS)
  if (!items) return null
  if (items.length === 0) return <Empty>Drop a tab on the Reading list button to read it later.</Empty>
  const unread = items.filter((item) => item.readAt === null || isHalfRead(item))
  const read = items.filter((item) => !unread.includes(item))
  return (
    <>
      {unread.map((item) => (
        <ReadingRow key={item.id} item={item} reload={reload} />
      ))}
      {read.length > 0 && <Label>Read</Label>}
      {read.map((item) => (
        <ReadingRow key={item.id} item={item} reload={reload} />
      ))}
    </>
  )
}

const dayOf = (time: number) => {
  const when = shortWhen(time)
  return /\d/.test(when) && new Date(time).toDateString() === new Date().toDateString() ? 'Today' : when
}

function History({ query }: { query: string }) {
  const ask = useCallback(() => window.scb.invoke('history:recent', query), [query])
  const [entries] = useList(ask, SETTLE_MS)
  if (!entries) return null
  if (entries.length === 0) return <Empty>{query ? 'Nothing in your history matches.' : 'Pages you visit show here.'}</Empty>
  return entries.map((entry, index) => {
    const day = dayOf(entry.lastVisit)
    return (
      <div key={entry.url} className="contents">
        {(index === 0 || dayOf(entries[index - 1]!.lastVisit) !== day) && <Label>{day}</Label>}
        <Row
          mark={<SiteMark url={entry.url} />}
          title={entry.title || entry.url}
          meta={`${siteLabel(entry.url)} · ${new Date(entry.lastVisit).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`}
          onOpen={() => openPage(entry.url)}
          onBackground={() => openBehind(entry.url)}
        />
      </div>
    )
  })
}

const askChats = () => window.scb.invoke('chats:list')

function Chats({ query }: { query: string }) {
  const [chats] = useList(askChats, SETTLE_MS)
  if (!chats) return null
  const words = query.trim().toLowerCase()
  const shown = chats
    .filter((chat) => !chat.archived && !isCodeChat(chat.id) && (chat.name ?? chat.title).toLowerCase().includes(words))
    .toSorted((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt)
  return (
    <>
      {!words && <Row mark={<Icon name="plus" />} title="New chat" onOpen={() => openPage('sc://assistant/')} />}
      {shown.map((chat) => (
        <Row key={chat.id} mark={<Icon name="assistant" size={16} />} title={chat.name ?? chat.title} meta={`${chat.pinned ? 'Pinned · ' : ''}${shortWhen(chat.updatedAt)}`} onOpen={() => void window.scb.invoke('ai:open-chat', chat.id)} />
      ))}
      {words && shown.length === 0 && <Empty>No chat has that in its name.</Empty>}
    </>
  )
}

/** One of the dock's lists: in the new sidebar it takes the tabs' place, and under the new topbar it's a popup. Escape, or its button again, closes it. */
export function ListPanel({ view, onClose, closeLabel }: { view: ListView; onClose: () => void; closeLabel: string }) {
  const { title, page, find } = PANELS[view]
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed), TYPING_MS)
    return () => clearTimeout(timer)
  }, [typed])
  return (
    <section
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return rowKeys(e)
        // The first one clears what's typed, as in a search box anywhere.
        if (typed) setTyped('')
        else onClose()
      }}
      className="sc-rise flex min-h-0 flex-1 flex-col gap-1.5"
    >
      <header className="flex h-9 shrink-0 items-center gap-0.5 pl-2.5">
        <h2 className="min-w-0 flex-1 truncate text-md! leading-normal! font-semibold! tracking-normal!">{title}</h2>
        {page && (
          <IconButton size="sm" label={`Open ${title} in a tab`} onClick={() => openPage(page)}>
            <ExternalLink size={16} />
          </IconButton>
        )}
        <IconButton size="sm" label={closeLabel} onClick={onClose}>
          <X size={16} />
        </IconButton>
      </header>
      {find && <Input type="search" aria-label={find} placeholder={find} value={typed} onChange={(e) => setTyped(e.target.value)} className="shrink-0" />}
      {view === 'bookmarks' ? (
        <VerticalBookmarks alone named />
      ) : (
        <div className={cx('sc-scroll-quiet -mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]', view === 'today' && 'pt-0.5')}>
          {view === 'today' && <Today />}
          {view === 'reading' && <Reading />}
          {view === 'history' && <History query={query} />}
          {view === 'chats' && <Chats query={query} />}
        </div>
      )}
    </section>
  )
}

