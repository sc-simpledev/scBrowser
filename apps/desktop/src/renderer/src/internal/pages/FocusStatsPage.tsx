import { ShieldBan, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, cx, IconButton, Notice, Tooltip } from '@scbrowser/ui'
import { goalLabel, scheduleLabel, shortDuration, SOURCE_TOPICS, studyDayKey, studyDuration, stopwatch, type BriefSchedule, type StudyDay, type StudySession, type StudyState, type StudySubject } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { EmptyState } from '../EmptyState'
import { LIST, ON_HOVER, ROW, ROW_END, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { cleanError, clock, useStudy, type StudyUpdate } from '../useStudy'

const dayDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
const HOUR = 3_600_000
const nameOf = (subjects: StudySubject[], id: string) => subjects.find((subject) => subject.id === id)?.name ?? 'Removed activity'

/** One number and what it is. The number does the talking, so its units sit small beside it. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="text-xl leading-tight font-semibold tracking-[-0.02em] tabular-nums">
        {value.split(/(\d+)/).map((part, index) => (/^\d+$/.test(part) ? part : <span key={index} className="text-base font-regular tracking-normal text-ink-2">{part}</span>))}
      </dd>
    </div>
  )
}

/** The last seven days as bars against the goal. Only today and the longest day say their time; the rest say it when pointed at. */
function Week({ week, goalMinutes }: { week: StudyDay[]; goalMinutes: number }) {
  const goal = goalMinutes * 60_000
  const longest = Math.max(...week.map((day) => day.total))
  const top = Math.max(goal, longest, HOUR) * 1.02
  const today = studyDayKey(Date.now())
  const total = week.reduce((sum, day) => sum + day.total, 0)
  return (
    <Card title="Last 7 days" description={`${studyDuration(total)} in all.${goal > 0 ? ` The dashed line is your ${goalLabel(goalMinutes)} goal.` : ''}`}>
      <ul className="relative flex h-52 items-stretch gap-2 pt-6">
        {goal > 0 && (
          <li aria-hidden className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-outline" style={{ bottom: `calc(28px + (100% - 52px) * ${goal / top})` }} />
        )}
        {week.map((day) => {
          const name = dayDate(day.day).toLocaleDateString(undefined, { weekday: 'long' })
          return (
            <li key={day.day} className="flex min-w-0 flex-1 flex-col">
              <Tooltip side="top" label={`${name}: ${studyDuration(day.total)}`}>
                <div tabIndex={0} aria-label={`${name}: ${studyDuration(day.total)}`} role="img" className="group flex min-h-0 flex-1 flex-col items-center justify-end rounded-sm">
                  {day.total > 0 && (day.day === today || day.total === longest) && <span className="pb-1 text-sm whitespace-nowrap tabular-nums">{shortDuration(day.total)}</span>}
                  <div className={cx('w-full max-w-14 rounded-bar transition-[height,background-color] duration-300', day.total > 0 ? 'bg-accent group-hover:bg-accent-hover' : 'bg-track')} style={{ height: day.total > 0 ? `max(3px, ${(day.total / top) * 100}%)` : '3px', flexShrink: 0 }} />
                </div>
              </Tooltip>
              <span aria-hidden className={cx('min-h-7 truncate pt-1.5 text-center text-sm', day.day === today ? 'font-semibold' : 'text-ink-2')}>
                {dayDate(day.day).toLocaleDateString(undefined, { weekday: 'short' })}
              </span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** Twelve weeks of days, stronger for more focused time, like a contributions calendar. */
function Calendar({ days, goalMinutes }: { days: StudyDay[]; goalMinutes: number }) {
  const goal = Math.max(goalMinutes, 60) * 60_000
  // Columns are weeks starting on Monday, so pad the front to line the first day up.
  const lead = (dayDate(days[0]!.day).getDay() + 6) % 7
  const cells: (StudyDay | null)[] = [...Array.from({ length: lead }, () => null), ...days]
  const level = (ms: number) => (ms <= 0 ? 0 : ms < goal * 0.25 ? 1 : ms < goal * 0.6 ? 2 : ms < goal ? 3 : 4)
  const focused = days.filter((day) => day.total > 0).length
  const reached = days.filter((day) => day.total >= goalMinutes * 60_000).length
  // A month's name over the first week that starts in it.
  const months = Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) => {
    const first = cells.slice(week * 7, week * 7 + 7).find((cell) => cell !== null)
    if (!first) return ''
    const date = dayDate(first.day)
    return date.getDate() <= 7 || week === 0 ? date.toLocaleDateString(undefined, { month: 'short' }) : ''
  })
  // Two names side by side would run into each other.
  if (months[0] && months[1]) months[0] = ''
  return (
    <Card title="Last 12 weeks">
      <div className="flex flex-wrap items-start gap-x-12 gap-y-6">
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[2.25rem_auto] gap-x-2 gap-y-1 text-sm text-ink-2">
            <span />
            <div aria-hidden className="flex gap-1">
              {months.map((month, week) => (
                <span key={week} className="h-5 w-4.5 overflow-visible whitespace-nowrap">
                  {month}
                </span>
              ))}
            </div>
            <div aria-hidden className="grid grid-rows-7 gap-1 leading-4.5">
              {['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((day, row) => (
                <span key={row} className="h-4.5">
                  {day}
                </span>
              ))}
            </div>
            <div className="grid grid-flow-col grid-rows-7 gap-1">
              {cells.map((day, index) => {
                if (!day) return <span key={`pad-${index}`} className="size-4.5" />
                const text = `${dayDate(day.day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: ${studyDuration(day.total)}`
                return <span key={day.day} role="img" aria-label={text} title={text} data-level={level(day.total)} className="sc-heat size-4.5 rounded-xs" />
              })}
            </div>
          </div>
          <div aria-hidden className="flex items-center gap-1 self-end text-sm text-ink-2">
            <span className="pr-1">Less</span>
            {[0, 1, 2, 3, 4].map((step) => (
              <span key={step} data-level={step} className="sc-heat size-3.5 rounded-xs" />
            ))}
            <span className="pl-1">{goalMinutes > 0 ? 'Goal' : 'More'}</span>
          </div>
        </div>
        <dl className="flex min-w-0 flex-1 flex-wrap gap-x-10 gap-y-5">
          <Stat label="Days focused" value={`${focused} of ${days.length}`} />
          <Stat label="In all" value={studyDuration(days.reduce((sum, day) => sum + day.total, 0))} />
          {goalMinutes > 0 && <Stat label="Goal reached" value={`${reached} ${reached === 1 ? 'day' : 'days'}`} />}
        </dl>
      </div>
    </Card>
  )
}

/** A name, a bar as long as its share of the longest one, and its amount. */
function Bars({ label, items }: { label: string; items: { id: string; name: string; amount: number; text: string }[] }) {
  const most = Math.max(1, ...items.map((item) => item.amount))
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-4">
          <span className="w-40 shrink-0 truncate max-[720px]:w-28">{item.name}</span>
          <span aria-hidden className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-xs bg-track">
            <span className="block h-full rounded-xs bg-accent" style={{ width: `${(item.amount / most) * 100}%` }} />
          </span>
          <span className="w-24 shrink-0 text-right tabular-nums">{item.text}</span>
        </li>
      ))}
    </ul>
  )
}

