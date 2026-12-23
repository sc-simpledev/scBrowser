import { ArrowUp, BookmarkPlus, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, EllipsisVertical, GitCompareArrows, Highlighter, List, Maximize2, Pencil, Presentation, RotateCcw, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import contentCss from '@scbrowser/ui/content.css?raw'
import { standaloneTokens } from '@scbrowser/ui/standalone'
import { Button, Chip, cx, IconButton, Input, Menu, MenuItem, MenuSeparator, Select } from '@scbrowser/ui'
import {
  cardKey,
  changeCounts,
  diffReports,
  DOCUMENT_FORMATS,
  quizCsv,
  dueLabel,
  isDue,
  orderCards,
  quizCardsOf,
  quizWorksheetHtml,
  REPORT_FORMATS,
  REPORT_THEMES,
  reportHtml,
  reportMarkdown,
  STRUCTURED_FORMATS,
  type CardProgress,
  type CitationSource,
  type QuizProgress,
  type Report,
  type ReportFormat,
  type ReportThemeId
} from '@scbrowser/shared'
import { ASK_LINE, ASK_LINE_TEXT, CHAT_CARD, PANE, PANE_HEAD, PANE_TITLE, PANE_TITLE_EXTRA, PANE_VERSIONS } from './chatLook'
import { ReplyMarkdown, ReportView, Thinking, type OpenSource } from './ReplyContent'
import { ResizeHandle } from './ResizeHandle'
import { PresentMode } from './PresentMode'
import { useCovers } from './useCovers'

// A saved report stands alone, so it takes the tokens but not the fonts they import.
const REPORT_CSS = `${standaloneTokens()}\n${contentCss}`

export type SaveReport = (title: string, format: ReportFormat, content: string) => Promise<boolean>

/** A menu that closes on a click elsewhere or Escape. */
function useDismiss(open: boolean, close: () => void) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) close()
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', dismiss)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', dismiss)
    }
  }, [open, close])
  return root
}

function DownloadMenu({ report, save, speakerNotes }: { report: Report; save: SaveReport; speakerNotes: boolean }) {
  const [note, setNote] = useState<string | null>(null)
  const hasQuiz = quizCardsOf(report).length > 0

  const run = (title: string, format: ReportFormat, content: string, waiting: string | null) => {
    setNote(waiting)
    void save(title, format, content)
      .then((saved) => setNote(saved ? 'Saved' : null))
      .catch(() => setNote("Couldn't save"))
  }
  const download = (format: ReportFormat) =>
    run(report.title, format, format === 'md' ? reportMarkdown(report) : STRUCTURED_FORMATS.includes(format) ? JSON.stringify(report) : reportHtml(report, REPORT_CSS), null)

  return (
    <>
      {note && (
        <span role="status" className="mr-1 text-sm whitespace-nowrap text-ink-2">
          {note}
        </span>
      )}
      <Menu
        label="Download as"
        align="end"
        width="w-64"
        trigger={(props) => (
          <Button size="sm" {...props}>
            Download
            <ChevronDown aria-hidden size={16} />
          </Button>
        )}
      >
        {(close) => {
          const pick = (go: () => void) => () => {
            close()
            go()
          }
          return (
            <>
              {DOCUMENT_FORMATS.map((format) => (
                <MenuItem key={format} label={REPORT_FORMATS[format].label} onClick={pick(() => download(format))} />
              ))}
              {(speakerNotes || hasQuiz) && <MenuSeparator />}
              {speakerNotes && <MenuItem label="Slides with speaker notes" title="Your AI writes what to say for each slide" onClick={pick(() => run(report.title, 'pptx', JSON.stringify({ ...report, speakerNotes: true }), 'Writing speaker notes…'))} />}
              {hasQuiz && <MenuItem label="Quiz worksheet (PDF)" title="Questions with room to write, and the answers on the last page" onClick={pick(() => run(`${report.title} worksheet`, 'pdf', quizWorksheetHtml(report, REPORT_CSS), null))} />}
              {hasQuiz && <MenuItem label={REPORT_FORMATS.csv.label} title="Question and answer rows, to import into Anki, Quizlet or a spreadsheet" onClick={pick(() => run(`${report.title} cards`, 'csv', quizCsv(report), null))} />}
            </>
          )
        }}
      </Menu>
    </>
  )
}

