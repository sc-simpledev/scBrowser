import { ArrowLeft, ArrowUp, BellPlus, ChevronLeft, ChevronRight, Download, FileDown, FileText, Globe, PanelRight, Square, StickyNote, Trash2, Volume2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import contentCss from '@scbrowser/ui/content.css?raw'
import { Button, Chip, cx, IconButton, Input, Menu, MenuItem, Notice, Spinner, useMark } from '@scbrowser/ui'
import { standaloneTokens } from '@scbrowser/ui/standalone'
import { briefParts, briefPreview, cleanFollow, LENGTH_LABELS, MAX_BRIEF_FOLLOW, MAX_BRIEF_QUESTION, speechText, type BriefIssue, type BriefState, type CitationSource } from '@scbrowser/shared'
import font from '../../../../../../../scstudios-ui/FamiljenGrotesk.woff2?inline'
import { api } from '../api'
import { LIST, ROW, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { SiteTile } from '../SiteTile'
import { REPLY } from '../../shared/chatLook'
import { CopyReply, ReplyMarkdown } from '../../shared/ReplyContent'
import { useSpeak } from '../../shared/speak'
import { siteLabel } from '../../shared/urls'
import { isComposing } from '../../shared/composing'
import { cleanError, clock, listedSources, openLink, openSource, readMinutes } from './briefParts'

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The font travels inside the page, as a printed brief can't load a file. */
const PRINT_CSS = `@font-face{font-family:'Familjen Grotesk';font-weight:400 700;src:url(${font}) format('woff2')}
${standaloneTokens()}
${contentCss}
body{max-width:68ch;margin:0 auto;background:var(--sc-page);color:var(--sc-ink);font:var(--sc-weight-regular) var(--sc-text-base)/1.6 var(--sc-font-sans)}
h1{margin:0;font-size:var(--sc-text-display);line-height:1.1;font-weight:var(--sc-weight-semibold);letter-spacing:-.03em}
.meta{margin:var(--sc-space-2) 0 var(--sc-space-6);font-size:var(--sc-text-sm);color:var(--sc-ink-2)}
.sc-prose{gap:var(--sc-space-3);line-height:1.6}
.sc-brief-part+.sc-brief-part{margin-top:var(--sc-space-4)}
.sc-prose p,.sc-prose ul,.sc-prose ol,.sc-prose blockquote{margin:0}
.sc-prose :is(h1,h2){margin:var(--sc-space-4) 0 0;font-size:var(--sc-text-lg);line-height:1.3;letter-spacing:-.01em}
.sc-prose h3{margin:var(--sc-space-2) 0 0;font-size:var(--sc-text-md)}
h2,h3{break-after:avoid}
button{border:0;background:none;font:inherit}
.sources{margin-top:var(--sc-space-8);font-size:var(--sc-text-sm)}
.sources h2{margin:0 0 var(--sc-space-2);font-size:var(--sc-text-lg)}
.sources ol{margin:0;padding-left:var(--sc-space-6)}
.sources li{margin:var(--sc-space-1) 0;overflow-wrap:anywhere}
.host{color:var(--sc-ink-2)}`

/**
 * A brief as a page to print: the text as it's drawn here (no scripts, images or raw HTML ever
 * reach it), with its sources, under a policy that blocks every request. Always light, as paper is.
 */
function briefHtml(issue: BriefIssue, prose: HTMLElement, sources: BriefIssue['sources']): string {
  const list = sources.map((source) => `<li value="${source.n}">${escapeHtml(source.title || siteLabel(source.url))} <span class="host">${escapeHtml(source.url)}</span></li>`).join('')
  const when = new Date(issue.createdAt).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  return `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${escapeHtml(issue.title)}</title><style>${PRINT_CSS}</style></head><body><h1>${escapeHtml(issue.title)}</h1><p class="meta">Written by AI in scTerra, ${escapeHtml(when)}</p>${prose.innerHTML}${list ? `<div class="sources"><h2>Sources</h2><ol>${list}</ol></div>` : ''}</body></html>`
}

/** A brief as Markdown, with its sources as a numbered list. */
const briefMarkdown = (issue: BriefIssue, sources: BriefIssue['sources']) =>
  `# ${issue.title}\n\n${issue.text}\n${sources.length ? `\n## Sources\n\n${sources.map((source) => `${source.n}. [${source.title || siteLabel(source.url)}](${source.url})`).join('\n')}\n` : ''}`

/** The words on the bar's buttons, left to their icons where there's no room. */
const BAR_WORDS = 'max-[720px]:sr-only'

/** Save as PDF or Markdown, or add to the new tab's notes. */
function SaveMenu({ issue, sources, prose, onDone }: { issue: BriefIssue; sources: BriefIssue['sources']; prose: () => HTMLElement | null; onDone: (message: string) => void }) {
  const run = (call: () => Promise<unknown>, success: (result: unknown) => string | null) =>
    void call()
      .then((result) => {
        const message = success(result)
        if (message) onDone(message)
      })
      .catch((error: unknown) => onDone(cleanError(error)))
  return (
    <Menu
      label="Save this brief"
      align="end"
      width="w-60"
      trigger={(props) => (
        <Button variant="ghost" size="sm" aria-label="Save" {...props}>
          <Download aria-hidden size={16} />
          <span className={BAR_WORDS}>Save</span>
        </Button>
      )}
    >
      {(close) => (
        <>
          <MenuItem
            icon={<FileText size={18} />}
            label="Save as PDF"
            onClick={() => {
              close()
              const element = prose()
              if (element) run(() => api().invoke('report:save', issue.title, 'pdf', briefHtml(issue, element, sources)), (saved) => (saved ? 'Saved as a PDF' : null))
            }}
          />
          <MenuItem
            icon={<FileDown size={18} />}
            label="Save as Markdown"
            onClick={() => {
              close()
              run(() => api().invoke('report:save', issue.title, 'md', briefMarkdown(issue, sources)), (saved) => (saved ? 'Saved as Markdown' : null))
            }}
          />
          <MenuItem
            icon={<StickyNote size={18} />}
            label="Add to new tab notes"
            onClick={() => {
              close()
              run(() => api().invoke('briefs:to-notes', issue.id), (message) => String(message))
            }}
          />
        </>
      )}
    </Menu>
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
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (story.trim()) onFollow(story).catch((error: unknown) => setProblem(cleanError(error)))
      }}
    >
      <p className="text-ink-2">Each brief after this starts with what's new on it.</p>
      <div className="flex flex-wrap gap-2">
        <Input ref={ref} aria-label="Story to follow" className="min-w-0 flex-1 basis-56" maxLength={MAX_BRIEF_FOLLOW} placeholder="For example: the chip export rules" value={story} onChange={(e) => setStory(e.target.value)} />
        <Button type="submit" disabled={!story.trim()}>
          Follow
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {problem && (
        <p role="alert" className="sc-error mt-0">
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
    <p className="sc-said max-w-[88%] self-end rounded-md bg-accent-soft px-3.5 py-2 break-words whitespace-pre-wrap text-on-accent-soft">
      {searched && <Globe aria-label="With a web search" size={16} className="mr-1.5 inline align-text-bottom" />}
      {text}
    </p>
  )
  const answer = (text: string, sources: CitationSource[] = [], arriving = false) => (
    <div className={cx(REPLY, 'select-text')}>
      <ReplyMarkdown text={text} onOpenLink={openLink} sources={[...issue.sources, ...sources]} onOpenSource={openSource} arriving={arriving} />
    </div>
  )
  const empty = kept.length === 0 && turns.length === 0
  return (
    // Beside the brief, or over it where there's only room for one.
    <aside aria-label="Ask about this brief" className="mr-4 mb-4 flex w-95 shrink-0 flex-col rounded-lg bg-panel max-[1000px]:w-80 max-[720px]:absolute max-[720px]:inset-x-3 max-[720px]:top-0 max-[720px]:bottom-3 max-[720px]:z-10 max-[720px]:mr-0 max-[720px]:mb-0 max-[720px]:w-auto">
      <h2 className="shrink-0 px-5 pt-5 pb-3 text-lg leading-[1.3]">Ask about this brief</h2>
      <div ref={logRef} role="log" aria-label="Questions about this brief" className="sc-scroll-quiet flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-4">
        {empty && (
          <div className="flex flex-col gap-4">
            <p className="text-ink-2">Ask about anything in it, have the web searched for more, or ask for a change and the brief shows it.</p>
            <div className="flex flex-col items-start gap-2">
              {STARTERS.map((starter) => (
                <Button key={starter.text} size="sm" disabled={busy} onClick={() => ask(starter.text, starter.web === true || web)} className="h-auto min-h-9 max-w-full py-1.5 text-left whitespace-normal">
                  {starter.web && <Globe aria-hidden size={16} className="shrink-0" />}
                  {starter.text}
                </Button>
              ))}
            </div>
          </div>
        )}
        {kept.map((entry) => (
          <div key={entry.askedAt} className="group/kept flex flex-col gap-3">
            <div className="flex items-start justify-end gap-1">
              <IconButton
                size="sm"
                label="Forget this question"
                className="mt-1 opacity-0 transition-opacity group-hover/kept:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={() => void api().invoke('briefs:forget-question', issue.id, entry.askedAt).then(onState)}
              >
                <X size={14} />
              </IconButton>
              {question(entry.question, (entry.sources?.length ?? 0) > 0)}
            </div>
            {answer(entry.answer, entry.sources)}
          </div>
        ))}
        {turns.map((turn) => (
          <div key={turn.id} className="flex flex-col gap-3">
            {question(turn.question, turn.web)}
            {turn.answer !== null && answer(turn.answer, turn.sources, true)}
            {turn.answer === null && turn.problem === null && (
              <p role="status" className="flex items-center gap-2 text-ink-2">
                <Spinner inverse label="Writing" />
                {turn.web ? 'Searching the web…' : 'Thinking…'}
              </p>
            )}
            {turn.problem && (
              <p role="alert" className="sc-error mt-0">
                {turn.problem}
              </p>
            )}
          </div>
        ))}
      </div>
      <form
        aria-label={`Ask about ${issue.title}`}
        className="m-3 mt-0 flex shrink-0 flex-col rounded-md border border-outline bg-raised has-[textarea:focus-visible]:outline-3 has-[textarea:focus-visible]:outline-focus-ring"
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
          className="max-h-40 min-h-16 w-full resize-none bg-transparent px-3.5 pt-3 outline-none [field-sizing:content]"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <Chip on={web} title={web ? 'Each question searches the web too. Press to stop.' : 'Search the web with each question'} onClick={() => setWeb(!web)}>
            <Globe aria-hidden size={16} />
            Web search
          </Chip>
          <span className="flex-1" />
          <IconButton type="submit" variant="primary" label="Ask" disabled={!draft.trim() || busy}>
            <ArrowUp aria-hidden size={18} />
          </IconButton>
        </div>
      </form>
    </aside>
  )
}

/**
 * A brief on a screen of its own: set like an article, its sources at the foot, and a chat beside it to
 * ask about it, search for more, or change it.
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
  // It covers the window, so the sidebar under it can't be reached until it's closed.
  useLayoutEffect(() => {
    const sidebar = document.querySelector<HTMLElement>('nav[aria-label="Browser pages"]')
    if (!sidebar) return
    sidebar.inert = true
    return () => {
      sidebar.inert = false
    }
  }, [])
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
  // Set in columns, or on cards, a part at a time: down one column and up to the next is only pleasant for a few lines.
  const look = useMark('data-brief')
  const inParts = look === 'cards' || look === 'newspaper'
  const parts = inParts ? briefParts(issue.text) : [issue.text]
  const at = list.findIndex((one) => one.id === issue.id)
  const newer = at > 0 ? list[at - 1] : undefined
  const older = at >= 0 ? list[at + 1] : undefined
  const written = new Date(issue.createdAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  const meta = [LENGTH_LABELS[issue.length], `${readMinutes(issue.text)} min read`, ...(sources.length ? [`${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`] : [])]
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-page">
      <header className="flex h-14 shrink-0 items-center gap-1 px-4 max-[720px]:px-2">
        <Button variant="ghost" size="sm" aria-label="All briefs" onClick={onClose}>
          <ArrowLeft aria-hidden size={16} />
          <span className={BAR_WORDS}>All briefs</span>
        </Button>
        <IconButton label={newer ? `Newer: ${newer.title}` : 'Newer brief'} disabled={!newer} onClick={() => newer && onOpen(newer.id)}>
          <ChevronLeft size={18} />
        </IconButton>
        <IconButton label={older ? `Older: ${older.title}` : 'Older brief'} disabled={!older} onClick={() => older && onOpen(older.id)}>
          <ChevronRight size={18} />
        </IconButton>
        <span className="flex min-w-0 flex-1 justify-end">
          {note && (
            <span role="status" className="mr-2 truncate text-sm text-ink-2">
              {note}
            </span>
          )}
        </span>
        <Button variant="ghost" size="sm" aria-label={speech.speaking ? 'Stop' : 'Listen'} aria-pressed={speech.speaking} onClick={() => speech.toggle(`${issue.title}. ${speechText(issue.text)}`)}>
          {speech.speaking ? <Square aria-hidden size={14} /> : <Volume2 aria-hidden size={16} />}
          <span className={BAR_WORDS}>{speech.speaking ? 'Stop' : 'Listen'}</span>
        </Button>
        <SaveMenu issue={issue} sources={sources} prose={() => proseRef.current} onDone={setNote} />
        {canFollow && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Follow a story"
            aria-expanded={following !== null}
            onClick={() => {
              const selected = window.getSelection()
              const inside = selected && proseRef.current?.contains(selected.anchorNode) ? selected.toString() : ''
              setFollowing(following === null ? cleanFollow(inside) : null)
            }}
          >
            <BellPlus aria-hidden size={16} />
            <span className={BAR_WORDS}>Follow a story</span>
          </Button>
        )}
        <CopyReply text={issue.text} />
        <IconButton label="Delete this brief" onClick={onDelete}>
          <Trash2 size={16} />
        </IconButton>
        <IconButton label={chat ? 'Hide the chat' : 'Ask about this brief'} aria-pressed={chat} onClick={() => setChat(!chat)}>
          <PanelRight size={18} />
        </IconButton>
      </header>
      <div className="relative flex min-h-0 flex-1">
        <div ref={scrollRef} className="sc-scroll-quiet min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <article aria-label={issue.title} className="sc-brief-reader mx-auto flex flex-col gap-8 px-8 pt-8 pb-20 max-[720px]:px-5 max-[720px]:pt-4">
            <header className="flex flex-col gap-2">
              <h1 className="text-balance [overflow-wrap:anywhere]">{issue.title}</h1>
              {issue.topic.trim() && issue.topic.trim().toLowerCase() !== issue.title.trim().toLowerCase() && <p className="text-md">{issue.topic}</p>}
              <p className="flex flex-wrap gap-x-4 text-ink-2">
                <span>
                  Written by AI, {written} at {clock(issue.createdAt)}
                </span>
                <span>{meta.join(' · ')}</span>
              </p>
            </header>
            {issue.previousText !== undefined && (
              <div role="status">
                <Notice
                  action={
                    <button type="button" className="sc-link" onClick={() => void api().invoke('briefs:undo-edit', issue.id).then(onState)}>
                      Undo
                    </button>
                  }
                >
                  Changed as you asked in the chat.
                </Notice>
              </div>
            )}
            {following !== null && (
              <FollowForm
                initial={following}
                onCancel={() => setFollowing(null)}
                onFollow={async (story) => {
                  await onFollow(story)
                  setFollowing(null)
                  setNote(`Following “${cleanFollow(story)}”`)
                }}
              />
            )}
            {speech.problem && (
              <p role="alert" className="sc-error mt-0">
                {speech.problem}
              </p>
            )}
            <div ref={proseRef} className="select-text">
              {!inParts ? (
                <ReplyMarkdown text={issue.text} onOpenLink={openLink} sources={issue.sources} onOpenSource={openSource} />
              ) : (
                parts.map((part, index) => (
                  <section key={index} className={cx('sc-brief-part', look === 'cards' && 'sc-panel')}>
                    <ReplyMarkdown text={part} onOpenLink={openLink} sources={issue.sources} onOpenSource={openSource} />
                  </section>
                ))
              )}
            </div>
            {sources.length > 0 && (
              <section aria-label="Sources" className="flex flex-col gap-2 pt-4">
                <h2 className="text-lg leading-[1.3]">Sources</h2>
                <ol className={cx(LIST, '-mx-2')}>
                  {sources.map((source) => {
                    const host = siteLabel(source.url)
                    return (
                      <li key={source.n}>
                        <button type="button" title={source.url} className={cx(ROW, 'w-full text-left')} onClick={() => openSource(source, { quote: null, seconds: null })}>
                          {/* The number its mark in the text has. */}
                          <span className="min-w-5 shrink-0 text-right text-ink-2 tabular-nums">{source.n}</span>
                          <SiteTile name={host.replace(/^www\./, '')} icon={icons[host]} />
                          <span className={ROW_TEXT}>
                            <span className={ROW_TITLE}>{source.title || host}</span>
                            {source.title && <span className={ROW_META}>{host}</span>}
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
              <section aria-label="Up next" className="flex flex-col gap-2">
                <h2 className="text-lg leading-[1.3]">Up next</h2>
                <button type="button" onClick={() => onOpen(older.id)} className={cx(ROW, '-mx-2 text-left')}>
                  <SiteTile name={older.title} />
                  <span className={ROW_TEXT}>
                    <span className="flex min-w-0 items-baseline gap-3">
                      <span className={ROW_TITLE}>{older.title}</span>
                      {older.unseen && <span className="shrink-0 text-sm font-semibold text-accent-ink">New</span>}
                    </span>
                    <span className={ROW_META}>{briefPreview(older.text, 140)}</span>
                  </span>
                  <ChevronRight aria-hidden size={18} className="shrink-0 text-ink-2" />
                </button>
              </section>
            )}
          </article>
        </div>
        {chat && <BriefThread key={issue.id} issue={issue} keep={keepQuestions} onState={onState} />}
      </div>
    </div>
  )
}
