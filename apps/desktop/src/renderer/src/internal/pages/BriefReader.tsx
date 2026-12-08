import { ArrowLeft, ArrowUp, BellPlus, ChevronLeft, ChevronRight, Download, FileDown, FileText, Globe, PanelRight, Square, StickyNote, Trash2, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button, Chip, cx, IconButton, Input, menuKeys, Spinner } from '@scbrowser/ui'
import { briefPreview, cleanFollow, LENGTH_LABELS, MAX_BRIEF_FOLLOW, MAX_BRIEF_QUESTION, speechText, type BriefIssue, type BriefState, type CitationSource } from '@scbrowser/shared'
import { api } from '../api'
import { CopyReply, ReplyMarkdown } from '../../shared/ReplyContent'
import { useSpeak } from '../../shared/speak'
import { siteLabel } from '../../shared/urls'
import { isComposing } from '../../shared/composing'
import { cleanError, clock, listedSources, Monogram, openLink, openSource, readMinutes } from './briefParts'

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * A brief as a page to print: the text as it's drawn here (no scripts, images or raw HTML ever
 * reach it), with its sources, under a policy that blocks every request.
 */
function briefHtml(issue: BriefIssue, prose: HTMLElement, sources: BriefIssue['sources']): string {
  const list = sources.map((source) => `<li>${escapeHtml(source.title || siteLabel(source.url))} <span class="host">${escapeHtml(source.url)}</span></li>`).join('')
  const when = new Date(issue.createdAt).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(issue.title)}</title><style>
body{font:15px/1.65 system-ui,sans-serif;color:#111;max-width:680px;margin:0 auto}
h1{font-size:26px;letter-spacing:-.02em;margin:0 0 4px}.meta{color:#6b6b6b;font-size:12px;margin-bottom:24px}
h2,h3{font-size:17px;margin:22px 0 6px}ul,ol{padding-left:22px}li{margin:4px 0}li::marker{color:#2fa3a8}
button{all:unset}.sc-cite{display:inline-block;min-width:14px;padding:0 4px;border-radius:4px;background:#e6f4f5;color:#1b7479;font-size:10px;text-align:center;vertical-align:2px}
.sources{border-top:1px solid #e4e4e4;margin-top:28px;padding-top:12px;font-size:12px}.sources h2{font-size:12px;color:#555;margin:0 0 6px}.host{color:#8a8a8a}
</style></head><body><h1>${escapeHtml(issue.title)}</h1><div class="meta">${escapeHtml(when)} · AI Brief from scTerra</div>${prose.innerHTML}${list ? `<div class="sources"><h2>Sources</h2><ol>${list}</ol></div>` : ''}</body></html>`
}

/** A brief as Markdown, with its sources as a numbered list. */
const briefMarkdown = (issue: BriefIssue, sources: BriefIssue['sources']) =>
  `# ${issue.title}\n\n${issue.text}\n${sources.length ? `\n## Sources\n\n${sources.map((source) => `${source.n}. [${source.title || siteLabel(source.url)}](${source.url})`).join('\n')}\n` : ''}`

/** Save as PDF or Markdown, or add to the new tab's notes. */
function SaveMenu({ issue, sources, prose, onDone }: { issue: BriefIssue; sources: BriefIssue['sources']; prose: () => HTMLElement | null; onDone: (message: string) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  const run = (call: () => Promise<unknown>, success: (result: unknown) => string | null) => {
    setOpen(false)
    call()
      .then((result) => {
        const message = success(result)
        if (message) onDone(message)
      })
      .catch((error: unknown) => onDone(cleanError(error)))
  }
  const item = 'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-surface-hover'
  return (
    <div ref={root} className="relative">
      <Button variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Download aria-hidden size={13} strokeWidth={1.75} />
        Save
      </Button>
      {open && (
        <div role="menu" onKeyDown={menuKeys} aria-label="Save this brief" className="absolute top-8 right-0 z-10 flex w-52 flex-col rounded-lg border border-border bg-surface p-1 shadow-2">
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              const element = prose()
              if (element) run(() => api().invoke('report:save', issue.title, 'pdf', briefHtml(issue, element, sources)), (saved) => (saved ? 'Saved as a PDF' : null))
            }}
          >
            <FileText aria-hidden size={14} strokeWidth={1.75} className="text-text-faint" />
            Save as PDF
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => run(() => api().invoke('report:save', issue.title, 'md', briefMarkdown(issue, sources)), (saved) => (saved ? 'Saved as Markdown' : null))}>
            <FileDown aria-hidden size={14} strokeWidth={1.75} className="text-text-faint" />
            Save as Markdown
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => run(() => api().invoke('briefs:to-notes', issue.id), (message) => String(message))}>
            <StickyNote aria-hidden size={14} strokeWidth={1.75} className="text-text-faint" />
            Add to new tab notes
          </button>
        </div>
      )}
    </div>
  )
}

/** Follows a story from this brief, starting from any words selected in it. */
function FollowForm({ initial, onFollow, onCancel }: { initial: string; onFollow: (story: string) => Promise<void>; onCancel: () => void }) {
  const [story, setStory] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <form
      aria-label="Follow a story"
      className="flex flex-col gap-2 rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (story.trim()) onFollow(story).catch((error: unknown) => setProblem(cleanError(error)))
      }}
    >
      <span className="text-xs text-text-muted">Each brief after this starts with what's new on it.</span>
      <div className="flex gap-2">
        <Input ref={ref} aria-label="Story to follow" className="min-w-0 flex-1" maxLength={MAX_BRIEF_FOLLOW} placeholder="For example: the chip export rules" value={story} onChange={(e) => setStory(e.target.value)} />
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!story.trim()}>
          Follow
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
    </form>
  )
}

