import { AppWindow, ArrowDown, ArrowUp, Bot, Calculator, ChevronDown, Columns2, Command, EllipsisVertical, File, Globe, History, LayoutGrid, Pause, PictureInPicture2, Pin, Play, Search, Settings2, Sparkles, Square, Star, TextSearch, Volume2, X, type LucideIcon } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button, cx, Icon, IconButton, Input, Logo, Menu, MenuItem, MenuLabel, MenuPanel, MenuSeparator, Notice, SearchMark, Segmented, Select, Switch, Textarea, useMark } from '@scbrowser/ui'
import { isComposing } from '../../shared/composing'
import {
  DEFAULT_NEW_TAB,
  frontMedia,
  isDarkColor,
  logoOn,
  MEDIA_FOLDS,
  type MediaRow,
  MAX_HIDDEN_SITES,
  MAX_NEW_TAB_LINKS,
  MAX_NOTES_LENGTH,
  NEW_TAB_LAYOUTS,
  NEW_TAB_WIDGETS,
  type NewTabLayoutId,
  type AiStatus,
  type AssistantEvent,
  type Bookmark,
  briefPreview,
  goalLabel,
  speechText,
  stopwatch,
  WIDGET_TIME_LABELS,
  WIDGET_TIMES,
  widgetShownAt,
  type WidgetTime,
  type StudyState,
  GETTING_STARTED,
  type GettingStartedId,
  type OnboardingState,
  type BriefIssue,
  type PrivacyWeek,
  type DownloadInfo,
  type PageWatch,
  type ReadingItem,
  type NewTabConfig,
  type NewTabWidget,
  type NewTabLink,
  type NewTabWidgetId,
  type Settings,
  searchAddress,
  searchMark,
  searchPlaceIcon,
  type SearchKeyword,
  type SearchPlace,
  searchPlaces,
  type Suggestion,
  type SuggestionKind,
  takeBack,
  SCREENSAVER_FLAG,
  screensaverHasClock
} from '@scbrowser/shared'
import { ReplyContent } from '../../shared/ReplyContent'
import { useSpeak } from '../../shared/speak'
import { useAutofill } from '../../shared/useAutofill'
import { api } from '../api'
import { Favicon } from '../../components/Favicon'
import { Card } from '../Card'
import { PrivateVpnNote } from '../PrivateVpnNote'
import { ColorPicker } from '../ColorPicker'
import { IconTile } from '../IconTile'
import { CARD_ROW, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { SiteTile } from '../SiteTile'
import { typedAddress } from './SettingsExtras'
import { useStudy } from '../useStudy'
import { clockTime, useNow } from './newTabClock'
import { Screensaver, useScreensaver } from './Screensaver'
import { startsTyping } from '../../shared/startsTyping'
import { siteLabel } from '../../shared/urls'

const NOTES_SAVE_DELAY_MS = 500
const MAX_SHORTCUTS = 8

const openHere = (input: string) => void api().invoke('newtab:go', input)
const openNewTab = (url: string) => void api().invoke('browser:open', url)

type Update = (patch: Partial<NewTabConfig>) => void

/** A widget with things in it: a panel under its name, as tall as the one beside it. */
function Widget({ title, count, flush, children }: { title: string; /** Beside the name, such as `3 unread`. */ count?: string; flush?: boolean; children: ReactNode }) {
  return (
    <Card
      className="h-full"
      flush={flush}
      label={count ? `${title} · ${count}` : title}
      title={
        count ? (
          <>
            {title} <span className="font-regular text-ink-2">{count}</span>
          </>
        ) : (
          title
        )
      }
    >
      {children}
    </Card>
  )
}

/** At the foot of a widget, the page it comes from. */
const MoreLink = ({ label, page }: { label: string; page: string }) => (
  <button type="button" className="sc-link self-start text-sm" onClick={() => openNewTab(page)}>
    {label}
  </button>
)

function ClockWidget({ config }: { config: NewTabConfig }) {
  const now = useNow(config.clockSeconds)
  return (
    <div role="timer" aria-label="Clock" className="sc-newtab-text @container pb-4 text-center">
      <div className="sc-newtab-clock">{clockTime(now, config)}</div>
      <div className="sc-newtab-quiet mt-1 text-md">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
    </div>
  )
}

function GreetingWidget({ name }: { name: string }) {
  const hour = useNow(false).getHours()
  const greeting = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  return <h1 className="sc-newtab-text pb-2 text-center text-balance [overflow-wrap:anywhere]">{name ? `${greeting}, ${name}` : greeting}</h1>
}

/** A box to type in with an icon before the words: the kit's text box, at the size of a page's main control. */
const BOX = 'flex h-13 items-center gap-3 rounded-md border border-outline bg-raised px-4 text-ink has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus-ring'
const BOX_INPUT = 'min-w-0 flex-1 bg-transparent outline-none'

const SUGGEST_DELAY_MS = 120
const SUGGESTION_ICONS: Partial<Record<SuggestionKind, LucideIcon>> = { bookmark: Star, history: History, navigate: Globe, calc: Calculator, tab: AppWindow, ask: Bot, keyword: TextSearch }
/** Words on the right of a row, only where it does something other than open, as in the address bar. */
const SUGGESTION_HINTS: Partial<Record<SuggestionKind, string>> = { tab: 'Switch to tab', calc: 'Copy', keyword: 'Tab' }

/** The magnifying glass of the search box: send this search to another engine or site. */
/** The person's bookmarks, only for the icon of a site scTerra has no picture of. */
function useSiteIcons(keywords: readonly SearchKeyword[]): Bookmark[] {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const wanted = keywords.some(({ template }) => !searchMark(template))
  useEffect(() => {
    if (wanted) void api().invoke('bookmarks:list').then(setBookmarks)
  }, [wanted])
  return bookmarks
}

function SearchPlacePicker({ place, usualEngine, keywords, onPick }: { place: SearchPlace | null; usualEngine: string; keywords: readonly SearchKeyword[]; onPick: (place: SearchPlace | null) => void }) {
  const { engines, sites } = searchPlaces(keywords)
  const usual = `engine:${usualEngine}`
  const bookmarks = useSiteIcons(keywords)
  const mark = ({ name, template }: SearchPlace, size?: number) => <SearchMark mark={searchMark(template)} icon={searchPlaceIcon(template, bookmarks)} name={name} size={size} />
  return (
    <Menu
      label="Search this time with"
      width="w-60"
      className="-mr-2 -ml-2 shrink-0"
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label={place ? `Searching ${place.name}. Search with something else` : 'Search with something else'}
          title={place ? `Searching ${place.name}` : 'Search with something else'}
          className="flex h-9 items-center gap-0.5 rounded-sm px-2 text-ink-2 transition-colors hover:bg-hover"
        >
          {place ? mark(place, 20) : <Search aria-hidden size={18} />}
          <ChevronDown aria-hidden size={14} />
        </button>
      )}
    >
      {(close) => {
        const row = (one: SearchPlace) => (
          <MenuItem
            key={one.id}
            icon={mark(one)}
            label={one.name}
            checked={one.id === (place?.id ?? usual)}
            onClick={() => {
              close()
              onPick(one.id === usual ? null : one)
            }}
          />
        )
        return (
          <>
            <MenuLabel>Search this time with</MenuLabel>
            {engines.map(row)}
            {sites.length > 0 && <MenuSeparator />}
            {sites.map(row)}
            <MenuSeparator />
            <MenuItem label="Search settings" onClick={() => openHere('sc://settings/#search')} />
          </>
        )
      }}
    </Menu>
  )
}

/** Over someone's picture, or a colour too middling to read on, the logo stands on a panel of its own. */
function LogoWidget({ over }: { over: 'light' | 'dark' | 'panel' | undefined }) {
  return (
    <div className="flex justify-center pt-2 pb-6">
      <span className={cx(over === 'panel' && 'rounded-lg bg-page px-6 py-5')}>
        <Logo size={56} on={over === 'panel' ? undefined : over} className="h-auto max-w-full" />
      </span>
    </div>
  )
}

const MEDIA_LOOK_MS = 1000

