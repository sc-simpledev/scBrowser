import { Headphones, Pencil, Square, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, cx, Icon, IconButton, Input, Notice, Segmented, Select, Spinner, Switch, Textarea } from '@scbrowser/ui'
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
import { EmptyState } from '../EmptyState'
import { Field } from '../Field'
import { CARD_ROW, LIST, LIST_LABEL, ON_HOVER, ROW, ROW_END, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageHeader } from '../PageHeader'
import { Row } from '../settingsParts'
import { SiteTile } from '../SiteTile'
import { useSpeak } from '../../shared/speak'
import { siteLabel } from '../../shared/urls'
import { BriefReader } from './BriefReader'
import { cleanError, clock, dayLabel, fragmentId, listedSources, readMinutes, whenLabel } from './briefParts'
import { isComposing } from '../../shared/composing'

const LENGTH_HINTS: Record<BriefLength, string> = {
  short: 'A few bullet points. About a minute to read.',
  medium: 'The main stories with a little detail. About two minutes.',
  long: 'Each story explained, with what to watch next. Five minutes or so.'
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
      className="sc-panel flex flex-col gap-5"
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
      <h2 className="text-lg leading-[1.3]">{editing ? 'Change brief' : 'New brief'}</h2>
      {/* Three long names: one over the other where they don't fit side by side. */}
      <div className="flex flex-col items-start max-[720px]:[&>.sc-seg]:flex-col max-[720px]:[&>.sc-seg]:self-stretch max-[720px]:[&>.sc-seg>button]:flex-none">
        <span className="sc-label">Brief me from</span>
        <Segmented
          fill={false}
          label="Brief me from"
          value={source}
          options={BRIEF_SOURCES.map((option) => [option, SOURCE_LABELS[option]])}
          onChange={(next) => set({ source: next, ...(next === 'focus' ? { frequency: 'weekly', weekday: 0, time: '18:00', length: 'short' } : {}) })}
        />
        {!web && (
          <p className="mt-2 max-w-[68ch] text-sm text-ink-2">
            {source === 'reading'
              ? 'scAI reads a few of the pages waiting in your reading list and tells you what they say and which to read first.'
              : "scAI looks over your focus timer's week: where the time went, your best day and ideas for next week. Only the timer's totals are sent."}
          </p>
        )}
      </div>
      {web && (
        <div className="flex flex-col gap-3">
          <Field label="What should scAI research?">
            <Textarea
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
            />
          </Field>
          {!editing && !input.topic && (
            <div className="flex flex-wrap gap-2">
              {BRIEF_IDEAS.map((idea) => (
                <Button key={idea} size="sm" onClick={() => set({ topic: idea })}>
                  {idea}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      <Field label="Name">
        <Input aria-label="Name" maxLength={MAX_BRIEF_TITLE} placeholder={!web ? SOURCE_TOPICS[source].title : input.topic.trim() ? briefTitle(input.topic) : 'Named after the topic'} value={input.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-5">
        <Field label="Repeat">
          <span className="flex flex-wrap gap-2">
            <Select aria-label="Repeat" value={input.frequency} onChange={(e) => set({ frequency: e.target.value as BriefInput['frequency'] })}>
              {BRIEF_FREQUENCIES.map((frequency) => (
                <option key={frequency} value={frequency}>
                  {FREQUENCY_LABELS[frequency]}
                </option>
              ))}
            </Select>
            {input.frequency === 'weekly' && (
              <Select aria-label="Day" value={input.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
                {WEEKDAYS.map((day, index) => (
                  <option key={day} value={index}>
                    on {day}
                  </option>
                ))}
              </Select>
            )}
          </span>
        </Field>
        <Field label="Time">
          <Input aria-label="Time" type="time" required className="w-36" value={input.time} onChange={(e) => e.target.value && set({ time: e.target.value })} />
        </Field>
        <div className="flex flex-col items-start">
          <span className="sc-label">Length</span>
          <Segmented fill={false} label="Length" value={input.length} options={BRIEF_LENGTHS.map((length) => [length, LENGTH_LABELS[length]])} onChange={(length) => set({ length })} />
          <span className="mt-1.5 text-sm text-ink-2">{LENGTH_HINTS[input.length]}</span>
        </div>
      </div>
      {web && (
        <>
          <Field label="Always include these sites (optional)">
            <Input aria-label="Always include these sites" placeholder="theverge.com, arstechnica.com" value={sites} onChange={(e) => setSites(e.target.value)} onBlur={() => setSites(briefSites(sites).join(', '))} />
          </Field>
          <label className="flex items-center justify-between gap-6">
            <span className="flex min-w-0 flex-col">
              <span>Only what's new</span>
              <span className="text-sm text-ink-2">Leaves out what the last brief already told you.</span>
            </span>
            <Switch label="Only what's new" checked={input.onlyNew ?? false} onChange={(onlyNew) => set({ onlyNew })} />
          </label>
        </>
      )}
      {problem && (
        <p role="alert" className="sc-error mt-0">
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

/** One brief that's written by itself: when, what it covers, and what can be done with it. */
function ScheduleRow({ schedule, running, onEdit, update, onStarted }: { schedule: BriefSchedule; running: boolean; onEdit: () => void; update: (call: Promise<BriefState>) => Promise<void>; onStarted: () => void }) {
  const [removing, setRemoving] = useState(false)
  useEffect(() => {
    if (!removing) return
    const timer = setTimeout(() => setRemoving(false), 4000)
    return () => clearTimeout(timer)
  }, [removing])
  const [problem, setProblem] = useState<string | null>(null)
  const source = schedule.source ?? 'web'
  const next = whenLabel(schedule.nextRunAt).replace(/^(Today|Tomorrow|Yesterday)/, (day) => day.toLowerCase())
  const detail = [scheduleLabel(schedule), LENGTH_LABELS[schedule.length], schedule.paused ? 'Paused' : `Next ${next}`, ...(source !== 'web' ? [`From ${SOURCE_LABELS[source].replace(/^My /, 'your ')}`] : []), ...(schedule.sites?.length ? [`Always ${schedule.sites.join(', ')}`] : []), ...(schedule.onlyNew ? ["Only what's new"] : [])]
  const follows = schedule.follows ?? []
  return (
    <li className="flex min-w-0 flex-col">
      <div className={cx(ROW, 'flex-wrap')}>
        <SiteTile name={schedule.title} />
        <span className={cx(ROW_TEXT, 'min-w-40')}>
          <span className={cx(ROW_TITLE, schedule.paused && 'text-ink-2')}>{schedule.title}</span>
          <span className="text-sm text-ink-2 [overflow-wrap:anywhere]">{detail.join(' · ')}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <span className={cx(ON_HOVER, removing && 'opacity-100')}>
            <IconButton size="sm" label={`Change ${schedule.title}`} onClick={onEdit}>
              <Pencil size={16} />
            </IconButton>
            {removing ? (
              <Button variant="danger" size="sm" onClick={() => void update(api().invoke('briefs:remove', schedule.id))}>
                Remove?
              </Button>
            ) : (
              <IconButton size="sm" label={`Remove ${schedule.title}`} onClick={() => setRemoving(true)}>
                <X size={16} />
              </IconButton>
            )}
          </span>
          <Button
            size="sm"
            disabled={running}
            onClick={() => {
              setProblem(null)
              void update(api().invoke('briefs:run', schedule.id)).catch((error: unknown) => setProblem(cleanError(error)))
              // The call only answers once the brief is written, so the row is told it has started.
              setTimeout(onStarted, 150)
            }}
          >
            {running && <Spinner inverse label="Writing" />}
            {running ? 'Writing…' : 'Run now'}
          </Button>
          <Switch label={schedule.paused ? `Resume ${schedule.title}` : `Pause ${schedule.title}`} checked={!schedule.paused} onChange={(on) => void update(api().invoke('briefs:pause', schedule.id, !on))} />
        </span>
      </div>
      {/* Under its name, past the tile. */}
      {follows.length > 0 && (
        <div className="flex gap-3 py-1 pr-2 pl-13 text-sm">
          <span className="shrink-0 leading-8 text-ink-2">Following</span>
          <ul aria-label="Stories followed" className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {follows.map((story) => (
              <li key={story} className="flex h-8 max-w-full items-center gap-1 rounded-sm bg-panel pr-0.5 pl-2.5">
                <span className="truncate">{story}</span>
                <IconButton size="sm" label={`Stop following ${story}`} onClick={() => void update(api().invoke('briefs:unfollow', schedule.id, story))}>
                  <X size={14} />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(problem ?? schedule.error) && (
        <p role="alert" className="pb-2 pl-13 text-sm text-danger">
          {problem ?? schedule.error}
        </p>
      )}
    </li>
  )
}

/** A brief in the list. Pressed, it opens on a screen of its own. Older ones already read fold to their name, so the unread stand out. */
function IssueRow({ issue, onOpen, inPanel }: { issue: BriefIssue; onOpen: () => void; inPanel?: boolean }) {
  const sources = listedSources(issue.sources).length
  const full = issue.unseen || inPanel
  const meta = [LENGTH_LABELS[issue.length], `${readMinutes(issue.text)} min read`, ...(sources ? [`${sources} ${sources === 1 ? 'source' : 'sources'}`] : [])]
  return (
    <li>
      <button type="button" id={issue.id} onClick={onOpen} className={cx('sc-brief-item', inPanel ? CARD_ROW : ROW, 'scroll-my-16 text-left', inPanel ? 'w-[calc(100%+--spacing(4))]' : 'w-full')}>
        <SiteTile name={issue.title} className={cx(full && 'self-start')} />
        <span className={ROW_TEXT}>
          <span className="flex min-w-0 items-baseline gap-3">
            <span className={cx('sc-brief-title', ROW_TITLE, issue.unseen ? 'font-semibold' : 'text-ink-2')}>{issue.title}</span>
            {issue.unseen && <span className="shrink-0 text-sm font-semibold text-accent-ink">New</span>}
          </span>
          {full && (
            <>
              <span className={ROW_META}>{meta.join(' · ')}</span>
              <span className="mt-1 line-clamp-2 [overflow-wrap:anywhere]">{briefPreview(issue.text)}</span>
            </>
          )}
        </span>
        <span className={cx(ROW_END, full && 'self-start leading-6')}>{clock(issue.createdAt)}</span>
      </button>
    </li>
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
      description={`${issues.length} briefs, about ${minutes} min to read`}
      flush
      actions={
        <Button size="sm" aria-pressed={speech.speaking} onClick={() => speech.toggle(queue.map((issue, index) => `${index === 0 ? '' : 'Next. '}${issue.title}. ${speechText(issue.text)}`).join(' '))}>
          {speech.speaking ? <Square aria-hidden size={14} /> : <Headphones aria-hidden size={16} />}
          {speech.speaking ? 'Stop' : unseen.length > 0 && unseen.length < issues.length ? `Listen to the ${unseen.length} new` : 'Listen to all'}
        </Button>
      }
    >
      {speech.problem && (
        <p role="alert" className="sc-error mt-0">
          {speech.problem}
        </p>
      )}
      <ol className={cx('sc-brief-list', LIST)}>
        {issues.map((issue) => (
          <IssueRow key={issue.id} issue={issue} inPanel onOpen={() => onOpen(issue.id)} />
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
 * Briefs: research the person sets up once and gets at a time of their choosing, every day,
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
    // Back where it was in the list, the keyboard too.
    if (!id) return
    requestAnimationFrame(() => {
      const row = document.getElementById(id)
      row?.scrollIntoView({ block: 'nearest' })
      row?.focus({ preventScroll: true })
    })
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
    // Someone who came to write a new one gets the form, and the unread one stays unread.
    const fresh = new URLSearchParams(location.search).has('new') ? undefined : state.issues.find((issue) => issue.unseen)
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

  const nothing = state.issues.length === 0 && state.schedules.length === 0
  const setUp = !form && (
    <Button variant="primary" onClick={() => setForm({ id: null, input: blankInput() })}>
      <Icon name="plus" size={14} />
      New brief
    </Button>
  )
  return (
    <>
      <PageHeader
        title="Briefs"
        summary={state.hosted === true && `On scTerra AI, you get ${state.hostedPerDay ?? HOSTED_BRIEFS_PER_DAY} briefs a day (${state.hostedLeft} left today). Briefs on your own API key have no limit.`}
        // With nothing here yet, the button is under the words that say so.
        actions={!nothing && setUp}
      />
      {state.hosted === null && (
        <Notice
          action={
            <a href="sc://ai/" className="sc-link">
              Choose one in AI setup
            </a>
          }
        >
          Briefs need an AI model.
        </Notice>
      )}

      {form && <BriefForm key={form.id ?? 'new'} initial={form.input} editing={form.id !== null} onSave={save} onCancel={() => setForm(null)} />}

      {/* Everything briefs have to say, or with nothing yet, what they are. */}
      <section aria-label="Your briefs" className="flex flex-col gap-4">
        {state.issues.length > 0 && (
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg leading-[1.3]">{unseen > 0 ? `Your briefs · ${unseen} new` : 'Your briefs'}</h2>
            {unseen > 0 && (
              <Button variant="ghost" size="sm" onClick={() => void api().invoke('briefs:seen', null).then(load)}>
                Mark all as read
              </Button>
            )}
          </div>
        )}
        {nothing && !form && <EmptyState action={setUp}>No briefs yet: tell scAI what to keep you up to date on and when, and at that time it searches the web and writes you a brief.</EmptyState>}
        {state.issues.length === 0 && !nothing && <EmptyState>{busy ? 'Writing your first brief: scAI is reading around, and it takes a minute or two.' : 'Your first brief appears here at its time. Press Run now to see one straight away.'}</EmptyState>}
        {todays.length >= 2 && <Edition issues={todays} onOpen={read} />}
        {byDay(todays.length >= 2 ? state.issues.filter((issue) => !todays.includes(issue)) : state.issues).map(([day, issues]) => (
          <div key={day}>
            <h3 className={cx(LIST_LABEL, 'py-1.5')}>{day}</h3>
            <ul className={cx('sc-brief-list', LIST)}>
              {issues.map((issue) => (
                <IssueRow key={issue.id} issue={issue} onOpen={() => read(issue.id)} />
              ))}
            </ul>
          </div>
        ))}
      </section>

      <div className="flex flex-col gap-10 pt-4">
        {state.schedules.length > 0 && (
          <Card plain title="Scheduled" label="Scheduled briefs" description="Each brief waits here, on the new tab page and in the toolbar. If scTerra is closed at its time, it’s written as soon as scTerra opens." flush>
            <ul className={cx(LIST, '-mx-2')}>
              {state.schedules.map((schedule) => (
                <ScheduleRow
                  key={schedule.id}
                  schedule={schedule}
                  running={state.running.includes(schedule.id)}
                  update={update}
                  onStarted={load}
                  onEdit={() => setForm({ id: schedule.id, input: { title: schedule.title, topic: schedule.topic, time: schedule.time, frequency: schedule.frequency, weekday: schedule.weekday, length: schedule.length, sites: schedule.sites ?? [], onlyNew: schedule.onlyNew ?? false, source: schedule.source ?? 'web' } })}
                />
              ))}
            </ul>
          </Card>
        )}

        <Card plain title="Options" label="Brief options" flush>
          <Row label="Open new briefs when scTerra starts" hint="The first time you open scTerra after a brief is written, it opens in a tab.">
            <Switch label="Open new briefs when scTerra starts" checked={state.prefs.openOnStart} onChange={(openOnStart) => void update(api().invoke('briefs:prefs', { openOnStart }))} />
          </Row>
          <Row label="Notify me when a brief is ready" hint="A system notification while scTerra is open.">
            <Switch label="Notify me when a brief is ready" checked={state.prefs.notify} onChange={(notify) => void update(api().invoke('briefs:prefs', { notify }))} />
          </Row>
          <Row label="Keep my questions" hint="Follow-up questions and their answers stay with each brief, on this computer. Turning this off forgets them.">
            <Switch label="Keep my questions" checked={state.prefs.keepQuestions} onChange={(keepQuestions) => void update(api().invoke('briefs:prefs', { keepQuestions }))} />
          </Row>
        </Card>
      </div>
    </>
  )
}