/** Less used actions, kept out of the header's way. */
function MoreMenu({ items }: { items: { label: string; icon: ReactNode; onClick: () => void }[] }) {
  if (items.length === 0) return null
  return (
    <Menu
      label="More report actions"
      align="end"
      width="w-60"
      trigger={(props) => (
        <IconButton label="More report actions" {...props}>
          <EllipsisVertical size={18} />
        </IconButton>
      )}
    >
      {(close) =>
        items.map((item) => (
          <MenuItem
            key={item.label}
            icon={item.icon}
            label={item.label}
            onClick={() => {
              close()
              item.onClick()
            }}
          />
        ))
      }
    </Menu>
  )
}

/** The report's sections, to jump between in a long one. */
function Outline({ headings, onJump }: { headings: { text: string; level: 2 | 3; index: number }[]; onJump: (index: number) => void }) {
  return (
    <Menu
      label="Sections"
      width="w-72"
      className="-ml-2 shrink-0"
      trigger={(props) => (
        <IconButton label="Sections" side="bottom" {...props}>
          <List size={18} />
        </IconButton>
      )}
    >
      {(close) =>
        headings.map((heading) => (
          <MenuItem
            key={heading.index}
            title={heading.text}
            label={<span className={heading.level === 3 ? 'pl-4 text-ink-2' : undefined}>{heading.text}</span>}
            onClick={() => {
              close()
              onJump(heading.index)
            }}
          />
        ))
      }
    </Menu>
  )
}

const MIN_WIDTH = 360

/** Beside the side panel in a small window there's no width left to read in, so the report lies over the panel instead: where, or null while it fits. */
function useOverPanel(pane: RefObject<HTMLElement | null>, card: boolean): { right: number; width: number } | null {
  const [over, setOver] = useState<{ right: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const row = pane.current?.parentElement
    const panel = row?.querySelector<HTMLElement>(':scope > aside[aria-label="Assistant"]')
    if (!card || !row || !panel) return
    const page = pane.current!.previousElementSibling
    const measure = () => {
      const taken = [...row.children].reduce((sum, one) => (one === pane.current || one === page ? sum : sum + one.getBoundingClientRect().width), 0)
      const fits = row.clientWidth - taken >= MIN_WIDTH
      const right = Math.round(row.getBoundingClientRect().right - panel.getBoundingClientRect().right)
      // What it covers can't be reached until it's closed.
      panel.inert = !fits
      setOver((now) => (fits ? null : now?.right === right && now.width === panel.offsetWidth ? now : { right, width: panel.offsetWidth }))
    }
    const watch = new ResizeObserver(measure)
    for (const one of [row, ...row.children]) if (one !== pane.current) watch.observe(one)
    measure()
    return () => {
      watch.disconnect()
      panel.inert = false
    }
  }, [pane, card])
  return over
}

type QuizCard = { question: string; answer: string }

export interface QuizMemory {
  load: (keys: string[]) => Promise<QuizProgress>
  record: (key: string, knew: boolean) => Promise<CardProgress>
}

/**
 * One question at a time: think of the answer, show it, then say how it went. Missed ones come
 * back at the end. With a memory, questions due for review come first, and each first answer
 * decides when that question comes back in a later session.
 */