/** What's playing in this window's tabs. */
function useMedia(): [MediaRow[], () => void] {
  const [rows, setRows] = useState<MediaRow[]>([])
  const look = useCallback(() => {
    if (document.visibilityState !== 'visible') return
    void api()
      .invoke('newtab:media')
      .then((next) => setRows((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next)))
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    look()
    const timer = setInterval(look, MEDIA_LOOK_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [look])
  return [rows, look]
}

/** What's playing in other tabs, under the boxes at the top: nothing at all while nothing is. */
function MediaWidget({ fold }: { fold: number }) {
  const [rows, look] = useMedia()
  const [open, setOpen] = useState(false)
  /** The one that stays while the rest are folded: pausing it here mustn't swap it for another. */
  const front = useRef<number | null>(null)
  const first = rows.find((row) => row.id === front.current && rows.length > 1) ?? frontMedia(rows)
  front.current = first?.id ?? null
  if (!first) return null
  const folds = fold > 0 && rows.length >= fold
  const act = (row: MediaRow, action: 'toggle' | 'pip' | 'focus') =>
    void api()
      .invoke('newtab:media-action', row.id, action)
      // The page says it paused a moment after it was told to.
      .then(() => setTimeout(look, 150))
  const menu = (row: MediaRow, x: number, y: number) => void api().invoke('newtab:media-menu', row.id, x, y)
  return (
    <section aria-label="Now playing" className="flex flex-col rounded-md border border-outline bg-raised text-ink">
      <ul className="flex flex-col">
        {(folds && !open ? [first] : rows).map((row) => {
          const title = row.title || siteLabel(row.url)
          const PlayPause = row.playing ? Pause : Play
          return (
            <li
              key={row.id}
              className="flex min-h-13 items-center gap-0.5 pr-2"
              onContextMenu={(e) => {
                e.preventDefault()
                menu(row, e.clientX, e.clientY)
              }}
            >
              <button type="button" aria-label={`Go to ${title}`} title={`Go to ${title}`} onClick={() => act(row, 'focus')} className="flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md py-1.5 pr-2 pl-4 text-left">
                <span className="grid size-4.5 shrink-0 place-items-center">
                  <Favicon url={row.icon} pageUrl={row.url} isLoading={false} />
                </span>
                <span className={ROW_TEXT}>
                  <span className="truncate font-medium">{title}</span>
                  <span className={ROW_META}>
                    {row.playing ? 'Playing' : 'Paused'} · {siteLabel(row.url)}
                    {row.speed !== 1 && ` · ${row.speed}×`}
                    {row.muted && ' · Muted'}
                  </span>
                </span>
              </button>
              <IconButton label={`${row.playing ? 'Pause' : 'Play'} ${title}`} onClick={() => act(row, 'toggle')}>
                <PlayPause size={18} className={cx(!row.playing && 'translate-x-px')} />
              </IconButton>
              <IconButton label="Picture in picture" onClick={() => act(row, 'pip')}>
                <PictureInPicture2 size={18} />
              </IconButton>
              <IconButton
                label="More: speed, mute"
                onClick={(e) => {
                  const { left, bottom } = e.currentTarget.getBoundingClientRect()
                  menu(row, left, bottom + 4)
                }}
              >
                <EllipsisVertical size={18} />
              </IconButton>
            </li>
          )
        })}
      </ul>
      {folds && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-10 items-center gap-3 rounded-md px-4 text-left text-sm text-ink-2 transition-colors hover:bg-hover">
          <ChevronDown aria-hidden size={18} className={cx('shrink-0 transition-transform', open && 'rotate-180')} />
          {open ? 'Show less' : `${rows.length - 1} more`}
        </button>
      )}
    </section>
  )
}

/** The row the arrows move to. With none picked yet (-1), Up goes to the last row, as Down goes to the first. */
export const stepSuggestion = (current: number, count: number, down: boolean) => (count === 0 ? -1 : down ? (current + 1) % count : current <= 0 ? count - 1 : current - 1)

function SearchWidget({ autofillOn, usualEngine, keywords }: { autofillOn: boolean; usualEngine: string; keywords: readonly SearchKeyword[] }) {
  /** Where this search goes, picked from the magnifying glass. Null is the usual engine. */
  const [place, setPlace] = useState<SearchPlace | null>(null)
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [selected, setSelected] = useState(-1)
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  // The rows already hold the matching bookmarks and visits, best first.
  const urls = useMemo(
    () => suggestions.flatMap((row) => ((row.kind === 'bookmark' || row.kind === 'history') && row.action.type === 'navigate' ? [row.action.url] : [])),
    [suggestions]
  )
  const { autofill, value, noteInput, accept, dismiss } = useAutofill(query, urls, inputRef, autofillOn && !place, setQuery)

  useEffect(() => {
    const input = query.trim()
    if (!input) return setSuggestions([])
    let stale = false
    const timer = setTimeout(() => {
      void api()
        .invoke('newtab:suggest', input, ...(place ? [place.id] : []))
        .then((rows) => {
          if (stale) return
          setSuggestions(rows)
          setSelected(-1)
        })
    }, SUGGEST_DELAY_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query, place])

  const pick = (row: Suggestion) => {
    const { action } = row
    if (action.type === 'navigate') openHere(action.url)
    if (action.type === 'copy') void navigator.clipboard.writeText(action.text)
    if (action.type === 'switch-tab') void api().invoke('newtab:switch-tab', action.tabId)
    if (action.type === 'ask') {
      void api().invoke('newtab:ask', action.text)
      setQuery('')
    }
    if (action.type === 'fill') {
      setQuery(action.text)
      inputRef.current?.focus()
    }
  }
  const showing = open && suggestions.length > 0

  return (
    <form
      role="search"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault()
        const row = suggestions[selected]
        if (showing && row) pick(row)
        else if (place) query.trim() && openHere(searchAddress(place.template, query.trim()))
        else if (autofill) openHere(autofill.url)
        else if (query.trim()) openHere(query.trim())
      }}
    >
      <div className={BOX}>
        <SearchPlacePicker
          place={place}
          usualEngine={usualEngine}
          keywords={keywords}
          onPick={(next) => {
            setPlace(next)
            inputRef.current?.focus()
          }}
        />
        <input
          id="newtab-search"
          role="combobox"
          aria-expanded={showing}
          aria-controls="newtab-suggestions"
          aria-autocomplete="list"
          aria-label="Search or enter an address"
          placeholder={place ? `Search ${place.name}` : 'Search or enter an address'}
          spellCheck={false}
          autoComplete="off"
          className={BOX_INPUT}
          ref={inputRef}
          value={value ?? ''}
          onChange={(e) => {
            noteInput(e)
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            // Keys pressed while an input method is composing belong to it.
            if (isComposing(e)) return
            if (e.key === 'Escape') {
              if (place && !showing) setPlace(null)
              setOpen(false)
              dismiss()
            }
            if (e.key === 'Backspace' && place && !query) setPlace(null)
            if ((e.key === 'ArrowRight' || e.key === 'End') && !e.shiftKey) {
              const kept = accept()
              if (kept !== null) setQuery(kept)
            }
            // Tab after a search keyword adds the space, as in the address bar.
            const keyword = showing && !e.shiftKey ? suggestions.find((row) => row.kind === 'keyword') : undefined
            if (e.key === 'Tab' && keyword?.action.type === 'fill') {
              e.preventDefault()
              setQuery(keyword.action.text)
              return
            }
            if (!showing || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
            e.preventDefault()
            const down = e.key === 'ArrowDown'
            setSelected((current) => stepSuggestion(current, suggestions.length, down))
          }}
        />
      </div>
      {showing && (
        <ul id="newtab-suggestions" role="listbox" aria-label="Suggestions" className="sc-popup absolute inset-x-0 top-full z-20 mt-2 p-1.5">
          {suggestions.map((row, index) => {
            const Kind = SUGGESTION_ICONS[row.kind] ?? Search
            const chosen = index === selected
            return (
              <li
                key={row.id}
                role="option"
                aria-selected={chosen}
                // On mouse down, because by click time the box has lost focus and closed the list.
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(row)
                }}
                className={cx('flex h-10 items-center gap-3 rounded-sm px-2.5', chosen ? 'bg-accent-soft text-on-accent-soft' : 'hover:bg-soft')}
              >
                <Kind aria-hidden size={16} className={cx('shrink-0', !chosen && 'text-ink-2')} />
                <span className="min-w-0 shrink truncate">{row.title}</span>
                {row.detail && <span className="min-w-0 flex-1 truncate text-sm text-ink-2">{row.detail}</span>}
                {SUGGESTION_HINTS[row.kind] && <span className="ml-auto shrink-0 text-sm text-ink-nav">{SUGGESTION_HINTS[row.kind]}</span>}
              </li>
            )
          })}
        </ul>
      )}
    </form>
  )
}

