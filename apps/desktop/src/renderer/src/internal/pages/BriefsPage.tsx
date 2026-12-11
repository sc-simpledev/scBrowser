import { BellPlus, Bot, CalendarClock, ChevronRight, Clock, Headphones, Newspaper, Pencil, Play, Plus, Square, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, cx, IconButton, Input, Notice, Segmented, Select, Spinner, Switch } from '@scbrowser/ui'
import {
  BRIEF_FREQUENCIES,
  BRIEF_SOURCES,
  SOURCE_LABELS,
  SOURCE_TOPICS,
  BRIEF_IDEAS,
  BRIEF_LENGTHS,
  briefPreview,
  briefSites,
  briefTitle,
  speechText,
  FREQUENCY_LABELS,
  HOSTED_BRIEFS_PER_DAY,
  LENGTH_LABELS,
  MAX_BRIEF_TITLE,
  MAX_BRIEF_TOPIC,
  scheduleLabel,
  WEEKDAYS,
  type BriefInput,
  type BriefIssue,
  type BriefLength,
  type BriefSchedule,
  type BriefState
} from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { PageHeader } from '../PageHeader'
import { EmptyState } from '../EmptyState'
import { useSpeak } from '../../shared/speak'
import { siteLabel } from '../../shared/urls'
import { BriefReader } from './BriefReader'
import { cleanError, clock, dayLabel, fragmentId, listedSources, Monogram, readMinutes, whenLabel } from './briefParts'
import { isComposing } from '../../shared/composing'

const LENGTH_HINTS: Record<BriefLength, string> = {
  short: 'A few bullet points. About a minute to read.',
  medium: 'The main stories with a little detail. About two minutes.',
  long: 'Each story explained, with what to watch next. Five minutes or so.'
}

function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-medium text-text-muted">{text}</span>
      {children}
    </label>
  )
}

const blankInput = (topic = ''): BriefInput => ({ title: '', topic, time: '08:00', frequency: 'daily', weekday: new Date().getDay(), length: 'medium', sites: [], onlyNew: false })