/** Today on a line from the first session to now, then each session under it. */
function Today({ state, now, update }: { state: StudyState; now: number; update: StudyUpdate }) {
  const { today: sessions, subjects, running } = state
  const all: Pick<StudySession, 'id' | 'subjectId' | 'start' | 'end' | 'distractionTimes'>[] = [...(running ? [{ id: 'live', subjectId: running.subjectId, start: running.startedAt, end: now, distractionTimes: running.distractionTimes }] : []), ...sessions]
  if (all.length === 0) return null
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  const from = Math.min(midnight + 6 * HOUR, ...all.map((session) => Math.max(session.start, midnight)))
  const to = Math.max(from + HOUR, now)
  const at = (time: number) => `${((Math.max(time, from) - from) / (to - from)) * 100}%`
  // Each try at a blocked site, as a tick under the line, so the times that pull hardest show.
  const tries = all.flatMap((session) => session.distractionTimes ?? []).filter((time) => time >= from)
  return (
    <Card plain title="Today" label="Today’s sessions">
      <div className="flex flex-col gap-1.5">
        <div aria-hidden className="relative h-4 overflow-hidden rounded-xs bg-track">
          {all.map((session) => (
            <span key={session.id} className="absolute inset-y-0 bg-accent" style={{ left: at(session.start), width: `max(3px, calc(${at(session.end)} - ${at(session.start)}))` }} />
          ))}
        </div>
        {tries.length > 0 && (
          <div role="img" aria-label={`${tries.length} blocked ${tries.length === 1 ? 'site' : 'sites'} tried, marked by time`} className="relative h-2">
            {tries.map((time, index) => (
              <span key={index} title={`Tried a blocked site at ${clock(time)}`} style={{ left: at(time) }} className="absolute top-0 h-2 w-0.5 -translate-x-1/2 bg-danger" />
            ))}
          </div>
        )}
        <div aria-hidden className="flex justify-between text-sm text-ink-2 tabular-nums">
          <span>{clock(from)}</span>
          <span>Now</span>
        </div>
      </div>
      {sessions.length > 0 && (
        <ul className={cx(LIST, 'mt-3')}>
          {sessions.map((session) => {
            const tried = Object.values(session.distractions ?? {}).reduce((sum, count) => sum + count, 0)
            return (
              <li key={session.id} className={ROW}>
                <span className={ROW_TEXT}>
                  <span className={ROW_TITLE}>{nameOf(subjects, session.subjectId)}</span>
                  <span className={ROW_META}>
                    {clock(session.start)} to {clock(session.end)}
                  </span>
                </span>
                {tried > 0 && (
                  <span title={`${tried} blocked ${tried === 1 ? 'site' : 'sites'} tried`} className="flex items-center gap-1 text-sm text-ink-2 tabular-nums">
                    <ShieldBan aria-hidden size={16} />
                    {tried}
                  </span>
                )}
                <span className={ON_HOVER}>
                  <IconButton size="sm" label="Delete this session" onClick={() => void update(api().invoke('study:session-remove', session.id))}>
                    <Trash2 size={14} />
                  </IconButton>
                </span>
                <span className={ROW_END}>{stopwatch(session.end - session.start)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/** Blocked sites tried while the timer ran today: the pull to look away, counted. Nothing at all on a day with none. */
function Distractions({ list, gaveIn }: { list: { host: string; count: number }[]; gaveIn: number }) {
  if (list.length === 0) return null
  const total = list.reduce((sum, item) => sum + item.count, 0)
  return (
    <Card plain title="Distractions today" description={`You reached for a blocked site ${total} ${total === 1 ? 'time' : 'times'}${gaveIn > 0 ? `, and took one more minute ${gaveIn === 1 ? 'once' : `${gaveIn} times`}` : ''}.`}>
      <Bars label="Blocked sites tried" items={list.slice(0, 5).map(({ host, count }) => ({ id: host, name: host, amount: count, text: String(count) }))} />
    </Card>
  )
}

/** Sets up the weekly recap as a brief, or says when it comes. */
function Recap() {
  const [schedule, setSchedule] = useState<BriefSchedule | null | undefined>(undefined)
  const [problem, setProblem] = useState<string | null>(null)
  const find = (schedules: BriefSchedule[]) => setSchedule(schedules.find((other) => other.source === 'focus') ?? null)
  useEffect(() => {
    void api()
      .invoke('briefs:state')
      .then((briefs) => find(briefs.schedules))
      .catch(() => setSchedule(null))
  }, [])
  if (schedule === undefined) return null
  const words: ReactNode = schedule ? (
    <>
      {scheduleLabel(schedule)}, in{' '}
      <a href="sc://briefs/" className="sc-link">
        Briefs
      </a>
      . Only your timer’s totals are sent to your AI model.
    </>
  ) : (
    'Where your week went, your best day, and a few ideas for the next one, written by AI. Only your timer’s totals are sent.'
  )
  return (
    <Card plain title="Weekly recap" description={words}>
      {!schedule && (
        <Button
          size="sm"
          onClick={() =>
            void api()
              .invoke('briefs:save', null, { title: '', topic: SOURCE_TOPICS.focus.topic, time: '18:00', frequency: 'weekly', weekday: 0, length: 'short', source: 'focus' })
              .then((briefs) => find(briefs.schedules))
              .catch((error: unknown) => setProblem(cleanError(error)))
          }
        >
          Get it every Sunday
        </Button>
      )}
      {problem && (
        <p role="alert" className="sc-error">
          {problem}
        </p>
      )}
    </Card>
  )
}

/** What the focus timer has added up to: the week, the last twelve, and today. */
export function FocusStatsPage() {
  const { state, now, live, problem, update } = useStudy()
  if (!state) return null
  // The running session counts as it goes, like it does on the timer.
  const today = state.days.at(-1)!
  const runningId = state.running?.subjectId
  const days = live > 0 && runningId ? [...state.days.slice(0, -1), { ...today, total: today.total + live, bySubject: { ...today.bySubject, [runningId]: (today.bySubject[runningId] ?? 0) + live } }] : state.days
  if (!days.some((day) => day.total > 0))
    return (
      <EmptyState
        action={
          <Button variant="primary" onClick={() => location.assign('sc://focus/')}>
            Open the timer
          </Button>
        }
      >
        Your days, streaks and activities add up here once you’ve timed something.
      </EmptyState>
    )
  const week = days.slice(-7)
  const total = week.reduce((sum, day) => sum + day.total, 0)
  const byActivity = Map.groupBy(week.flatMap((day) => Object.entries(day.bySubject)), ([id]) => id)
  const activities = [...byActivity]
    .map(([id, parts]) => ({ id, name: nameOf(state.subjects, id), amount: parts.reduce((sum, [, ms]) => sum + ms, 0) }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((item) => ({ ...item, text: studyDuration(item.amount) }))
  return (
    <>
      {problem && <Notice tone="problem">{problem}</Notice>}
      <dl aria-label="At a glance" className="flex flex-wrap gap-x-14 gap-y-5">
        <Stat label="Streak" value={`${state.streak} ${state.streak === 1 ? 'day' : 'days'}`} />
        <Stat label="Daily average this week" value={studyDuration(total / 7)} />
        <Stat label="Best day" value={studyDuration(Math.max(...days.map((day) => day.total)))} />
      </dl>
      <Week week={week} goalMinutes={state.prefs.goalMinutes} />
      {activities.length > 1 && (
        <Card plain title="By activity" className="py-2">
          <Bars label="Time on each activity this week" items={activities} />
        </Card>
      )}
      <Calendar days={days} goalMinutes={state.prefs.goalMinutes} />
      <div className="flex flex-col gap-10 pt-4">
        <Today state={state} now={now} update={update} />
        <Distractions list={state.distractions} gaveIn={state.gaveIn} />
        <Recap />
      </div>
    </>
  )
}