function QuickAiWidget({ keepChats }: { keepChats: boolean }) {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [question, setQuestion] = useState('')
  const [asked, setAsked] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [streamId, setStreamId] = useState<string | null>(null)
  const current = useRef<string | null>(null)

  useEffect(() => {
    void api().invoke('ai:status').then(setStatus)
    return window.scbInternal.onAssistantEvent((event: AssistantEvent) => {
      if (event.streamId !== current.current) return
      if (event.type === 'text') setAnswer((text) => text + event.text)
      if (event.type === 'restart') setAnswer((text) => takeBack(text, event.dropText))
      if (event.type === 'error') setError(event.message)
      if (event.type === 'error' || event.type === 'done') {
        current.current = null
        setStreamId(null)
      }
    })
  }, [])

  const ask = () => {
    const text = question.trim()
    if (!text || streamId) return
    const id = crypto.randomUUID()
    current.current = id
    setStreamId(id)
    setAsked(text)
    setAnswer('')
    setError(null)
    setQuestion('')
    void api()
      .invoke('ai:send', id, {
        messages: [{ role: 'user', content: text }],
        tabId: null,
        includePage: false,
        extraTabIds: [],
        selection: null,
        // Nothing here can show a question to allow, so the answer only reads and looks things up (1.1.7).
        permission: 'plan'
      })
      // Turned down before it started: say so, rather than wait for a reply that won't come.
      .catch((failure: unknown) => {
        if (current.current !== id) return
        current.current = null
        setStreamId(null)
        setError(failure instanceof Error ? failure.message.replace(/^.*Error: /, '') : "Couldn't ask that.")
      })
  }

  const continueInAssistant = () => {
    const chat = crypto.randomUUID()
    const turns = [
      { role: 'user' as const, content: asked },
      { role: 'assistant' as const, content: answer }
    ]
    void api()
      .invoke('chats:save', chat, turns)
      .then(() => openHere(`sc://assistant/?chat=${chat}`))
  }

  if (status && !status.ready) {
    return (
      <section aria-label="Quick AI">
        <Notice
          icon={<Icon name="ai" />}
          action={
            <Button size="sm" className="-mr-1.5" onClick={() => openHere('sc://ai')}>
              Set up
            </Button>
          }
        >
          Choose an AI provider to ask quick questions here
        </Notice>
      </section>
    )
  }

  return (
    <section aria-label="Quick AI" className="flex flex-col gap-2">
      <form
        className={cx(BOX, 'pr-2')}
        onSubmit={(e) => {
          e.preventDefault()
          ask()
        }}
      >
        <Sparkles aria-hidden size={18} className="shrink-0 text-ink-2" />
        <input aria-label="Ask a quick question" placeholder="Ask AI a quick question" className={BOX_INPUT} value={question} onChange={(e) => setQuestion(e.target.value)} />
        {streamId ? (
          <IconButton
            variant="filled"
            label="Stop"
            onClick={() => {
              void api().invoke('ai:cancel', streamId)
              current.current = null
              setStreamId(null)
            }}
          >
            <Square aria-hidden size={12} fill="currentColor" />
          </IconButton>
        ) : (
          <IconButton type="submit" variant="primary" label="Ask" disabled={!question.trim()}>
            <ArrowUp aria-hidden size={18} />
          </IconButton>
        )}
      </form>
      {(streamId || answer || error) && (
        <div className="sc-panel flex flex-col items-start gap-3">
          {asked && <p className="max-w-full text-sm text-ink-2 [overflow-wrap:anywhere]">{asked}</p>}
          {streamId && !answer && <p className="text-ink-2">Thinking…</p>}
          {answer && (
            <div className="sc-scroll-quiet max-h-80 w-full overflow-y-auto">
              <ReplyContent text={answer} onOpenLink={openNewTab} streaming={streamId !== null} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {answer && !streamId && keepChats && (
            <Button size="sm" onClick={continueInAssistant}>
              Continue in Assistant
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

/** The site's own first letter, or the page's where the address is a number, as on a local server. */
const tileLetter = (link: NewTabLink) => {
  const host = siteLabel(link.url).replace(/^www\./, '')
  const fromHost = /^[\d.:[\]]+$/.test(host) || host.startsWith('localhost') ? '' : host
  return (fromHost || link.title || host).match(/[\p{L}\p{N}]/u)?.[0] ?? '·'
}

function Shortcut({ link, pinned, onMenu }: { link: NewTabLink; pinned?: boolean; onMenu?: (x: number, y: number) => void }) {
  const label = link.title || siteLabel(link.url)
  return (
    <a
      href={link.url}
      title={pinned ? `${link.url} (pinned)` : link.url}
      className="relative flex min-w-0 flex-col items-center gap-2 rounded-md px-1.5 pt-3 pb-2 transition-colors hover:bg-raised"
      onClick={(e) => {
        e.preventDefault()
        openHere(link.url)
      }}
      onContextMenu={(e) => {
        if (!onMenu) return
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
      onKeyDown={(e) => {
        if (!onMenu || !(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return
        e.preventDefault()
        const box = e.currentTarget.getBoundingClientRect()
        onMenu(box.left + 8, box.bottom)
      }}
    >
      {pinned && <Pin aria-label="Pinned" size={14} className="absolute top-1.5 right-1.5 text-ink-2" />}
      {/* A letter rather than a favicon, so that opening a new tab contacts no website. */}
      <span aria-hidden className="grid size-11 place-items-center rounded-md bg-accent-soft text-lg font-semibold text-on-accent-soft uppercase">
        {tileLetter(link)}
      </span>
      <span className="line-clamp-2 w-full text-center text-sm leading-[1.3] text-balance [overflow-wrap:anywhere]">{label}</span>
    </a>
  )
}

function ShortcutsWidget({ config, update }: { config: NewTabConfig; update: Update }) {
  const [frequent, setFrequent] = useState<NewTabLink[]>([])
  const [menu, setMenu] = useState<{ link: NewTabLink; x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const hidden = config.hiddenSites ?? []
  useEffect(() => {
    if (!config.topSites) return setFrequent([])
    // A few extra, so hiding one lets the next take its place.
    void api()
      .invoke('newtab:top-sites', MAX_SHORTCUTS + Math.min(hidden.length, 20))
      .then((sites) => setFrequent(sites.map(({ title, url }) => ({ title, url }))))
  }, [config.topSites, hidden.length])
  useEffect(() => {
    if (!menu) return
    const from = document.activeElement
    const close = () => setMenu(null)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      close()
      // Back on the shortcut it was opened from.
      if (from instanceof HTMLElement) from.focus()
    }
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    addEventListener('pointerdown', close)
    addEventListener('keydown', onKey)
    addEventListener('blur', close)
    return () => {
      removeEventListener('pointerdown', close)
      removeEventListener('keydown', onKey)
      removeEventListener('blur', close)
    }
  }, [menu])

  const chosen = new Set(config.links.map((link) => link.url))
  const links = [...config.links, ...frequent.filter((link) => !chosen.has(link.url) && !hidden.includes(link.url))].slice(0, Math.max(MAX_SHORTCUTS, config.links.length))
  // Nothing to show on a new profile, so no empty card either.
  if (links.length === 0) return null
  const pinned = (link: NewTabLink) => chosen.has(link.url)
  const pin = (link: NewTabLink) => update({ links: [...config.links, { title: link.title.slice(0, 80) || siteLabel(link.url), url: link.url }].slice(0, MAX_NEW_TAB_LINKS) })
  const remove = (link: NewTabLink) =>
    update({
      links: config.links.filter((other) => other.url !== link.url),
      // A most-visited site would only come back, so it's kept off as well.
      hiddenSites: frequent.some((other) => other.url === link.url) ? [...hidden.filter((url) => url !== link.url), link.url].slice(-MAX_HIDDEN_SITES) : hidden
    })
  return (
    <Widget title="Shortcuts">
      <div className="@container -mx-2 -mb-2">
        <div className="grid grid-cols-3 gap-1 @min-[400px]:grid-cols-4 @min-[760px]:grid-cols-8">
          {links.map((link) => (
            <Shortcut key={link.url} link={link} pinned={pinned(link)} onMenu={(x, y) => setMenu({ link, x, y })} />
          ))}
        </div>
      </div>
      {menu && (
        <div ref={menuRef} onPointerDown={(e) => e.stopPropagation()}>
          <MenuPanel label={`Shortcut: ${menu.link.title || siteLabel(menu.link.url)}`} style={{ left: Math.min(menu.x, innerWidth - 240), top: Math.min(menu.y, innerHeight - 136) }} className="fixed w-56">
            {[
              pinned(menu.link)
                ? { label: 'Unpin', run: () => update({ links: config.links.filter((other) => other.url !== menu.link.url) }) }
                : config.links.length < MAX_NEW_TAB_LINKS && /^https?:\/\//i.test(menu.link.url)
                  ? { label: 'Pin in place', run: () => pin(menu.link) }
                  : null,
              { label: 'Open in a new tab', run: () => openNewTab(menu.link.url) },
              { label: 'Remove from shortcuts', run: () => remove(menu.link) }
            ]
              .filter((item) => item !== null)
              .map((item) => (
                <MenuItem
                  key={item.label}
                  label={item.label}
                  onClick={() => {
                    setMenu(null)
                    item.run()
                  }}
                />
              ))}
          </MenuPanel>
        </div>
      )}
    </Widget>
  )
}

function BookmarksWidget() {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  useEffect(() => {
    void api().invoke('bookmarks:list').then(setBookmarks)
  }, [])
  return (
    <Widget title="Bookmarks" flush>
      {bookmarks.length === 0 ? (
        <p className="text-ink-2">Nothing bookmarked yet.</p>
      ) : (
        <div className="sc-scroll-quiet -mx-2 flex max-h-71 flex-col overflow-y-auto px-2">
          {bookmarks.slice(0, 50).map((bookmark) => (
            <a
              key={bookmark.id}
              href={bookmark.url}
              title={bookmark.url}
              className="-mx-2 flex min-h-11 shrink-0 items-center gap-3 rounded-md px-2 hover:bg-raised"
              onClick={(e) => {
                e.preventDefault()
                openHere(bookmark.url)
              }}
            >
              <SiteTile name={bookmark.title || siteLabel(bookmark.url)} />
              <span className="truncate">{bookmark.title || siteLabel(bookmark.url)}</span>
            </a>
          ))}
        </div>
      )}
    </Widget>
  )
}

/** A short list, the same for every list widget: a few rows or what to do when there are none, then the page they come from. */
function ListWidget({ title, count, empty, more, children }: { title: string; count?: string; empty: string | null; more: { label: string; page: string }; children: ReactNode }) {
  return (
    <Widget title={title} count={count} flush>
      {empty ? <p className="text-ink-2">{empty}</p> : children}
      <div className="flex pt-2">
        <MoreLink {...more} />
      </div>
    </Widget>
  )
}

function ListItem({ tile, title, mark, detail, onOpen }: { tile: ReactNode; title: string; /** Said in teal after the title. */ mark?: string; detail: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={cx(CARD_ROW, 'text-left')}>
      {tile}
      <span className={ROW_TEXT}>
        <span className="flex min-w-0 items-baseline gap-3">
          <span className={ROW_TITLE}>{title}</span>
          {mark && <span className="shrink-0 text-sm font-semibold text-accent-ink">{mark}</span>}
        </span>
        <span className={ROW_META}>{detail}</span>
      </span>
    </button>
  )
}

const ago = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function DownloadsWidget() {
  const [downloads, setDownloads] = useState<DownloadInfo[]>([])
  useEffect(() => void api().invoke('downloads:list').then((all) => setDownloads(all.toSorted((a, b) => b.startedAt - a.startedAt).slice(0, 4))), [])
  return (
    <ListWidget title="Recent downloads" empty={downloads.length === 0 ? 'Nothing downloaded yet.' : null} more={{ label: 'All downloads', page: 'sc://downloads' }}>
      {downloads.map((download) => (
        <ListItem
          key={download.id}
          tile={<IconTile>{download.state === 'progressing' || download.state === 'paused' ? <Icon name="downloads" /> : <File size={18} />}</IconTile>}
          title={download.filename}
          detail={download.state === 'completed' ? `${siteLabel(download.url)} · ${ago(download.startedAt)}` : ({ progressing: 'Downloading…', paused: 'Paused', cancelled: 'Cancelled', interrupted: "Didn't finish" } as const)[download.state]}
          onOpen={() => void api().invoke('downloads:action', download.id, download.state === 'completed' ? 'open' : 'show')}
        />
      ))}
    </ListWidget>
  )
}

function ReadingWidget() {
  const [items, setItems] = useState<ReadingItem[]>([])
  useEffect(() => void api().invoke('reading:list').then((all) => setItems(all.filter((item) => item.readAt === null).toSorted((a, b) => b.addedAt - a.addedAt))), [])
  return (
    <ListWidget title="Reading list" count={items.length > 0 ? `${items.length} unread` : undefined} empty={items.length === 0 ? 'Nothing waiting. Right-click a page to save it for later.' : null} more={{ label: 'Open reading list', page: 'sc://reading' }}>
      {items.slice(0, 4).map((item) => (
        <ListItem key={item.id} tile={<SiteTile name={item.title || siteLabel(item.url)} />} title={item.title || siteLabel(item.url)} detail={`${siteLabel(item.url)} · saved ${ago(item.addedAt)}`} onOpen={() => void api().invoke('reading:open', item.id)} />
      ))}
    </ListWidget>
  )
}

function WatchingWidget() {
  const [watches, setWatches] = useState<Omit<PageWatch, 'lastText'>[]>([])
  useEffect(() => void api().invoke('watch:list').then(setWatches), [])
  const changed = watches.filter((watch) => watch.unseen).toSorted((a, b) => (b.changedAt ?? 0) - (a.changedAt ?? 0))
  const empty = watches.length === 0 ? 'Not watching any pages. Right-click a page to watch it for changes.' : changed.length === 0 ? `No changes on the ${watches.length === 1 ? 'page' : `${watches.length} pages`} you watch.` : null
  return (
    <ListWidget title="Watched pages" count={changed.length > 0 ? `${changed.length} changed` : undefined} empty={empty} more={{ label: changed.length > 0 ? 'See what changed' : 'Open watched pages', page: 'sc://watching' }}>
      {changed.slice(0, 4).map((watch) => (
        <ListItem key={watch.id} tile={<SiteTile name={watch.title || siteLabel(watch.url)} />} title={watch.title || siteLabel(watch.url)} detail={`Changed ${ago(watch.changedAt ?? Date.now())}${watch.added[0] ? ` · ${watch.added[0]}` : ''}`} onOpen={() => (watch.container ? void api().invoke('watch:open', watch.id) : openHere(watch.url))} />
      ))}
    </ListWidget>
  )
}

/** What tracker blocking did this week, with a small chart of each day. Nothing leaves the computer for it. */
function PrivacyWidget() {
  const [week, setWeek] = useState<PrivacyWeek | null>(null)
  useEffect(() => void api().invoke('privacy:week').then(setWeek), [])
  if (!week) return null
  const most = Math.max(1, ...week.daily.map((day) => day.blocked))
  const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })
  // Nothing yet is a sentence, not a zero and an empty chart.
  if (week.blocked === 0 && week.banners === 0)
    return (
      <Widget title="Privacy this week" flush>
        <p className="text-ink-2">Nothing blocked yet this week.</p>
      </Widget>
    )
  return (
    <Widget title="Privacy this week">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-display leading-none font-semibold tracking-[-0.03em] tabular-nums">{week.blocked.toLocaleString()}</span>
          <span className="text-sm text-ink-2">
            {week.blocked === 1 ? 'tracker or ad blocked' : 'trackers and ads blocked'}
            {week.banners > 0 && `, ${week.banners.toLocaleString()} cookie ${week.banners === 1 ? 'banner' : 'banners'} turned down`}
          </span>
        </div>
        <div role="img" aria-label={`Blocked each day: ${week.daily.map((day) => `${dayName(day.day)} ${day.blocked}`).join(', ')}`} className="flex h-14 items-end gap-1.5">
          {week.daily.map((day) => (
            <span key={day.day} title={`${dayName(day.day)}: ${day.blocked.toLocaleString()}`} className={cx('w-3.5 rounded-xs', day.blocked > 0 ? 'bg-accent' : 'bg-track')} style={{ height: `${Math.max(12, Math.round((day.blocked / most) * 100))}%` }} />
          ))}
        </div>
      </div>
      {week.topHosts.length > 0 && <p className="mt-3 text-sm text-ink-2 [overflow-wrap:anywhere]">Stopped most: {week.topHosts.slice(0, 3).map((host) => host.host).join(', ')}</p>}
    </Widget>
  )
}

const STEP_ICONS: Record<GettingStartedId, ReactNode> = { assistant: <Icon name="assistant" />, brief: <Icon name="briefs" />, split: <Columns2 size={18} />, palette: <Command size={18} />, customise: <LayoutGrid size={18} /> }

/**
 * For someone new: a few things worth trying, each with a button that shows it by doing it.
 * Steps tick themselves off when used from anywhere, and the list goes once it's closed.
 */
function GetStarted({ onCustomise }: { onCustomise: () => void }) {
  const [state, setState] = useState<OnboardingState | null>(null)
  const load = useCallback(() => void api().invoke('onboarding:state').then(setState), [])
  useEffect(() => {
    load()
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [load])
  if (!state?.show) return null
  const count = state.done.length
  const all = count === GETTING_STARTED.length
  const hide = () => void api().invoke('onboarding:set-shown', false).then(load)
  return (
    <Card
      className="col-span-2"
      flush
      label="Get started"
      title={all ? 'You’re all set' : 'Get started with scTerra'}
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span aria-hidden className="sc-steps">
            {GETTING_STARTED.map((step, index) => (
              <span key={step.id} className={cx(index < count && 'is-done')} />
            ))}
          </span>
          <span className="tabular-nums">
            {count} of {GETTING_STARTED.length}
          </span>
          {all && <span>You’ve tried everything here. The command palette (Ctrl K) finds the rest.</span>}
        </span>
      }
      actions={
        <IconButton label={all ? 'Close' : 'Hide Get started'} className="-mr-2" onClick={hide}>
          <X size={18} />
        </IconButton>
      }
    >
      <ul className="flex flex-col">
        {GETTING_STARTED.map((step) => {
          const done = state.done.includes(step.id)
          const run = () => {
            if (step.id === 'customise') {
              onCustomise()
              void api().invoke('onboarding:mark', 'customise').then(load)
            } else void api().invoke('onboarding:try', step.id).then(load)
          }
          return (
            <li key={step.id} className="flex flex-col">
              <button type="button" onClick={run} title={step.detail} className={cx(CARD_ROW, 'text-left')}>
                {done ? (
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-sm bg-accent text-on-accent">
                    <Icon name="tick" size={16} />
                  </span>
                ) : (
                  <IconTile>{STEP_ICONS[step.id]}</IconTile>
                )}
                <span className={ROW_TEXT}>
                  <span className={cx(ROW_TITLE, done && 'text-ink-2 line-through')}>{step.title}</span>
                  {!done && <span className="text-sm text-ink-2">{step.detail}</span>}
                </span>
                {!done && (
                  <span className="shrink-0 text-right text-sm font-semibold text-accent-ink max-[560px]:hidden">
                    {step.action}
                    {step.shortcut && <span className="block font-regular text-ink-2">{step.shortcut}</span>}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** The newest briefs for the new tab. Private windows have none. */
function useBriefs(): BriefIssue[] {
  const [issues, setIssues] = useState<BriefIssue[]>([])
  useEffect(() => {
    const load = () =>
      void api()
        .invoke('briefs:recent')
        .then(setIssues, () => setIssues([]))
    load()
    // A brief can be written while this tab sits open.
    const timer = setInterval(load, 60_000)
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return issues
}

const openBrief = (id: string | null) => openHere(id ? `sc://briefs/#${id}` : 'sc://briefs')
function BriefsWidget() {
  const issues = useBriefs()
  const unseen = issues.filter((issue) => issue.unseen).length
  return (
    <ListWidget
      title="Briefs"
      count={unseen > 0 ? `${unseen} new` : undefined}
      empty={issues.length === 0 ? 'No briefs yet. Set one up and scAI researches it for you every day.' : null}
      more={{ label: issues.length === 0 ? 'Set up a brief' : 'All briefs', page: 'sc://briefs' }}
    >
      {issues.slice(0, 4).map((issue) => (
        <ListItem key={issue.id} tile={<SiteTile name={issue.title} />} title={issue.title} mark={issue.unseen ? 'New' : undefined} detail={`${ago(issue.createdAt)} · ${briefPreview(issue.text)}`} onOpen={() => openBrief(issue.id)} />
      ))}
    </ListWidget>
  )
}

/** Shown on every new tab while a brief is waiting to be read, whatever widgets are on. */
function BriefBanner({ issues, className }: { issues: BriefIssue[]; className?: string }) {
  const [hidden, setHidden] = useState(false)
  const speech = useSpeak('brief-banner')
  const waiting = issues.filter((issue) => issue.unseen)
  const latest = waiting[0]
  if (!latest || hidden) return null
  return (
    <section aria-label="New brief" className={cx('sc-panel col-span-2 flex flex-wrap items-center gap-x-2 gap-y-3 p-4', className)}>
      <IconTile>
        <Icon name="briefs" />
      </IconTile>
      <button type="button" className={cx(ROW_TEXT, 'basis-60 pl-1 text-left')} onClick={() => openBrief(latest.id)}>
        <span className={ROW_TITLE}>
          {waiting.length > 1 ? `${waiting.length} new briefs · ` : 'New brief · '}
          {latest.title}
        </span>
        <span className={ROW_META}>{briefPreview(latest.text)}</span>
      </button>
      <div className="ml-auto flex items-center gap-1">
        <IconButton
          label={speech.speaking ? 'Stop reading aloud' : (speech.problem ?? 'Listen to this brief')}
          aria-pressed={speech.speaking}
          onClick={() => {
            if (speech.speaking) return speech.toggle('')
            // The new tab only holds the opening lines, so the whole brief is fetched to be read out.
            void api().invoke('briefs:issue', latest.id).then((issue) => issue && speech.toggle(`${issue.title}. ${speechText(issue.text)}`))
          }}
        >
          {speech.speaking ? <Square aria-hidden size={14} /> : <Volume2 aria-hidden size={18} />}
        </IconButton>
        <Button variant="primary" size="sm" onClick={() => openBrief(latest.id)}>
          Read
        </Button>
        <IconButton
          label="Dismiss"
          onClick={() => {
            setHidden(true)
            void api().invoke('briefs:seen', null)
          }}
        >
          <X aria-hidden size={18} />
        </IconButton>
      </div>
    </section>
  )
}

/** The briefs menu in the corner of the new tab: the newest few, and the way to set one up. */
function BriefsMenu({ issues }: { issues: BriefIssue[] }) {
  const unseen = issues.filter((issue) => issue.unseen).length
  return (
    <Menu
      label="Briefs"
      align="end"
      placement="above"
      width="w-88 max-w-[calc(100vw-2rem)]"
      trigger={(props) => (
        <Button size="sm" {...props}>
          <Icon name="briefs" size={16} />
          Briefs
          {unseen > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-xs bg-accent px-1 text-xs text-on-accent tabular-nums">{unseen}</span>}
        </Button>
      )}
    >
      {(close) => (
        <>
          {issues.length === 0 && <p className="px-2.5 py-2 text-sm text-ink-2">scAI can research a topic for you at a set time, like the latest AI news every morning.</p>}
          {issues.slice(0, 6).map((issue) => (
            <MenuItem
              key={issue.id}
              label={<span className={cx(issue.unseen && 'font-semibold')}>{issue.title}</span>}
              hint={
                <span className="block truncate">
                  {ago(issue.createdAt)} · {briefPreview(issue.text)}
                </span>
              }
              trailing={issue.unseen && <span className="shrink-0 self-start text-sm font-semibold text-accent-ink">New</span>}
              onClick={() => openBrief(issue.id)}
            />
          ))}
          <MenuSeparator />
          <MenuItem
            icon={<Icon name="briefs" size={16} />}
            label="All briefs"
            onClick={() => {
              close()
              openBrief(null)
            }}
          />
          <MenuItem icon={<Icon name="plus" size={14} />} label="New brief" onClick={() => openHere('sc://briefs/?new')} />
        </>
      )}
    </Menu>
  )
}

/** Today's focused time, and a button per activity to start or stop the timer from the new tab. */
function FocusWidget() {
  // The timer can end a round, or be stopped from the sidebar, while this tab is looked at.
  const { state, todayTotal: today, update } = useStudy()
  if (!state) return null
  const running = state.running
  const goal = state.prefs.goalMinutes * 60_000
  return (
    <Widget title="Focus timer">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-display leading-none font-semibold tracking-[-0.03em] tabular-nums">{stopwatch(today)}</span>
            <span className="text-ink-2">{goal > 0 ? `of ${goalLabel(state.prefs.goalMinutes)} today` : 'today'}</span>
          </div>
          {goal > 0 && (
            <div aria-hidden className="h-2.5 overflow-hidden rounded-xs bg-track">
              <div className="h-full rounded-xs bg-accent" style={{ width: `${Math.min(100, (today / goal) * 100)}%` }} />
            </div>
          )}
        </div>
        {state.subjects.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {state.subjects.slice(0, 6).map((subject) => {
              const on = running?.subjectId === subject.id
              return (
                <Button
                  key={subject.id}
                  size="sm"
                  variant={on ? 'primary' : 'secondary'}
                  aria-pressed={on}
                  aria-label={`${on ? (running?.endsAt ? 'Stop' : 'Pause') : 'Start'} ${subject.name}`}
                  className="max-w-full"
                  onClick={() => void update(on ? api().invoke('study:stop') : api().invoke('study:start', subject.id))}
                >
                  <Icon name={on ? 'pause' : 'play'} size={14} />
                  <span className="truncate">{subject.name}</span>
                </Button>
              )
            })}
          </div>
        )}
        <MoreLink label="Open the timer" page="sc://focus" />
      </div>
    </Widget>
  )
}

function NotesWidget({ notes, update }: { notes: string; update: Update }) {
  const [text, setText] = useState(notes)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pending = useRef<string | null>(null)
  // Notes written in another new tab show here once this one is back in view, unless words typed
  // here are still waiting to be saved.
  useEffect(() => {
    if (pending.current === null) setText(notes)
  }, [notes])
  // Closing the tab or leaving the page soon after typing still keeps the last words.
  useEffect(() => {
    const flush = () => {
      clearTimeout(timer.current)
      if (pending.current !== null) update({ notes: pending.current })
      pending.current = null
    }
    addEventListener('pagehide', flush)
    return () => {
      removeEventListener('pagehide', flush)
      flush()
    }
  }, [update])
  return (
    <Widget title="Notes">
      <Textarea
        aria-label="Notes"
        placeholder="Write something down"
        maxLength={MAX_NOTES_LENGTH}
        className="h-38 resize-none"
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          clearTimeout(timer.current)
          pending.current = next
          timer.current = setTimeout(() => {
            pending.current = null
            update({ notes: next })
          }, NOTES_SAVE_DELAY_MS)
        }}
      />
    </Widget>
  )
}

function CalendarWidget() {
  const now = useNow(false)
  const year = now.getFullYear()
  const month = now.getMonth()
  const blanks = (new Date(year, month, 1).getDay() + 6) % 7
  const days = new Date(year, month + 1, 0).getDate()
  return (
    <Widget title={now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}>
      <div className="grid grid-cols-7 gap-1 text-center text-sm tabular-nums">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => (
          <span key={index} aria-hidden className="text-ink-2">
            {day}
          </span>
        ))}
        {Array.from({ length: blanks }, (_, index) => (
          <span key={`blank-${index}`} />
        ))}
        {Array.from({ length: days }, (_, index) => (
          <span key={index} aria-current={index + 1 === now.getDate() ? 'date' : undefined} className={cx('rounded-sm leading-7', index + 1 === now.getDate() && 'bg-accent font-semibold text-on-accent')}>
            {index + 1}
          </span>
        ))}
      </div>
    </Widget>
  )
}

function WidgetById({ id, config, update, settings, logoOver }: { id: NewTabWidgetId; config: NewTabConfig; update: Update; settings: Settings; logoOver: 'light' | 'dark' | 'panel' | undefined }) {
  switch (id) {
    case 'logo':
      return <LogoWidget over={logoOver} />
    case 'media':
      return <MediaWidget fold={config.mediaFold} />
    case 'greeting':
      return <GreetingWidget name={config.name} />
    case 'clock':
      return <ClockWidget config={config} />
    case 'search':
      return <SearchWidget autofillOn={settings.addressAutofill} usualEngine={settings.searchEngine} keywords={settings.searchKeywords} />
    case 'ai':
      return <QuickAiWidget keepChats={settings.saveChats} />
    case 'shortcuts':
      return <ShortcutsWidget config={config} update={update} />
    case 'bookmarks':
      return <BookmarksWidget />
    case 'notes':
      return <NotesWidget notes={config.notes} update={update} />
    case 'calendar':
      return <CalendarWidget />
    case 'downloads':
      return <DownloadsWidget />
    case 'reading':
      return <ReadingWidget />
    case 'watching':
      return <WatchingWidget />
    case 'briefs':
      return <BriefsWidget />
    case 'privacy':
      return <PrivacyWidget />
    case 'focus':
      return <FocusWidget />
  }
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <span className="min-w-0">{label}</span>
      {children}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="text-md">{title}</h3>
      {children}
    </section>
  )
}

/** One widget on the page: its place in the order, and, once opened, when it shows and how wide it is. */
function WidgetRow({ widget, index, last, widths, onMove, onChange, onRemove }: { widget: NewTabWidget; index: number; last: boolean; /** Whether the layout takes the width set here. */ widths: boolean; onMove: (offset: number) => void; onChange: (patch: Partial<NewTabWidget>) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false)
  const { id, size, when = 'always' } = widget
  const name = NEW_TAB_WIDGETS.find((one) => one.id === id)!.name
  return (
    <li className="flex flex-col">
      <div className="-mx-2 flex min-h-14 items-center rounded-md px-2 hover:bg-hover">
        <button type="button" aria-expanded={open} title={widths ? 'When it shows, and its width' : 'When it shows'} className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left" onClick={() => setOpen(!open)}>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{name}</span>
            <span className="truncate text-sm text-ink-2">
              {WIDGET_TIME_LABELS[when]}
              {widths && (size === 'full' ? ', full width' : ', half width')}
            </span>
          </span>
          <ChevronDown aria-hidden size={16} className={cx('shrink-0 text-ink-2 transition-transform', open && 'rotate-180')} />
        </button>
        <IconButton size="sm" label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp size={16} />
        </IconButton>
        <IconButton size="sm" label={`Move ${name} down`} disabled={last} onClick={() => onMove(1)}>
          <ArrowDown size={16} />
        </IconButton>
        <IconButton size="sm" label={`Remove ${name}`} onClick={onRemove}>
          <X size={16} />
        </IconButton>
      </div>
      {open && (
        <div className="flex flex-col gap-2 pt-1 pb-3">
          <Select aria-label={`When to show ${name}`} title="Show it only at some times of day" className="w-full" value={when} onChange={(e) => onChange({ when: e.target.value as WidgetTime })}>
            {WIDGET_TIMES.map((time) => (
              <option key={time} value={time}>
                {WIDGET_TIME_LABELS[time]}
              </option>
            ))}
          </Select>
          {widths && <Segmented
            label={`${name} width`}
            size="sm"
            value={size}
            options={[
              ['full', 'Full width'],
              ['half', 'Half width']
            ]}
            onChange={(next) => onChange({ size: next })}
          />}
        </div>
      )}
    </li>
  )
}

function WidgetList({ config, update, widths }: { config: NewTabConfig; update: Update; widths: boolean }) {
  const { widgets } = config
  const off = NEW_TAB_WIDGETS.filter(({ id }) => !widgets.some((widget) => widget.id === id))
  // Put away until asked for: ten widgets you haven't added would push the background and the clock off the panel.
  const [adding, setAdding] = useState(false)
  const move = (index: number, offset: number) => {
    const next = [...widgets]
    next.splice(index + offset, 0, ...next.splice(index, 1))
    update({ widgets: next })
  }
  return (
    <Group title="Widgets">
      {widgets.length > 0 && (
        <ul className="flex flex-col">
          {widgets.map((widget, index) => (
            <WidgetRow
              key={widget.id}
              widget={widget}
              widths={widths}
              index={index}
              last={index === widgets.length - 1}
              onMove={(offset) => move(index, offset)}
              onChange={(patch) => update({ widgets: widgets.map((one) => (one.id === widget.id ? { ...one, ...patch } : one)) })}
              onRemove={() => update({ widgets: widgets.filter((one) => one.id !== widget.id) })}
            />
          ))}
        </ul>
      )}
      {off.length > 0 && (
        <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className="-mx-2 flex min-h-11 items-center gap-2 rounded-md px-2 text-left font-medium text-accent-ink hover:bg-hover">
          <Icon name="plus" size={14} />
          Add a widget
          <ChevronDown aria-hidden size={16} className={cx('ml-auto shrink-0 transition-transform', adding && 'rotate-180')} />
        </button>
      )}
      {/* The whole row adds it, not only the small + at its end. */}
      <div className="flex flex-col">
        {adding && off.map(({ id, name }) => (
          <button key={id} type="button" aria-label={`Add ${name}`} onClick={() => update({ widgets: [...widgets, { id, size: 'full' }] })} className="-mx-2 flex min-h-10 items-center justify-between gap-2 rounded-md px-2 text-left hover:bg-hover">
            <span className="min-w-0 truncate">{name}</span>
            <span className="grid size-7 shrink-0 place-items-center text-ink-nav">
              <Icon name="plus" size={14} />
            </span>
          </button>
        ))}
      </div>
    </Group>
  )
}

function BackgroundOptions({ config, update }: { config: NewTabConfig; update: Update }) {
  const [error, setError] = useState<string | null>(null)
  const [pickingColour, setPickingColour] = useState(false)
  const pick = () => {
    setError(null)
    void api()
      .invoke('newtab:pick-background')
      .then((imageVersion) => imageVersion && update({ background: 'image', imageVersion }))
      .catch((failure: Error) => setError(failure.message.replace(/^.*Error: /, '')))
  }
  return (
    <Group title="Background">
      <div className="py-1">
        <Segmented
          label="Background type"
          size="sm"
          value={config.background}
          options={[
            ['none', 'Plain'],
            ['color', 'Colour'],
            ['image', 'Picture']
          ]}
          onChange={(background) => update({ background })}
        />
      </div>
      {config.background === 'color' && (
        <>
          <Row label="Colour">
            <button type="button" aria-label="Background colour" aria-expanded={pickingColour} className="h-9 w-14 rounded-sm border border-outline" style={{ background: config.color }} onClick={() => setPickingColour(!pickingColour)} />
          </Row>
          {pickingColour && <ColorPicker value={config.color} onChange={(color) => update({ color })} />}
        </>
      )}
      {config.background === 'image' && (
        <>
          <Row label="Picture">
            <div className="flex gap-1">
              {config.imageVersion > 0 && (
                <Button variant="ghost" size="sm" onClick={() => update({ background: 'none', imageVersion: 0 })}>
                  Remove
                </Button>
              )}
              <Button size="sm" onClick={pick}>
                Choose
              </Button>
            </div>
          </Row>
          <p className="text-sm text-ink-2">Stays on this device and is never uploaded or synced.</p>
          {error && (
            <p role="alert" className="sc-error mt-0">
              {error}
            </p>
          )}
          <Row label="Darken">
            <input aria-label="Darken" type="range" min={0} max={80} className="w-36" value={config.dim} onChange={(e) => update({ dim: Number(e.target.value) })} />
          </Row>
          <Row label="Blur">
            <input aria-label="Blur" type="range" min={0} max={24} className="w-36" value={config.blur} onChange={(e) => update({ blur: Number(e.target.value) })} />
          </Row>
        </>
      )}
    </Group>
  )
}

function ShortcutOptions({ config, update }: { config: NewTabConfig; update: Update }) {
  const [address, setAddress] = useState('')
  const url = typedAddress(address) ?? ''
  const valid = /^https?:\/\/([^/]*\.|localhost\b)/i.test(url)
  const add = () => {
    update({ links: [...config.links.filter((link) => link.url !== url), { title: siteLabel(url), url }] })
    setAddress('')
  }
  return (
    <Group title="Shortcuts">
      <Row label="Include most visited sites">
        <Switch label="Include most visited sites" checked={config.topSites} onChange={(topSites) => update({ topSites })} />
      </Row>
      <p className="text-sm text-ink-2">Right-click a shortcut to pin or remove it.</p>
      {(config.hiddenSites?.length ?? 0) > 0 && (
        <button type="button" className="sc-link my-1 self-start text-left text-sm" onClick={() => update({ hiddenSites: [] })}>
          Show {config.hiddenSites!.length} removed {config.hiddenSites!.length === 1 ? 'site' : 'sites'} again
        </button>
      )}
      {config.links.map((link) => (
        <div key={link.url} className="flex min-h-11 items-center justify-between gap-1">
          <span className="min-w-0 truncate">{siteLabel(link.url)}</span>
          <IconButton size="sm" label={`Remove ${siteLabel(link.url)}`} onClick={() => update({ links: config.links.filter((l) => l.url !== link.url) })}>
            <X size={16} />
          </IconButton>
        </div>
      ))}
      {config.links.length < MAX_NEW_TAB_LINKS && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) add()
          }}
        >
          <Input aria-label="Shortcut address" placeholder="example.com" className="min-w-0 flex-1" value={address} onChange={(e) => setAddress(e.target.value)} />
          <Button type="submit" disabled={!valid}>
            Add
          </Button>
        </form>
      )}
    </Group>
  )
}

function CustomisePanel({ config, update, layout, onLayout, onClose }: { config: NewTabConfig; update: Update; layout: NewTabLayoutId; onLayout: (layout: NewTabLayoutId) => void; onClose: () => void }) {
  const [canScreensave, setCanScreensave] = useState(false)
  const has = (id: NewTabWidgetId) => config.widgets.some((widget) => widget.id === id)
  useEffect(() => void api().invoke('flags:get').then((flags) => setCanScreensave(flags.includes(SCREENSAVER_FLAG))), [])
  // The button that opened it has gone, so the panel takes the keys.
  const panel = useRef<HTMLElement>(null)
  useEffect(() => panel.current?.focus(), [])
  return (
    <aside ref={panel} tabIndex={-1} onKeyDown={(event) => event.key === 'Escape' && onClose()} aria-label="Customise new tab" className="fixed inset-y-0 right-0 z-10 flex w-90 max-w-full flex-col bg-sidebar text-ink outline-none">
      <header className="flex items-center justify-between py-4 pr-4 pl-6">
        <h2>Customise</h2>
        <IconButton label="Close" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </header>
      <div className="sc-scroll-quiet flex flex-1 flex-col gap-8 overflow-y-auto px-6 pt-2 pb-6">
        <WidgetList config={config} update={update} widths={layout === 'stack' || layout === 'quiet'} />
        <BackgroundOptions config={config} update={update} />
        <Group title="Layout">
          <Row label="Arrangement">
            <Select aria-label="Arrangement" value={layout} onChange={(e) => onLayout(e.target.value as NewTabLayoutId)}>
              {NEW_TAB_LAYOUTS.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Row>
          <Row label="Position">
            <Segmented
              label="Position"
              size="sm"
              fill={false}
              value={config.align}
              options={[
                ['center', 'Centre'],
                ['top', 'Top']
              ]}
              onChange={(align) => update({ align })}
            />
          </Row>
          {(layout === 'stack' || layout === 'quiet') && <Row label="Width">
            <Segmented
              label="Width"
              size="sm"
              fill={false}
              value={config.width}
              options={[
                ['narrow', 'Narrow'],
                ['wide', 'Wide']
              ]}
              onChange={(width) => update({ width })}
            />
          </Row>}
          <button type="button" className="sc-link my-1 self-start text-left text-sm" onClick={() => openHere('sc://design/#newtab')}>
            Change the look of everything
          </button>
        </Group>
        {/* From here on, what single widgets have to choose. Only what does something: a clock and a greeting are widgets, which many new tabs don't have. */}
        {(has('clock') || has('greeting') || canScreensave) && <Group title={has('greeting') ? 'Clock and greeting' : 'Clock'}>
          {(has('clock') || canScreensave) && (
            <>
              <Row label="24-hour clock">
                <Switch label="24-hour clock" checked={config.clock24} onChange={(clock24) => update({ clock24 })} />
              </Row>
              <Row label="Show seconds">
                <Switch label="Show seconds" checked={config.clockSeconds} onChange={(clockSeconds) => update({ clockSeconds })} />
              </Row>
            </>
          )}
          {canScreensave && (
            <Row label="Time in the screensaver">
              <Switch label="Time in the screensaver" checked={screensaverHasClock(config)} onChange={(screensaverClock) => update({ screensaverClock })} />
            </Row>
          )}
          {has('greeting') && (
            <Row label="Your name">
              <Input aria-label="Your name" maxLength={40} className="w-40" value={config.name} onChange={(e) => update({ name: e.target.value })} />
            </Row>
          )}
        </Group>}
        {has('media') && (
          <Group title="Now playing">
            <Row label="Fold when there are">
              <Select aria-label="Fold when there are" value={config.mediaFold} onChange={(e) => update({ mediaFold: Number(e.target.value) })}>
                {MEDIA_FOLDS.map((count) => (
                  <option key={count} value={count}>
                    {count === 0 ? 'Never fold' : `${count} or more`}
                  </option>
                ))}
              </Select>
            </Row>
          </Group>
        )}
        <ShortcutOptions config={config} update={update} />
        <Button variant="ghost" className="-ml-3 self-start" onClick={() => update({ ...DEFAULT_NEW_TAB, notes: config.notes, links: config.links })}>
          Reset layout and background
        </Button>
      </div>
    </aside>
  )
}

/** The average colour of a picture's upper middle, where the clock and greeting stand, as red, green and blue. */
async function pictureColour(picture: Blob): Promise<number[]> {
  const side = 16
  const small = await createImageBitmap(picture, { resizeWidth: side, resizeHeight: side, resizeQuality: 'medium' })
  const ink = new OffscreenCanvas(side, side).getContext('2d')!
  // See-through parts of a picture show the page.
  ink.fillStyle = getComputedStyle(document.body).backgroundColor
  ink.fillRect(0, 0, side, side)
  ink.drawImage(small, 0, 0)
  const { data } = ink.getImageData(side / 4, 0, side / 2, side / 2)
  return [0, 1, 2].map((channel) => data.filter((_, index) => index % 4 === channel).reduce((sum, value) => sum + value, 0) / (data.length / 4))
}

/** How dark the page's own dimming is, as a grey (`--sc-on-image-dark`). */
const DIM_GREY = 22
const isDarkPicture = (colour: number[], dim: number) => isDarkColor(`#${colour.map((value) => Math.round(value + (DIM_GREY - value) * (dim / 100)).toString(16).padStart(2, '0')).join('')}`)

interface BackgroundPicture {
  url: string | null
  missing: boolean
  /** Null when it couldn't be read; the words are light then. */
  colour: number[] | null
}

function useBackgroundImage(version: number, wanted: boolean): BackgroundPicture {
  const [state, setState] = useState<BackgroundPicture>({ url: null, missing: false, colour: null })
  useEffect(() => {
    if (!wanted || version === 0) return
    let url: string | null = null
    let stale = false
    void api()
      .invoke('newtab:background')
      .then(async (image) => {
        const picture = image && new Blob([image.bytes.slice()], { type: image.type })
        const colour = picture && (await pictureColour(picture).catch(() => null))
        if (stale) return
        url = picture && URL.createObjectURL(picture)
        setState({ url, missing: !image, colour })
      })
    return () => {
      stale = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [version, wanted])
  return state
}

/** Only drawn when their flags are on. */
const Weather = () => (
  <>
    <div aria-hidden className="sc-stars" />
    <div aria-hidden className="sc-snow" />
  </>
)

function Backdrop({ config, image }: { config: NewTabConfig; image: string | null }) {
  if (config.background === 'color')
    return (
      <>
        <div aria-hidden className="fixed inset-0 -z-10" style={{ background: config.color }} />
        <Weather />
      </>
    )
  if (config.background !== 'image' || !image)
    return (
      <>
        <div aria-hidden className="sc-newtab-wash" />
        <div aria-hidden className="sc-aurora" />
        <Weather />
      </>
    )
  const blur = config.blur > 0 ? { filter: `blur(${config.blur}px)`, scale: '1.05' } : {}
  return (
    <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden">
      <img src={image} alt="" className="size-full object-cover" style={blur} />
      <div className="absolute inset-0" style={{ background: 'var(--sc-on-image-dark)', opacity: config.dim / 100 }} />
      <div aria-hidden className="sc-snow" />
    </div>
  )
}

/**
 * Typing with nothing to type in goes to the search box, or to the address bar on a new tab without
 * one. The box gets the keys before the letter lands, so that letter is typed into it too.
 */
function useTypeToSearch(on: boolean) {
  useEffect(() => {
    if (!on) return
    const typed = (e: KeyboardEvent) => {
      if (!startsTyping(e)) return
      const box = document.querySelector<HTMLInputElement>('#newtab-search')
      if (box) box.focus()
      else if (e.key.length === 1) {
        e.preventDefault()
        void api().invoke('newtab:type', e.key)
      }
    }
    window.addEventListener('keydown', typed)
    return () => window.removeEventListener('keydown', typed)
  }, [on])
}

/** What a new tab is for, over whatever else is on it: these lead in every layout. */
const LEADING: readonly NewTabWidgetId[] = ['logo', 'greeting', 'clock', 'search', 'ai', 'media']
/** As wide as the search box, in the middle. */
const NARROW = 'mx-auto w-full max-w-(--sc-newtab-narrow)'
/** All there is in the quiet one until the rest is asked for. */
const QUIET: readonly NewTabWidgetId[] = ['logo', 'greeting', 'clock', 'search']

/**
 * The widgets, in the arrangement picked at sc://design. In `stack` each is as wide as Customise says and in
 * the order it's in there. The others keep that order within their parts, and set the widths themselves.
 */
function Widgets({ layout, widgets, getStarted, draw }: { layout: NewTabLayoutId; widgets: NewTabWidget[]; getStarted: ReactNode; draw: (id: NewTabWidgetId) => ReactNode }) {
  const [more, setMore] = useState(false)
  // Someone new sees Get started under the search box, or after the first widget without one.
  const list = (some: NewTabWidget[], width: (widget: NewTabWidget) => string, started = true) => (
    <>
      {some.map((widget, index) => (
        <Fragment key={widget.id}>
          {/* A widget with nothing to show leaves no gap. */}
          <div className={cx('min-w-0 empty:hidden', width(widget))}>{draw(widget.id)}</div>
          {started && index === Math.max(0, some.findIndex(({ id }) => id === 'search')) && getStarted}
        </Fragment>
      ))}
      {started && some.length === 0 && getStarted}
    </>
  )
  const asSet = ({ size }: NewTabWidget) => (size === 'full' ? 'col-span-2' : '@max-[540px]:col-span-2')
  const leading = widgets.filter(({ id }) => LEADING.includes(id))
  const rest = widgets.filter(({ id }) => !LEADING.includes(id))

  if (layout === 'dashboard') {
    // Shortcuts are a row to themselves. One or two others would leave gaps in three columns.
    const cards = rest.filter(({ id }) => id !== 'shortcuts').length
    return (
      <>
        <div className={cx('col-span-2 grid grid-cols-2 gap-4 empty:hidden', NARROW)}>{list(leading, () => 'col-span-2')}</div>
        {rest.length > 0 && <div className={cx('col-span-2 grid items-start gap-4 pt-2', cards < 2 ? NARROW : cards === 2 ? 'grid-cols-2 @max-[540px]:grid-cols-1' : 'grid-cols-3 @max-[900px]:grid-cols-2 @max-[540px]:grid-cols-1')}>{list(rest, ({ id }) => (id === 'shortcuts' ? 'col-span-full' : ''), false)}</div>}
      </>
    )
  }
  if (layout === 'split') {
    const left = widgets.filter(({ id }) => LEADING.includes(id) || id === 'shortcuts')
    // With nothing for one of the sides, the other is in the middle and as narrow as it is in the others.
    if (left.length === 0 || left.length === widgets.length) return <div className={cx('col-span-2 grid grid-cols-2 gap-4', NARROW)}>{list(widgets, () => 'col-span-2')}</div>
    return (
      <div className="col-span-2 grid grid-cols-2 items-center gap-12 @max-[860px]:grid-cols-1 @max-[860px]:gap-4">
        {/* Halfway down beside a few widgets, but never past the first screen: a column of many would take the search box out of sight. */}
        <div className="grid min-h-[min(100%,100vh-7rem)] min-w-0 grid-cols-2 content-center gap-4 self-start @max-[860px]:min-h-0">{list(left, () => 'col-span-2')}</div>
        <div className="flex min-w-0 flex-col gap-4">{list(rest.filter(({ id }) => id !== 'shortcuts'), () => '', false)}</div>
      </div>
    )
  }
  if (layout === 'quiet') {
    const quiet = widgets.filter(({ id }) => QUIET.includes(id))
    const away = widgets.filter(({ id }) => !QUIET.includes(id))
    return (
      <>
        {list(quiet, () => 'col-span-2')}
        {away.length > 0 && (
          <div className="sc-over-all col-span-2 flex justify-center pt-2">
            <Button size="sm" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? 'Put the rest away' : 'Show the rest'}
              <ChevronDown aria-hidden size={16} className={cx('transition-transform', more && 'rotate-180')} />
            </Button>
          </div>
        )}
        {more && list(away, asSet, false)}
      </>
    )
  }
  return list(widgets, asSet)
}

export function NewTabPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [customising, setCustomising] = useState(() => new URLSearchParams(location.search).has('customise'))
  const [isPrivate, setPrivate] = useState(false)
  const latest = useRef<NewTabConfig | null>(null)
  const customise = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    document.title = 'New tab'
    // Opened at Customise, which is only a way in: it's a new tab like any other, with nothing in the address bar.
    if (location.search) history.replaceState(null, '', location.pathname)
    void api().invoke('browser:is-private').then(setPrivate)
    const load = () =>
      void api()
        .invoke('settings:get')
        .then((loaded) => {
          latest.current = { ...DEFAULT_NEW_TAB, ...loaded.newTab }
          setSettings(loaded)
        })
    load()
    // Another new tab may have changed the notes or the layout meanwhile. Read them again on coming
    // back, or the next change here saves this tab's old copy over them.
    const again = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])

  const config = useMemo(() => ({ ...DEFAULT_NEW_TAB, ...settings?.newTab }), [settings])
  const arrangement = (useMark('data-newtab-layout') ?? 'stack') as NewTabLayoutId
  const briefs = useBriefs()
  const picture = useBackgroundImage(config.imageVersion, config.background === 'image')
  const saving = useScreensaver()
  useTypeToSearch(settings?.typeToSearch === true && !saving && !customising)

  const update = useCallback<Update>((patch) => {
    // Based on the latest saved value, so that the delayed notes save can't undo another change.
    const next = { ...latest.current!, ...patch }
    latest.current = next
    setSettings((current) => current && { ...current, newTab: next })
    void api().invoke('settings:set', { newTab: next })
  }, [])

  if (!settings) return null
  const getStarted = !isPrivate && !customising && <GetStarted onCustomise={() => setCustomising(true)} />

  // A picture that synced from elsewhere exists only on that device, so it falls back to plain.
  const shown = picture.missing && config.background === 'image' ? { ...config, background: 'none' as const } : config
  // The tone of the words set straight on it. No picture picked yet draws the plain background, with the page's own colours.
  const onPicture = shown.background === 'image' && picture.url !== null
  const dark = onPicture ? !picture.colour || isDarkPicture(picture.colour, shown.dim) : shown.background === 'color' ? isDarkColor(shown.color) : undefined
  const tone = dark === undefined ? undefined : dark ? 'light' : 'dark'
  const logoOver = onPicture ? 'panel' : shown.background === 'color' ? (logoOn(shown.color) ?? 'panel') : undefined
  const widgets = config.widgets.filter((widget) => widgetShownAt(widget.when, new Date()))
  // Side by side takes the room it needs, whatever the width set for one under another.
  const layout: CSSProperties = { maxWidth: arrangement === 'dashboard' || arrangement === 'split' ? 'var(--sc-newtab-dashboard)' : config.width === 'wide' ? 'var(--sc-newtab-wide)' : 'var(--sc-newtab-narrow)' }

  if (saving)
    return (
      <div className="sc-newtab relative isolate h-full" data-tone={tone} data-picture={onPicture || undefined}>
        <Backdrop config={shown} image={picture.url} />
        <Screensaver config={config} clock={screensaverHasClock(config)} />
      </div>
    )

  return (
    <div className="sc-newtab relative isolate h-full overflow-y-auto" data-tone={tone} data-picture={onPicture || undefined}>
      <Backdrop config={shown} image={picture.url} />
      {/* Half-width widgets are side by side only where there's room for two, which the page's own width can't say while Customise is open. */}
      <main className={cx('@container flex min-h-full w-full flex-col px-8 pt-8 pb-20 max-[560px]:px-5', config.align === 'center' ? 'justify-center' : 'justify-start', customising && 'min-[900px]:pr-98')}>
        {!widgets.some(({ id }) => id === 'greeting') && <h1 className="sr-only">New tab</h1>}
        <div className="mx-auto grid w-full grid-cols-2 gap-4" style={layout}>
          {isPrivate && (
            <>
              <p className="sc-newtab-text sc-newtab-quiet col-span-2 text-center text-sm text-balance">
                This window is private. When it closes, its history, cookies and site data are deleted. Downloads stay, and websites and your network can still see what you do.
              </p>
              <PrivateVpnNote className="col-span-2 mx-auto" />
            </>
          )}
          {/* The search box's width where that isn't the page's. */}
          {!isPrivate && <BriefBanner issues={briefs} className={arrangement === 'dashboard' || arrangement === 'split' ? NARROW : undefined} />}
          <Widgets layout={arrangement} widgets={widgets} getStarted={getStarted} draw={(id) => <WidgetById id={id} config={config} update={update} settings={settings} logoOver={logoOver} />} />
        </div>
      </main>
      {customising ? (
        <CustomisePanel
          config={config}
          update={update}
          layout={arrangement}
          onLayout={(newTabLayout) => {
            setSettings((current) => current && { ...current, newTabLayout })
            void api().invoke('settings:set', { newTabLayout })
          }}
          onClose={() => {
            setCustomising(false)
            requestAnimationFrame(() => customise.current?.focus())
          }}
        />
      ) : (
        <div className="sc-over-all fixed right-4 bottom-4 flex items-center gap-2">
          {!isPrivate && <BriefsMenu issues={briefs} />}
          <Button ref={customise} size="sm" onClick={() => setCustomising(true)}>
            <Settings2 aria-hidden size={16} />
            Customise
          </Button>
        </div>
      )}
    </div>
  )
}