/** One question asked in the reader this time. Kept ones come from the brief itself. */
interface Turn {
  id: number
  question: string
  web: boolean
  answer: string | null
  /** Pages a web search found for it, numbered after the brief's own. */
  sources: CitationSource[]
  problem: string | null
}

/** Ways to start the brief's chat: a question, a search for what's new, a change. */
const STARTERS: { text: string; web?: true }[] = [{ text: 'What matters most here, and why?' }, { text: 'Search for what has happened since', web: true }, { text: 'Make it shorter, just the main points' }]

/**
 * The chat beside a brief, as Claude's project threads are: ask about it, have the web searched for
 * more, or ask for a change to it, which the brief then shows.
 */
function BriefThread({ issue, keep, onState }: { issue: BriefIssue; keep: boolean; onState: (state: BriefState) => void }) {
  const [draft, setDraft] = useState('')
  const [web, setWeb] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const logRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const kept = issue.questions ?? []
  const busy = turns.some((turn) => turn.answer === null && turn.problem === null)
  // The newest at the foot, in view.
  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [turns, kept.length])
  const settle = (id: number, patch: Partial<Turn>) => setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)))
  const ask = (text: string, withWeb: boolean) => {
    const question = text.trim()
    if (!question || busy) return
    const id = Date.now()
    setDraft('')
    setTurns((current) => [...current, { id, question, web: withWeb, answer: null, sources: [], problem: null }])
    api()
      .invoke('briefs:ask', issue.id, question, { web: withWeb })
      .then(async (reply) => {
        if (!reply.answer) return settle(id, { problem: 'The AI sent back nothing. Try again.' })
        // A change to the brief, or a question kept with it, shows once the brief is read again.
        if (reply.edited || keep) onState(await api().invoke('briefs:state'))
        // Kept, it's listed with the brief's own questions instead.
        if (keep) return setTurns((current) => current.filter((turn) => turn.id !== id))
        settle(id, { answer: reply.answer, sources: reply.sources })
      })
      .catch((error: unknown) => settle(id, { problem: cleanError(error) }))
  }
  const question = (text: string, searched: boolean) => (
    <p className="max-w-[88%] self-end rounded-lg bg-surface-active px-3 py-1.5 text-sm break-words whitespace-pre-wrap">
      {searched && <Globe aria-label="With a web search" size={11} strokeWidth={2} className="mr-1.5 inline align-[-1px] text-text-faint" />}
      {text}
    </p>
  )
  const answer = (text: string, sources: CitationSource[] = []) => (
    <div className="select-text text-sm">
      <ReplyMarkdown text={text} onOpenLink={openLink} sources={[...issue.sources, ...sources]} onOpenSource={openSource} />
    </div>
  )
  const empty = kept.length === 0 && turns.length === 0
  return (
    <aside aria-label="Ask about this brief" className="flex w-[380px] shrink-0 flex-col border-l border-border bg-surface max-[1000px]:w-80">
      <div className="flex h-11 shrink-0 items-center gap-2 px-4">
        <h2 className="text-sm font-medium">Ask scAI</h2>
        <span className="truncate text-xs text-text-faint">about this brief</span>
      </div>
      <div ref={logRef} role="log" aria-label="Questions about this brief" className="sc-scroll-quiet flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-4">
        {empty && (
          <div className="flex flex-col gap-3 pt-2">
            <p className="text-xs leading-relaxed text-text-muted">Ask about anything in it, have the web searched for more, or ask for a change and the brief shows it.</p>
            <div className="flex flex-col items-start gap-1.5">
              {STARTERS.map((starter) => (
                <button
                  key={starter.text}
                  type="button"
                  disabled={busy}
                  onClick={() => ask(starter.text, starter.web === true || web)}
                  className="flex min-h-8 items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-left text-xs text-text-muted transition-colors enabled:hover:border-border-strong enabled:hover:bg-surface-hover enabled:hover:text-text"
                >
                  {starter.web && <Globe aria-hidden size={12} strokeWidth={1.75} className="shrink-0" />}
                  {starter.text}
                </button>
              ))}
            </div>
          </div>
        )}
        {kept.map((entry) => (
          <div key={entry.askedAt} className="group/kept flex flex-col gap-1.5">
            <div className="flex items-start justify-end gap-1">
              <IconButton
                size="sm"
                label="Forget this question"
                className="opacity-0 transition-opacity group-hover/kept:opacity-100 focus-visible:opacity-100"
                onClick={() => void api().invoke('briefs:forget-question', issue.id, entry.askedAt).then(onState)}
              >
                <X size={12} strokeWidth={2} />
              </IconButton>
              {question(entry.question, (entry.sources?.length ?? 0) > 0)}
            </div>
            {answer(entry.answer, entry.sources)}
          </div>
        ))}
        {turns.map((turn) => (
          <div key={turn.id} className="flex flex-col gap-1.5">
            {question(turn.question, turn.web)}
            {turn.answer !== null && answer(turn.answer, turn.sources)}
            {turn.answer === null && turn.problem === null && (
              <p role="status" className="flex items-center gap-2 text-xs text-text-faint">
                <Spinner inverse label="Writing" />
                {turn.web ? 'Searching the web…' : 'Thinking…'}
              </p>
            )}
            {turn.problem && (
              <p role="alert" className="text-xs text-danger">
                {turn.problem}
              </p>
            )}
          </div>
        ))}
      </div>
      <form
        aria-label={`Ask about ${issue.title}`}
        className="m-3 mt-0 flex shrink-0 flex-col rounded-lg border border-border bg-field shadow-[0_1px_3px_oklch(0_0_0/0.05)] transition-colors focus-within:border-border-strong"
        onSubmit={(event) => {
          event.preventDefault()
          ask(draft, web)
        }}
      >
        <textarea
          ref={boxRef}
          rows={2}
          aria-label="Ask about this brief"
          maxLength={MAX_BRIEF_QUESTION}
          placeholder="Ask about this brief, or ask for a change"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (isComposing(event)) return
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              ask(draft, web)
            }
          }}
          className="max-h-40 min-h-14 w-full resize-none bg-transparent px-3 pt-2.5 text-sm leading-relaxed text-text outline-none [field-sizing:content] placeholder:text-text-faint"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <Chip on={web} size="sm" title={web ? 'Each question searches the web too. Press to stop.' : 'Search the web with each question'} onClick={() => setWeb(!web)}>
            <Globe aria-hidden size={12} strokeWidth={1.75} />
            Web search
          </Chip>
          <span className="flex-1" />
          <Button type="submit" variant="primary" aria-label="Ask" className="size-8 shrink-0 rounded-full px-0" disabled={!draft.trim() || busy}>
            <ArrowUp aria-hidden size={15} strokeWidth={2} />
          </Button>
        </div>
      </form>
    </aside>
  )
}