function QuizMode({ cards, memory, progress, onClose }: { cards: QuizCard[]; memory?: QuizMemory; progress: QuizProgress; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useCovers(root)
  const [start] = useState(() => orderCards(cards, progress, Date.now()))
  const [queue, setQueue] = useState(start)
  const [shown, setShown] = useState(false)
  const [right, setRight] = useState(0)
  const [missed, setMissed] = useState(0)
  const [next, setNext] = useState<Record<string, CardProgress>>({})
  const card = queue[0]
  const answer = (knew: boolean) => {
    if (knew) setRight(right + 1)
    else setMissed(missed + 1)
    const key = cardKey(card!.question)
    // Only the first try counts towards when it comes back.
    if (memory && !next[key]) void memory.record(key, knew).then((saved) => setNext((current) => ({ ...current, [key]: saved })))
    setQueue(knew ? queue.slice(1) : [...queue.slice(1), card!])
    setShown(false)
  }
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      // Not from somewhere the space bar has its own use, such as the chat's box beside the quiz.
      else if (event.key === ' ' && card && !shown && !(event.target as Element | null)?.closest?.('input, textarea, select, button, a, [contenteditable]')) {
        event.preventDefault()
        setShown(true)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [card, shown, onClose])
  const done = cards.length - queue.length
  const now = Date.now()
  const comingBack = Object.values(next).reduce<Record<string, number>>((counts, saved) => {
    const when = dueLabel(saved.due, now)
    counts[when] = (counts[when] ?? 0) + 1
    return counts
  }, {})
  return (
    <div ref={root} role="dialog" aria-label="Quiz" className="absolute inset-0 z-20 flex flex-col bg-sidebar">
      <header className={PANE_HEAD}>
        <h2 className="flex-1 text-lg!">Quiz</h2>
        <span className="mr-2 text-sm text-ink-2 tabular-nums">
          {done} of {cards.length}
        </span>
        <IconButton label="Close quiz" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </header>
      <div className="mx-5 h-1.5 shrink-0 overflow-hidden rounded-xs bg-track">
        <div className="h-full bg-accent transition-[width] duration-(--sc-duration-slow)" style={{ width: `${(done / cards.length) * 100}%` }} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto p-6">
        {card ? (
          <>
            <div className="flex w-full max-w-140 flex-col gap-4 rounded-lg bg-page p-8">
              {progress[cardKey(card.question)] && isDue(progress[cardKey(card.question)], now) && <span className="text-sm text-ink-2">Due for review</span>}
              <p className="text-lg leading-[1.35] font-semibold">{card.question}</p>
              {shown && <p>{card.answer}</p>}
            </div>
            {shown ? (
              <div className="flex gap-2">
                <Button onClick={() => answer(false)}>
                  <RotateCcw aria-hidden size={16} />
                  Again
                </Button>
                <Button variant="primary" onClick={() => answer(true)}>
                  <Check aria-hidden size={16} />
                  Got it
                </Button>
              </div>
            ) : (
              <Button variant="primary" onClick={() => setShown(true)}>
                Show answer
              </Button>
            )}
            <p className="text-sm text-ink-2">Space shows the answer. Ones you miss come back at the end{memory ? ', and sooner next time' : ''}.</p>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-lg font-semibold">All {cards.length} done</p>
            <p>
              {missed === 0 ? 'You knew every one first time.' : `${right} right, with ${missed} ${missed === 1 ? 'retry' : 'retries'} along the way.`}
            </p>
            {Object.keys(comingBack).length > 0 && (
              <p className="text-ink-2">
                Coming back:{' '}
                {Object.entries(comingBack)
                  .map(([when, count]) => `${count} ${when}`)
                  .join(', ')}
                .
              </p>
            )}
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  setQueue(start)
                  setRight(0)
                  setMissed(0)
                }}
              >
                Start again
              </Button>
              <Button variant="primary" onClick={onClose}>
                Back to the report
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export interface PageHighlight {
  text: string
  title: string
  url: string
}

/** Highlights from pages, to add to a report as quotes that say where they came from. */
function HighlightPicker({ load, onPick, onClose }: { load: () => Promise<PageHighlight[]>; onPick: (highlight: PageHighlight) => void; onClose: () => void }) {
  const [items, setItems] = useState<PageHighlight[] | null>(null)
  const [filter, setFilter] = useState('')
  const root = useDismiss(true, onClose)
  useEffect(() => {
    void load().then(setItems)
  }, [load])
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (items ?? []).filter((item) => words.every((word) => `${item.text} ${item.title}`.toLowerCase().includes(word))).slice(0, 40)
  return (
    <div ref={root} role="dialog" aria-label="Add a highlight" className="sc-popup absolute top-full right-0 z-10 mt-1 flex max-h-96 w-88 flex-col gap-1 overflow-hidden p-2">
      <Input
        autoFocus
        aria-label="Find a highlight"
        placeholder="Find a highlight"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto">
        {items === null && <p className="p-2 text-ink-2">Loading…</p>}
        {items?.length === 0 && <p className="p-2 text-ink-2">No highlights yet. Select words on a page, right-click and pick Highlight.</p>}
        {shown.map((item, index) => (
          <button key={index} type="button" onClick={() => onPick(item)} className="flex w-full flex-col gap-0.5 rounded-sm px-2 py-2 text-left hover:bg-soft">
            <span className="line-clamp-2">“{item.text}”</span>
            <span className="truncate text-sm text-ink-2">{item.title || item.url}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Asks for a new draft, or asks a question answered here without changing the report. */
function ChangeBox({ busy, onRevise, onAsk }: { busy: boolean; onRevise?: (change: string) => void; onAsk?: (question: string) => Promise<string> }) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'change' | 'ask'>(onRevise ? 'change' : 'ask')
  const [answer, setAnswer] = useState<{ question: string; text: string | null; error: string | null } | null>(null)
  const asking = answer !== null && answer.text === null && answer.error === null
  const submit = () => {
    const value = text.trim()
    if (!value || busy || asking) return
    setText('')
    if (mode === 'change' && onRevise) return onRevise(value)
    if (!onAsk) return
    setAnswer({ question: value, text: null, error: null })
    void onAsk(value)
      .then((reply) => setAnswer({ question: value, text: reply, error: null }))
      .catch((error: Error) => setAnswer({ question: value, text: null, error: error.message.replace(/^.*Error: /, '') }))
  }
  return (
    <div className="flex shrink-0 flex-col gap-3 px-4 pb-4">
      {answer && (
        <div role="region" aria-label="Answer" className={cx(CHAT_CARD, 'sc-scroll-quiet max-h-64 gap-1.5! overflow-y-auto')}>
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 font-semibold">{answer.question}</p>
            <IconButton size="sm" label="Close answer" onClick={() => setAnswer(null)}>
              <X size={14} />
            </IconButton>
          </div>
          {answer.text !== null ? (
            <ReplyMarkdown text={answer.text} onOpenLink={() => undefined} />
          ) : answer.error ? (
            <p role="alert" className="text-danger">
              {answer.error}
            </p>
          ) : (
            <Thinking />
          )}
        </div>
      )}
      <form
        aria-label={mode === 'change' ? 'Ask for a change' : 'Ask about this report'}
        className={cx(ASK_LINE, onRevise && onAsk && 'pl-1!')}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {onRevise && onAsk && (
          <div role="tablist" aria-label="What to do" className="sc-seg sc-seg--sm mr-2 shrink-0 p-0.5!">
            {(['change', 'ask'] as const).map((id) => (
              <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setMode(id)}>
                {id === 'change' ? 'Change' : 'Ask'}
              </button>
            ))}
          </div>
        )}
        <input
          aria-label={mode === 'change' ? 'Change to make' : 'Question about the report'}
          placeholder={mode === 'change' ? 'Ask for a change, like “make it shorter”' : 'Ask about it, like “what does headway mean?”'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={ASK_LINE_TEXT}
        />
        <IconButton label={mode === 'change' ? 'Ask for this change' : 'Ask this question'} type="submit" variant="primary" disabled={busy || asking || !text.trim()}>
          <ArrowUp size={18} />
        </IconButton>
      </form>
    </div>
  )
}

/** Saves the report's layout as a new kind of report, under a name the person picks. */
function TemplateNamer({ initial, onSave, onClose }: { initial: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial)
  const root = useDismiss(true, onClose)
  return (
    <div ref={root} className="sc-popup absolute top-full right-2 z-10 mt-1 w-88 p-5">
      <form
        aria-label="Save as a template"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onSave(name.trim())
        }}
      >
        <label className="sc-label mb-0!" htmlFor="template-name">
          Template name
        </label>
        <Input
          id="template-name"
          autoFocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value.replace(/["\n]/g, ''))}
        />
        <p className="text-sm text-ink-2">Keeps the sections and kinds of block, not the words, so it works for any topic. It shows in Make a report.</p>
        <div className="flex gap-2">
          <Button variant="primary" type="submit" disabled={!name.trim()}>
            Save template
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  )
}

interface ReportPaneProps {
  report: Report
  /** Every draft of this report, oldest first. */
  versions: Report[]
  onSelect: (report: Report) => void
  /** Left out when AI isn't available. */
  onRevise?: (change: string) => void
  /** A question about the report, answered beside it. Left out when AI isn't available. */
  onAsk?: (question: string) => Promise<string>
  /** A reply is on its way. */
  busy: boolean
  save: SaveReport
  onClose: () => void
  /** When set, offers to continue on the full-page assistant. */
  onExpand?: () => void
  /** Beside a web page, on the browser's frame: a card of its own, as the page is. */
  card?: boolean
  width: number
  onWidth: (width: number) => void
  onWidthCommit: (width: number) => void
  onDragging?: (dragging: boolean) => void
  /** The pages the reply that wrote it drew on, listed at the end and in downloads. */
  sources?: CitationSource[]
  onOpenSource?: OpenSource
  /** Offers editing in place; each change arrives as the whole edited report. */
  onEdit?: (next: Report) => void
  /** The design saved for this report, and where to save a new pick. */
  design?: ReportThemeId | null
  onDesign?: (theme: ReportThemeId) => void
  /** Remembers quiz answers across sessions. */
  quizMemory?: QuizMemory
  /** Highlights to add while editing. */
  loadHighlights?: () => Promise<PageHighlight[]>
  /** Saves the layout as a template, resolving to a note to show. */
  onSaveTemplate?: (name: string) => Promise<string>
  /** Speaker notes need AI. */
  speakerNotes?: boolean
  /** Writes what to say for each slide while presenting. Left out when AI isn't available. */
  loadNotes?: (report: Report) => Promise<string[]>
}

/** A report beside the conversation, with room to read it, ways to change it and ways to take it elsewhere. */
export function ReportPane(props: ReportPaneProps) {
  const { report, versions, onSelect, onRevise, onAsk, busy, save, onClose, onExpand, width, onWidth, onWidthCommit, onDragging, sources, onOpenSource, onEdit, design: savedDesign, onDesign, quizMemory, loadHighlights, onSaveTemplate, speakerNotes = false, loadNotes, card = false } = props
  // A design is a way of looking at the report, so it carries across drafts.
  const [picked, setPicked] = useState<ReportThemeId | null>(null)
  const design = picked ?? savedDesign ?? null
  const [editing, setEditing] = useState(false)
  const [quiz, setQuiz] = useState(false)
  const [picking, setPicking] = useState(false)
  const [naming, setNaming] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [comparing, setComparing] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<QuizProgress>({})
  const cards = quizCardsOf(report)
  const cardKeys = cards.map((card) => cardKey(card.question)).join(',')
  const shown = { ...report, theme: design ?? report.theme }
  const withSources = sources?.length ? { ...shown, sources: sources.map(({ n, title, url }) => ({ n, title, url })) } : shown
  const index = versions.findIndex((version) => JSON.stringify(version) === JSON.stringify(report))
  const pane = useRef<HTMLElement>(null)
  const over = useOverPanel(pane, !!card)
  const headings = report.blocks.flatMap((block, at) => (block.type === 'heading' ? [{ text: block.text, level: block.level, index: at }] : []))
  const jump = (blockIndex: number) => {
    // Headings are the article's only h2 and h3 besides Sources, in the order of their blocks.
    const nth = headings.findIndex((heading) => heading.index === blockIndex)
    body.current?.querySelectorAll('article > h2, article > h3, article > .change > h2, article > .change > h3')[nth]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  const earlier = index > 0 ? versions[index - 1]! : null
  const diff = useMemo(() => (comparing && earlier ? diffReports(earlier, report) : null), [comparing, earlier, report])
  const counts = diff ? changeCounts(diff.changes) : null
  // A draft arriving while editing ends the editing, as the text being typed into has gone.
  useEffect(() => setEditing(false), [busy])
  useEffect(() => {
    if (!earlier) setComparing(false)
  }, [earlier])
  // Another report keeps its own design.
  useEffect(() => setPicked(null), [report.title])
  useEffect(() => {
    if (!quizMemory || !cardKeys) return
    void quizMemory.load(cardKeys.split(',')).then(setProgress)
  }, [quizMemory, cardKeys, quiz])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  const now = Date.now()
  const due = quizMemory ? cards.filter((card) => progress[cardKey(card.question)] && isDue(progress[cardKey(card.question)], now)).length : 0
  const more = [
    {
      label: copied ? 'Copied' : 'Copy as Markdown',
      icon: <Copy size={16} />,
      onClick: () =>
        void navigator.clipboard.writeText(reportMarkdown(withSources)).then(() => {
          setCopied(true)
          setNotice('Copied as Markdown')
          setTimeout(() => setCopied(false), 1500)
        })
    },
    { label: 'Present as slides', icon: <Presentation size={16} />, onClick: () => setPresenting(true) },
    ...(onSaveTemplate ? [{ label: 'Save as a template', icon: <BookmarkPlus size={16} />, onClick: () => setNaming(true) }] : []),
    ...(onExpand ? [{ label: 'Open in a full page', icon: <Maximize2 size={16} />, onClick: onExpand }] : [])
  ]
  return (
    <section ref={pane} aria-label="Report" className={cx(PANE, over ? 'absolute! inset-y-0 z-30' : card && 'ml-(--sc-panel-gap) shrink-[99]')} style={over ?? { width, flexBasis: width }}>
      {!over && <ResizeHandle label="Report width" edge="left" width={width} min={MIN_WIDTH} max={Math.max(MIN_WIDTH, innerWidth - 320)} onWidth={onWidth} onCommit={onWidthCommit} onDragging={onDragging} />}
      <header className={PANE_HEAD}>
        {headings.length > 1 && !comparing && <Outline headings={headings} onJump={jump} />}
        <div className={cx(PANE_TITLE, PANE_TITLE_EXTRA)} title={report.title}>
          {report.title}
        </div>
        {notice && (
          <span role="status" className="sc-popup pointer-events-none absolute top-full right-3 z-10 mt-2 rounded-md px-3.5 py-2 text-sm whitespace-nowrap">
            {notice}
          </span>
        )}
        {cards.length > 0 && (
          <Button size="sm" className="shrink-0" onClick={() => setQuiz(true)}>
            Quiz me
            {due > 0 && <span className="font-regular tabular-nums">{due} due</span>}
          </Button>
        )}
        {onEdit && (
          <IconButton label={editing ? 'Done editing' : 'Edit text'} aria-pressed={editing} disabled={busy || comparing} onClick={() => setEditing(!editing)}>
            {editing ? <Check size={18} /> : <Pencil size={18} />}
          </IconButton>
        )}
        <Select
          aria-label="Design"
          className="h-9! w-auto text-sm"
          value={shown.theme}
          onChange={(e) => {
            setPicked(e.target.value as ReportThemeId)
            onDesign?.(e.target.value as ReportThemeId)
          }}
        >
          {REPORT_THEMES.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <DownloadMenu report={withSources} save={save} speakerNotes={speakerNotes} />
        <MoreMenu items={more} />
        <IconButton label="Close report" onClick={onClose}>
          <X size={18} />
        </IconButton>
        {naming && onSaveTemplate && (
          <TemplateNamer
            initial={report.kind ?? report.title.slice(0, 60)}
            onClose={() => setNaming(false)}
            onSave={(name) => {
              setNaming(false)
              void onSaveTemplate(name).then(setNotice, () => setNotice("Couldn't save the template"))
            }}
          />
        )}
      </header>
      {versions.length > 1 && index !== -1 && (
        <nav aria-label="Versions" className={PANE_VERSIONS}>
          <IconButton size="sm" label="Earlier version" disabled={index === 0} onClick={() => onSelect(versions[index - 1]!)}>
            <ChevronLeft size={16} />
          </IconButton>
          <span role="status">
            Version {index + 1} of {versions.length}
          </span>
          <IconButton size="sm" label="Later version" disabled={index === versions.length - 1} onClick={() => onSelect(versions[index + 1]!)}>
            <ChevronRight size={16} />
          </IconButton>
          {earlier && (
            <Chip
              on={comparing}
              title={`Marks what changed since version ${index}`}
              onClick={() => {
                setComparing(!comparing)
                setEditing(false)
              }}
              className="ml-1"
            >
              <GitCompareArrows aria-hidden size={14} />
              {counts ? (counts.added + counts.removed === 0 ? 'No changes' : `${counts.added} added, ${counts.removed} removed`) : 'What changed'}
            </Chip>
          )}
        </nav>
      )}
      {editing && (
        <div role="status" className="relative mx-4 mb-3 flex min-h-11 shrink-0 items-center gap-2 rounded-md bg-accent-soft py-1 pr-1.5 pl-4 text-sm text-on-accent-soft">
          <span className="min-w-0 flex-1">Click any text to change it. Empty a line to remove it. Esc undoes the one you're in.</span>
          {loadHighlights && onEdit && (
            <div className="relative shrink-0">
              <Button size="sm" aria-expanded={picking} onClick={() => setPicking(!picking)}>
                <Highlighter aria-hidden size={14} />
                Add a highlight
              </Button>
              {picking && (
                <HighlightPicker
                  load={loadHighlights}
                  onClose={() => setPicking(false)}
                  onPick={(highlight) => {
                    setPicking(false)
                    const from = highlight.title || (URL.canParse(highlight.url) ? new URL(highlight.url).host : highlight.url)
                    onEdit({ ...report, blocks: [...report.blocks, { type: 'quote', text: `“${highlight.text.trim()}” (${from})` }] })
                    setNotice('Highlight added at the end')
                  }}
                />
              )}
            </div>
          )}
        </div>
      )}
      <div ref={body} className="sc-scroll-quiet @container min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {busy && (
          <div className="mx-auto mb-3 max-w-180">
            <Thinking label="Working on it" />
          </div>
        )}
        <div className="mx-auto max-w-190 rounded-lg bg-page p-9 @max-[30rem]:p-6">
          {diff ? (
            <ReportView report={{ ...shown, blocks: diff.blocks }} changes={diff.changes} sources={sources} onOpenSource={onOpenSource} />
          ) : (
            <ReportView report={shown} sources={sources} onOpenSource={onOpenSource} onEdit={editing ? onEdit : undefined} />
          )}
        </div>
      </div>
      {(onRevise || onAsk) && <ChangeBox busy={busy} onRevise={onRevise} onAsk={onAsk} />}
      {presenting && <PresentMode report={withSources} loadNotes={loadNotes ? () => loadNotes(withSources) : undefined} onClose={() => setPresenting(false)} />}
      {quiz && cards.length > 0 && <QuizMode cards={cards} memory={quizMemory} progress={progress} onClose={() => setQuiz(false)} />}
    </section>
  )
}