/** Setting up a brief, or changing one. */
function BriefForm({ initial, editing, onSave, onCancel }: { initial: BriefInput; editing: boolean; onSave: (input: BriefInput) => Promise<void>; onCancel: () => void }) {
  const [input, setInput] = useState(initial)
  const [sites, setSites] = useState((initial.sites ?? []).join(', '))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const topicRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => topicRef.current?.focus(), [])
  const set = (patch: Partial<BriefInput>) => setInput((current) => ({ ...current, ...patch }))
  const source = input.source ?? 'web'
  const web = source === 'web'
  const ready = !web || input.topic.trim().length > 0
  return (
    <form
      aria-label={editing ? 'Change brief' : 'New brief'}
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready || busy) return
        setBusy(true)
        setProblem(null)
        onSave({ ...input, topic: web ? input.topic : SOURCE_TOPICS[source].topic, sites: web ? briefSites(sites) : [] })
          .catch((error: unknown) => setProblem(cleanError(error)))
          .finally(() => setBusy(false))
      }}
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-text-muted">Brief me from</span>
        <div className="max-w-112">
          <Segmented
            label="Brief me from"
            value={source}
            options={BRIEF_SOURCES.map((option) => [option, SOURCE_LABELS[option]])}
            onChange={(next) => set({ source: next, ...(next === 'focus' ? { frequency: 'weekly', weekday: 0, time: '18:00', length: 'short' } : {}) })}
          />
        </div>
        {!web && (
          <span className="text-xs text-text-faint">
            {source === 'reading'
              ? 'scAI reads a few of the pages waiting in your reading list and tells you what they say and which to read first.'
              : "scAI looks over your focus timer's week: where the time went, your best day and ideas for next week. Only the timer's totals are sent."}
          </span>
        )}
      </div>
      {web && <Label text="What should scAI research?">
        <textarea
          ref={topicRef}
          aria-label="What should scAI research?"
          rows={2}
          maxLength={MAX_BRIEF_TOPIC}
          placeholder="For example: the latest AI news, with anything about open models"
          value={input.topic}
          onChange={(e) => set({ topic: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !isComposing(e)) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          className="resize-none rounded-md border border-border bg-field px-2.5 py-1.5 text-sm text-text outline-none placeholder:text-text-faint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
        />
      </Label>}
      {web && !editing && !input.topic && (
        <div className="-mt-2 flex flex-wrap gap-1.5">
          {BRIEF_IDEAS.map((idea) => (
            <button key={idea} type="button" className="h-6 rounded-md border border-border px-2 text-xs text-text-muted transition-colors hover:bg-surface-hover hover:text-text" onClick={() => set({ topic: idea })}>
              {idea}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 max-[560px]:grid-cols-2">
        <Label text="Name">
          <Input aria-label="Name" maxLength={MAX_BRIEF_TITLE} placeholder={!web ? SOURCE_TOPICS[source].title : input.topic.trim() ? briefTitle(input.topic) : 'Named after the topic'} value={input.title} onChange={(e) => set({ title: e.target.value })} />
        </Label>
        <Label text="Time">
          <Input aria-label="Time" type="time" required className="w-28" value={input.time} onChange={(e) => e.target.value && set({ time: e.target.value })} />
        </Label>
        <Label text="Repeat">
          <div className="flex gap-2">
            <Select aria-label="Repeat" className="w-36" value={input.frequency} onChange={(e) => set({ frequency: e.target.value as BriefInput['frequency'] })}>
              {BRIEF_FREQUENCIES.map((frequency) => (
                <option key={frequency} value={frequency}>
                  {FREQUENCY_LABELS[frequency]}
                </option>
              ))}
            </Select>
            {input.frequency === 'weekly' && (
              <Select aria-label="Day" className="w-32" value={input.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
                {WEEKDAYS.map((day, index) => (
                  <option key={day} value={index}>
                    on {day}
                  </option>
                ))}
              </Select>
            )}
          </div>
        </Label>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-text-muted">Length</span>
        <div className="max-w-80">
          <Segmented label="Length" value={input.length} options={BRIEF_LENGTHS.map((length) => [length, LENGTH_LABELS[length]])} onChange={(length) => set({ length })} />
        </div>
        <span className="text-xs text-text-faint">{LENGTH_HINTS[input.length]}</span>
      </div>
      {web && <>
      <Label text="Always include these sites (optional)">
        <Input aria-label="Always include these sites" placeholder="theverge.com, arstechnica.com" value={sites} onChange={(e) => setSites(e.target.value)} onBlur={() => setSites(briefSites(sites).join(', '))} />
      </Label>
      <label className="flex items-center justify-between gap-4">
        <span className="flex flex-col">
          <span>Only what's new</span>
          <span className="text-xs text-text-faint">Leaves out what the last brief already told you.</span>
        </span>
        <Switch label="Only what's new" checked={input.onlyNew ?? false} onChange={(onlyNew) => set({ onlyNew })} />
      </label>
      </>}
      {problem && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!ready || busy}>
          {editing ? 'Save changes' : 'Add brief'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function ScheduleCard({ schedule, running, onEdit, update, onStarted }: { schedule: BriefSchedule; running: boolean; onEdit: () => void; update: (call: Promise<BriefState>) => Promise<void>; onStarted: () => void }) {
  const [removing, setRemoving] = useState(false)
  useEffect(() => {
    if (!removing) return
    const timer = setTimeout(() => setRemoving(false), 4000)
    return () => clearTimeout(timer)
  }, [removing])
  const [problem, setProblem] = useState<string | null>(null)
  const source = schedule.source ?? 'web'
  const detail = [scheduleLabel(schedule), LENGTH_LABELS[schedule.length], ...(source !== 'web' ? [`From ${SOURCE_LABELS[source].replace(/^My /, 'your ')}`] : []), ...(schedule.sites?.length ? [`Always ${schedule.sites.join(', ')}`] : []), ...(schedule.onlyNew ? ["Only what's new"] : [])]
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface px-4 py-3.5">
      <div className={cx('flex items-start gap-3', schedule.paused && 'opacity-60')}>
        <Monogram name={schedule.title} size="sm" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="truncate font-medium">{schedule.title}</div>
          <div className="truncate text-xs text-text-faint" title={detail.join(' · ')}>
            {detail.join(' · ')}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-text-muted">
            <CalendarClock aria-hidden size={12} strokeWidth={1.75} className="shrink-0 text-text-faint" />
            <span className="truncate">{schedule.paused ? 'Paused' : `Next ${whenLabel(schedule.nextRunAt).replace(/^(Today|Tomorrow|Yesterday)/, (c) => c.toLowerCase())}`}</span>
          </div>
        </div>
        <Switch label={schedule.paused ? `Resume ${schedule.title}` : `Pause ${schedule.title}`} checked={!schedule.paused} onChange={(on) => void update(api().invoke('briefs:pause', schedule.id, !on))} />
      </div>
      {(schedule.follows?.length ?? 0) > 0 && (
        <ul aria-label="Stories followed" className="flex flex-wrap gap-1.5">
          {schedule.follows!.map((story) => (
            <li key={story} className="flex h-6 max-w-full items-center gap-1 rounded-md bg-surface-hover pr-0.5 pl-2 text-xs">
              <BellPlus aria-hidden size={11} strokeWidth={1.75} className="shrink-0 text-text-faint" />
              <span className="truncate">{story}</span>
              <button type="button" aria-label={`Stop following ${story}`} className="grid size-5 shrink-0 place-items-center rounded-sm text-text-faint hover:bg-surface-active hover:text-text" onClick={() => void update(api().invoke('briefs:unfollow', schedule.id, story))}>
                <X aria-hidden size={10} strokeWidth={2} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-1 border-t border-border pt-2.5">
        <Button
          variant="ghost" size="sm" className="shrink-0"
          disabled={running}
          onClick={() => {
            setProblem(null)
            void update(api().invoke('briefs:run', schedule.id)).catch((error: unknown) => setProblem(cleanError(error)))
            // The call only answers once the brief is written, so the card is told it has started.
            setTimeout(onStarted, 150)
          }}
        >
          {running ? <Spinner inverse label="Writing" /> : <Play aria-hidden size={12} strokeWidth={2} />}
          {running ? 'Writing…' : 'Run now'}
        </Button>
        <span className="flex-1" />
        <IconButton size="sm" label={`Change ${schedule.title}`} onClick={onEdit}>
          <Pencil size={12} strokeWidth={1.75} />
        </IconButton>
        {removing ? (
          <Button variant="ghost" size="sm" className="shrink-0 text-danger" onClick={() => void update(api().invoke('briefs:remove', schedule.id))}>
            Remove?
          </Button>
        ) : (
          <IconButton size="sm" label={`Remove ${schedule.title}`} onClick={() => setRemoving(true)}>
            <X size={12} strokeWidth={2} />
          </IconButton>
        )}
      </div>
      {(problem ?? schedule.error) && (
        <p role="alert" className="text-xs text-danger">
          {problem ?? schedule.error}
        </p>
      )}
    </li>
  )
}

/** A brief in the list: its name, when, and the start of it. Pressed, it opens on a screen of its own. */
function IssueCard({ issue, onOpen }: { issue: BriefIssue; onOpen: () => void }) {
  const sources = listedSources(issue.sources)
  const meta = [clock(issue.createdAt), LENGTH_LABELS[issue.length], `${readMinutes(issue.text)} min read`, ...(sources.length ? [`${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`] : [])]
  // Briefs already read fold to their title line, so today's unread ones stand out.
  const folded = !issue.unseen
  return (
    <button
      type="button"
      id={issue.id}
      onClick={onOpen}
      className={cx('group flex w-full scroll-mt-6 gap-3.5 rounded-lg border border-border bg-surface text-left transition-colors hover:border-border-strong hover:bg-surface-hover', folded ? 'items-center px-5 py-2.5' : 'items-start px-5 py-4')}
    >
      <Monogram name={issue.title} size={folded ? 'sm' : 'md'} />
      <span className={cx('flex min-w-0 flex-1', folded ? 'items-baseline gap-2.5' : 'flex-col gap-0.5')}>
        <span className="flex min-w-0 items-center gap-2">
          <span className={cx('truncate tracking-[-0.01em]', folded ? 'text-sm font-medium text-text-muted group-hover:text-text' : 'text-md font-semibold')}>{issue.title}</span>
          {issue.unseen && (
            <span aria-label="New" className="shrink-0 rounded-sm bg-accent-soft px-1.5 py-px text-2xs font-medium text-link">
              New
            </span>
          )}
        </span>
        <span className={cx('text-xs text-text-faint', folded && 'shrink-0')}>{folded ? clock(issue.createdAt) : meta.join(' · ')}</span>
        {!folded && <span className="mt-1.5 line-clamp-2 text-text-muted">{briefPreview(issue.text)}</span>}
      </span>
      <ChevronRight aria-hidden size={15} strokeWidth={2} className={cx('shrink-0 text-text-faint transition-transform group-hover:translate-x-0.5', !folded && 'mt-1')} />
    </button>
  )
}

/** Today's briefs as one front page, to skim or hear one after another. */
function Edition({ issues, onOpen }: { issues: BriefIssue[]; onOpen: (id: string) => void }) {
  const speech = useSpeak('edition')
  const minutes = issues.reduce((sum, issue) => sum + readMinutes(issue.text), 0)
  const unseen = issues.filter((issue) => issue.unseen)
  const queue = unseen.length > 0 ? unseen : issues
  return (
    <Card
      title="Today's edition"
      description={`${issues.length} briefs · about ${minutes} min to read`}
      bodyClassName="flex flex-col gap-3"
      actions={
        <Button size="sm" aria-pressed={speech.speaking} onClick={() => speech.toggle(queue.map((issue, index) => `${index === 0 ? '' : 'Next. '}${issue.title}. ${speechText(issue.text)}`).join(' '))}>
          {speech.speaking ? <Square aria-hidden size={11} strokeWidth={2} /> : <Headphones aria-hidden size={13} strokeWidth={1.75} />}
          {speech.speaking ? 'Stop' : unseen.length > 0 && unseen.length < issues.length ? `Listen to the ${unseen.length} new` : 'Listen to all'}
        </Button>
      }
    >
      {speech.problem && (
        <p role="alert" className="text-xs text-danger">
          {speech.problem}
        </p>
      )}
      <ol className="grid grid-cols-2 gap-x-6 gap-y-4 max-[640px]:grid-cols-1">
        {issues.map((issue) => (
          <li key={issue.id} className="min-w-0">
            <button type="button" className="group flex w-full min-w-0 flex-col gap-0.5 text-left" onClick={() => onOpen(issue.id)}>
              <span className="flex items-center gap-1.5 text-2xs font-medium text-text-faint">
                {issue.unseen && <span aria-label="New" className="size-1.5 rounded-full bg-accent" />}
                {clock(issue.createdAt)}
              </span>
              <span className="truncate font-semibold group-hover:text-link">{issue.title}</span>
              <span className="line-clamp-2 text-xs text-text-muted">{briefPreview(issue.text, 160)}</span>
            </button>
          </li>
        ))}
      </ol>
    </Card>
  )
}

/** Briefs under a heading for each day. */
function byDay(issues: BriefIssue[]): [string, BriefIssue[]][] {
  const groups = new Map<string, BriefIssue[]>()
  for (const issue of issues) {
    const label = dayLabel(issue.createdAt)
    groups.set(label, [...(groups.get(label) ?? []), issue])
  }
  return [...groups]
}

/**
 * AI Briefs: research the person sets up once and gets at a time of their choosing, every day,
 * every other day or every week, from a web search and their chat model.
 */
export function BriefsPage() {
  const [state, setState] = useState<BriefState | null>(null)
  const [form, setForm] = useState<{ id: string | null; input: BriefInput } | null>(() => {
    const wanted = new URLSearchParams(location.search).get('new')
    return wanted === null ? null : { id: null, input: blankInput(wanted.slice(0, MAX_BRIEF_TOPIC)) }
  })
  // The brief open on its own screen, named in the address's fragment so Back closes it.
  const [reading, setReading] = useState<string | null>(null)
  const pushed = useRef(false)
  const [icons, setIcons] = useState<Record<string, string>>({})
  const picked = useRef(false)

  const load = useCallback(() => void api().invoke('briefs:state').then(setState), [])
  const update = useCallback(async (call: Promise<BriefState>) => {
    try {
      setState(await call)
    } finally {
      load()
    }
  }, [load])

  useEffect(() => {
    load()
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [load])

  // Quicker while one is being written, so it shows as soon as it's done.
  const busy = (state?.running.length ?? 0) > 0
  useEffect(() => {
    const timer = setInterval(load, busy ? 3_000 : 30_000)
    return () => clearInterval(timer)
  }, [busy, load])

  /** Opens a brief on its screen. Stepping from one to the next doesn't pile up Back steps. */
  const read = useCallback((id: string) => {
    setReading(id)
    void api().invoke('briefs:seen', id)
    history[pushed.current ? 'replaceState' : 'pushState'](null, '', `${location.pathname}${location.search}#${encodeURIComponent(id)}`)
    pushed.current = true
  }, [])
  const closeReader = useCallback(() => {
    const id = reading
    if (pushed.current) history.back()
    else history.replaceState(null, '', location.pathname + location.search)
    pushed.current = false
    setReading(null)
    // Back where it was in the list.
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'center' }))
  }, [reading])

  // Opens the brief named in the address, or else the newest unread one, as a morning paper does.
  useEffect(() => {
    if (!state || picked.current) return
    picked.current = true
    const wanted = fragmentId()
    if (wanted && state.issues.some((issue) => issue.id === wanted)) {
      setReading(wanted)
      void api().invoke('briefs:seen', wanted)
      return
    }
    if (wanted) history.replaceState(null, '', location.pathname + location.search)
    const fresh = state.issues.find((issue) => issue.unseen)
    if (fresh) read(fresh.id)
  }, [state, read])

  // Back and Forward, and a brief named by a notification while the page is open.
  useEffect(() => {
    const follow = () => {
      pushed.current = false
      const wanted = fragmentId()
      setReading(wanted)
      if (wanted) void api().invoke('briefs:seen', wanted)
      load()
    }
    window.addEventListener('popstate', follow)
    window.addEventListener('hashchange', follow)
    return () => {
      window.removeEventListener('popstate', follow)
      window.removeEventListener('hashchange', follow)
    }
  }, [load])

  // Icons saved for bookmarked sites, so sources show them without contacting anyone.
  const hostList = [...new Set((state?.issues ?? []).flatMap((issue) => issue.sources.map((source) => siteLabel(source.url))))].slice(0, 50).join(' ')
  useEffect(() => {
    if (!hostList) return
    void api().invoke('site-icons:for', hostList.split(' ')).then(setIcons).catch(() => undefined)
  }, [hostList])

  if (!state) return null
  const unseen = state.issues.filter((issue) => issue.unseen).length
  const todays = state.issues.filter((issue) => dayLabel(issue.createdAt) === 'Today')
  const save = async (input: BriefInput) => {
    setState(await api().invoke('briefs:save', form?.id ?? null, input))
    setForm(null)
  }

  const nextUp = state.schedules.filter((schedule) => !schedule.paused).toSorted((a, b) => a.nextRunAt - b.nextRunAt)[0]
  const line = [
    new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
    unseen > 0 ? `${unseen} new ${unseen === 1 ? 'brief' : 'briefs'}` : state.issues.length > 0 ? "You're all caught up" : null,
    nextUp ? `Next: ${nextUp.title}, ${whenLabel(nextUp.nextRunAt).replace(/^(Today|Tomorrow|Yesterday)/, (c) => c.toLowerCase())}` : null
  ].filter(Boolean)

  const open = reading ? state.issues.find((issue) => issue.id === reading) : undefined
  if (open) {
    const schedule = state.schedules.find((candidate) => candidate.id === open.scheduleId)
    return (
      <BriefReader
        issue={open}
        list={state.issues}
        canFollow={schedule !== undefined && (schedule.source ?? 'web') === 'web'}
        icons={icons}
        keepQuestions={state.prefs.keepQuestions}
        onState={setState}
        onOpen={read}
        onClose={closeReader}
        onDelete={() => {
          closeReader()
          void update(api().invoke('briefs:delete-issue', open.id))
        }}
        onFollow={async (story) => setState(await api().invoke('briefs:follow', open.scheduleId, story))}
      />
    )
  }

  return (
    <>
      <header className="flex flex-col gap-3">
        <PageHeader
          section="AI"
          title="AI Briefs"
          summary={line.join(' · ')}
          actions={
            !form && (
              <Button variant="primary" className="h-9 shrink-0" onClick={() => setForm({ id: null, input: blankInput() })}>
                <Plus aria-hidden size={14} strokeWidth={2} />
                New brief
              </Button>
            )
          }
        />
        <p className="max-w-[60ch] text-sm text-text-muted">
          Tell scAI what to keep you up to date on, and when. At that time it searches the web and writes you a brief, which waits here, on the new tab page and in the toolbar. If scTerra is closed then, it writes it as soon as scTerra opens.
        </p>
        {state.hosted === null && (
          <Notice
            icon={<Bot size={13} strokeWidth={1.75} />}
            action={
              <a href="sc://ai/" className="text-link hover:text-link-hover">
                Choose one in AI settings
              </a>
            }
          >
            Briefs need an AI model.
          </Notice>
        )}
        {state.hosted === true && (
          <p className="text-xs text-text-faint">
            On scTerra AI, you get {state.hostedPerDay ?? HOSTED_BRIEFS_PER_DAY} briefs a day ({state.hostedLeft} left today). Briefs on your own API key have no limit.
          </p>
        )}
      </header>

      {form && <BriefForm key={form.id ?? 'new'} initial={form.input} editing={form.id !== null} onSave={save} onCancel={() => setForm(null)} />}

      {todays.length >= 2 && <Edition issues={todays} onOpen={read} />}

      <section aria-label="Your briefs" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">{unseen > 0 ? `Your briefs · ${unseen} new` : 'Your briefs'}</h2>
          {unseen > 0 && (
            <Button variant="ghost" onClick={() => void api().invoke('briefs:seen', null).then(load)}>
              Mark all as read
            </Button>
          )}
        </div>
        {state.issues.length === 0 ? (
          state.schedules.length === 0 ? (
            <EmptyState icon={Newspaper} title="No briefs yet">
              Set one up, like “Latest AI news” every day at 8:00, and it will appear here.
            </EmptyState>
          ) : (
            <EmptyState icon={Clock} title={busy ? 'Writing your first brief…' : 'Your first brief is on its way'}>
              {busy ? 'scAI is reading around. It takes a minute or two.' : 'It appears here at its time. Press Run now to see one straight away.'}
            </EmptyState>
          )
        ) : (
          byDay(state.issues).map(([day, issues]) => (
            <div key={day} className="flex flex-col gap-2.5">
              <h3 className="pt-1 text-xs font-medium text-text-faint">{day}</h3>
              {issues.map((issue) => (
                <IssueCard key={issue.id} issue={issue} onOpen={() => read(issue.id)} />
              ))}
            </div>
          ))
        )}
      </section>

      {state.schedules.length > 0 && (
        <section aria-label="Scheduled briefs" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Scheduled</h2>
          <ul className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
            {state.schedules.map((schedule) => (
              <ScheduleCard
                key={schedule.id}
                schedule={schedule}
                running={state.running.includes(schedule.id)}
                update={update}
                onStarted={load}
                onEdit={() => setForm({ id: schedule.id, input: { title: schedule.title, topic: schedule.topic, time: schedule.time, frequency: schedule.frequency, weekday: schedule.weekday, length: schedule.length, sites: schedule.sites ?? [], onlyNew: schedule.onlyNew ?? false, source: schedule.source ?? 'web' } })}
              />
            ))}
          </ul>
        </section>
      )}

      {/* As Settings' rows are: one card, a hairline between each. */}
      <Card title="Options" label="Brief options" flush>
        <label className="flex min-h-13 items-center justify-between gap-6 px-5 py-2.5">
          <span className="flex flex-col">
            <span>Open new briefs when scTerra starts</span>
            <span className="text-xs text-text-muted">The first time you open scTerra after a brief is written, it opens in a tab.</span>
          </span>
          <Switch label="Open new briefs when scTerra starts" checked={state.prefs.openOnStart} onChange={(openOnStart) => void update(api().invoke('briefs:prefs', { openOnStart }))} />
        </label>
        <label className="flex min-h-13 items-center justify-between gap-6 px-5 py-2.5">
          <span className="flex flex-col">
            <span>Notify me when a brief is ready</span>
            <span className="text-xs text-text-muted">A system notification while scTerra is open.</span>
          </span>
          <Switch label="Notify me when a brief is ready" checked={state.prefs.notify} onChange={(notify) => void update(api().invoke('briefs:prefs', { notify }))} />
        </label>
        <label className="flex min-h-13 items-center justify-between gap-6 px-5 py-2.5">
          <span className="flex flex-col">
            <span>Keep my questions</span>
            <span className="text-xs text-text-muted">Follow-up questions and their answers stay with each brief, on this computer. Turning this off forgets them.</span>
          </span>
          <Switch label="Keep my questions" checked={state.prefs.keepQuestions} onChange={(keepQuestions) => void update(api().invoke('briefs:prefs', { keepQuestions }))} />
        </label>
      </Card>
    </>
  )
}