/**
 * A brief on a screen of its own, as Dia's Morning Brief is: set like an article, its sources at the
 * foot, and a chat beside it to ask about it, search for more, or change it.
 */
export function BriefReader({
  issue,
  list,
  canFollow,
  icons,
  keepQuestions,
  onState,
  onOpen,
  onClose,
  onDelete,
  onFollow
}: {
  issue: BriefIssue
  /** Every brief, newest first, to step through. */
  list: BriefIssue[]
  canFollow: boolean
  icons: Record<string, string>
  keepQuestions: boolean
  onState: (state: BriefState) => void
  onOpen: (id: string) => void
  onClose: () => void
  onDelete: () => void
  onFollow: (story: string) => Promise<void>
}) {
  const speech = useSpeak(issue.id)
  const sources = listedSources(issue.sources)
  const proseRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [following, setFollowing] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // Beside the brief where there's room for both.
  const [chat, setChat] = useState(() => innerWidth >= 900)
  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(null), 4000)
    return () => clearTimeout(timer)
  }, [note])
  // Another brief starts at its top.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    setFollowing(null)
  }, [issue.id])
  const at = list.findIndex((one) => one.id === issue.id)
  const newer = at > 0 ? list[at - 1] : undefined
  const older = at >= 0 ? list[at + 1] : undefined
  const written = new Date(issue.createdAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  const meta = [LENGTH_LABELS[issue.length], `${readMinutes(issue.text)} min read`, ...(sources.length ? [`${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`] : [])]
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-bg">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3">
        <Button variant="ghost" size="sm" onClick={onClose}>
          <ArrowLeft aria-hidden size={14} strokeWidth={1.75} />
          All briefs
        </Button>
        <span aria-hidden className="mx-1 h-4 w-px bg-border" />
        <IconButton size="sm" label={newer ? `Newer: ${newer.title}` : 'Newer brief'} disabled={!newer} onClick={() => newer && onOpen(newer.id)}>
          <ChevronLeft size={15} strokeWidth={1.75} />
        </IconButton>
        <IconButton size="sm" label={older ? `Older: ${older.title}` : 'Older brief'} disabled={!older} onClick={() => older && onOpen(older.id)}>
          <ChevronRight size={15} strokeWidth={1.75} />
        </IconButton>
        <span className="min-w-0 flex-1" />
        {note && (
          <span role="status" className="mr-2 truncate text-xs text-text-muted">
            {note}
          </span>
        )}
        <Button variant="ghost" size="sm" aria-pressed={speech.speaking} onClick={() => speech.toggle(`${issue.title}. ${speechText(issue.text)}`)}>
          {speech.speaking ? <Square aria-hidden size={11} strokeWidth={2} /> : <Volume2 aria-hidden size={13} strokeWidth={1.75} />}
          {speech.speaking ? 'Stop' : 'Listen'}
        </Button>
        <SaveMenu issue={issue} sources={sources} prose={() => proseRef.current} onDone={setNote} />
        {canFollow && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={following !== null}
            onClick={() => {
              const selected = window.getSelection()
              const inside = selected && proseRef.current?.contains(selected.anchorNode) ? selected.toString() : ''
              setFollowing(following === null ? cleanFollow(inside) : null)
            }}
          >
            <BellPlus aria-hidden size={13} strokeWidth={1.75} />
            Follow a story
          </Button>
        )}
        <CopyReply text={issue.text} />
        <IconButton size="sm" label="Delete this brief" onClick={onDelete}>
          <Trash2 size={13} strokeWidth={1.75} />
        </IconButton>
        <span aria-hidden className="mx-1 h-4 w-px bg-border" />
        <IconButton size="sm" label={chat ? 'Hide the chat' : 'Ask about this brief'} aria-pressed={chat} onClick={() => setChat(!chat)}>
          <PanelRight size={15} strokeWidth={1.75} />
        </IconButton>
      </header>
      <div className="flex min-h-0 flex-1">
        <div ref={scrollRef} className="sc-scroll-quiet min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <article aria-label={issue.title} className="mx-auto flex max-w-170 flex-col px-10 pt-12 pb-24 max-[720px]:px-5 max-[720px]:pt-8">
            <div className="flex items-center gap-2.5 text-xs text-text-faint">
              <Monogram name={issue.title} size="sm" />
              <span>
                <span className="font-medium text-text-muted">AI Brief</span> · {written} at {clock(issue.createdAt)}
              </span>
            </div>
            <h1 className="mt-5 text-[34px] leading-[1.12] font-semibold tracking-[-0.03em] text-balance max-[720px]:text-[28px]">{issue.title}</h1>
            {issue.topic.trim() && issue.topic.trim().toLowerCase() !== issue.title.trim().toLowerCase() && <p className="mt-2 text-md text-text-muted">{issue.topic}</p>}
            <p className="mt-5 border-y border-border py-2.5 text-xs text-text-muted">{meta.join(' · ')}</p>
            {issue.previousText !== undefined && (
              <div role="status" className="mt-4 flex items-center gap-2 rounded-md bg-surface-hover px-3 py-2 text-xs text-text-muted">
                <span className="flex-1">Changed as you asked in the chat.</span>
                <button type="button" className="font-medium text-link hover:text-link-hover" onClick={() => void api().invoke('briefs:undo-edit', issue.id).then(onState)}>
                  Undo
                </button>
              </div>
            )}
            {following !== null && (
              <div className="mt-4">
                <FollowForm
                  initial={following}
                  onCancel={() => setFollowing(null)}
                  onFollow={async (story) => {
                    await onFollow(story)
                    setFollowing(null)
                    setNote(`Following “${cleanFollow(story)}”`)
                  }}
                />
              </div>
            )}
            {speech.problem && (
              <p role="alert" className="mt-4 text-xs text-danger">
                {speech.problem}
              </p>
            )}
            <div ref={proseRef} className="sc-brief-prose sc-brief-reader mt-8 select-text">
              <ReplyMarkdown text={issue.text} onOpenLink={openLink} sources={issue.sources} onOpenSource={openSource} />
            </div>
            {sources.length > 0 && (
              <section aria-label="Sources" className="mt-12 flex flex-col gap-3">
                <h2 className="text-xs font-medium text-text-muted">Sources</h2>
                <ol className="grid grid-cols-2 gap-2 max-[560px]:grid-cols-1">
                  {sources.map((source) => {
                    const host = siteLabel(source.url)
                    const icon = icons[host]
                    return (
                      <li key={source.n} className="min-w-0">
                        <button
                          type="button"
                          title={source.url}
                          className="flex w-full items-center gap-2.5 rounded-md border border-border bg-surface px-2.5 py-2 text-left transition-colors hover:border-border-strong hover:bg-surface-hover"
                          onClick={() => openSource(source, { quote: null, seconds: null })}
                        >
                          <span className="grid size-5 shrink-0 place-items-center rounded-sm bg-accent-soft text-2xs font-medium text-link tabular-nums">{source.n}</span>
                          <span className="flex min-w-0 flex-col">
                            <span className="truncate text-xs font-medium">{source.title || host}</span>
                            <span className="flex min-w-0 items-center gap-1 text-2xs text-text-faint">
                              {icon && <img src={icon} alt="" className="size-3 shrink-0 rounded-[2px]" />}
                              <span className="truncate">{host}</span>
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )}
            {/* The next one a press away, as a paper's "continued" is. */}
            {older && (
              <button type="button" onClick={() => onOpen(older.id)} className="group mt-12 flex items-center gap-3.5 rounded-lg border border-border bg-surface px-4 py-3.5 text-left transition-colors hover:border-border-strong hover:bg-surface-hover">
                <Monogram name={older.title} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-2xs font-medium text-text-faint">Up next{older.unseen ? ' · New' : ''}</span>
                  <span className="truncate font-semibold">{older.title}</span>
                  <span className="truncate text-xs text-text-muted">{briefPreview(older.text, 140)}</span>
                </span>
                <ChevronRight aria-hidden size={15} strokeWidth={1.75} className={cx('shrink-0 text-text-faint transition-transform group-hover:translate-x-0.5')} />
              </button>
            )}
          </article>
        </div>
        {chat && <BriefThread key={issue.id} issue={issue} keep={keepQuestions} onState={onState} />}
      </div>
    </div>
  )
}
