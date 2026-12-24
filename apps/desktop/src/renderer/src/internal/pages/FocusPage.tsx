import { ChevronDown, Pencil, Square, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, cx, Icon, IconButton, Input, Notice, Segmented, Select, Switch } from '@scbrowser/ui'
import {
  DEFAULT_STUDY_PREFS,
  goalLabel,
  MAX_STUDY_SUBJECT_NAME,
  STUDY_BREAK_CHOICES,
  STUDY_FOCUS_CHOICES,
  STUDY_GOALS,
  STUDY_HUES,
  STUDY_IDLE_CHOICES,
  STUDY_ROUND_CHOICES,
  STUDY_SOUNDS,
  stopwatch,
  type StudyPrefs,
  type StudySound,
  type StudyState,
  type StudySubject
} from '@scbrowser/shared'
import { api } from '../api'
import { PageHeader } from '../PageHeader'
import { cleanError, clock, useStudy, type StudyUpdate } from '../useStudy'
import { playChime } from '../../shared/chime'

const setPrefs = (patch: Partial<StudyPrefs>) => api().invoke('study:prefs', patch)

/** The ring that fills as the goal, round or break gets closer, with the time in it. */
function Ring({ progress, time, name, below }: { progress: number; time: string; name: string; below: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, progress)) * 1000) / 10
  return (
    <div className="sc-ring">
      <svg aria-hidden viewBox="0 0 360 360">
        <circle className="sc-ring__track" cx="180" cy="180" r="150" />
        {/* A round end shows even at nothing, so nothing is drawn until there's something. */}
        {percent > 0 && <circle className="sc-ring__value transition-[stroke-dasharray] duration-700 ease-out" cx="180" cy="180" r="150" pathLength="100" strokeDasharray={`${percent} 100`} />}
      </svg>
      <div className="sc-ring__text tabular-nums">
        {/* Past an hour the seconds need the room. */}
        <b role="timer" aria-label={name} className={cx(time.length > 5 && 'text-[54px]! leading-[60px]!')}>
          {time}
        </b>
        {below}
      </div>
    </div>
  )
}

/**
 * The timer itself: a ring with the time in it, and what to press. The stopwatch shows the day's total
 * against the goal; a countdown shows the time left in the round; a break, its time left.
 */
function Timer({ state, now, todayTotal, onToggle, update }: { state: StudyState; now: number; todayTotal: number; onToggle: () => void; update: StudyUpdate }) {
  const { running, onBreak, prefs } = state
  const subject = nextSubject(state)
  const goal = prefs.goalMinutes * 60_000
  const countdown = running?.endsAt ? running.endsAt - now : null
  // In the ring as the countdown is chosen, rather than only once it runs.
  const waiting = !running && !onBreak && prefs.mode === 'countdown'
  const ring = onBreak
    ? { name: 'Break left', time: stopwatch(onBreak.until - now), below: 'of your break', progress: 1 - (onBreak.until - now) / (prefs.breakMinutes * 60_000) }
    : countdown !== null
      ? { name: 'Left in this round', time: stopwatch(countdown + 999), below: `Round ${running!.round ?? 1} of ${running!.rounds ?? 1}`, progress: 1 - countdown / (prefs.focusMinutes * 60_000) }
      : waiting
        ? { name: 'Length of a round', time: stopwatch(prefs.focusMinutes * 60_000), below: `${prefs.rounds} ${prefs.rounds === 1 ? 'round' : 'rounds'}`, progress: 0 }
        : { name: 'Focused today', time: stopwatch(todayTotal), below: goal > 0 ? `of ${goalLabel(prefs.goalMinutes)} today` : 'today', progress: goal > 0 ? todayTotal / goal : 0 }
  return (
    <section aria-label="Timer" className="sc-panel flex min-w-0 flex-[1_1_360px] flex-col items-center gap-8 px-6 py-10">
      <Ring {...ring} />
      {waiting && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Select aria-label="Countdown length" value={prefs.focusMinutes} onChange={(e) => void update(setPrefs({ focusMinutes: Number(e.target.value) }))}>
            {STUDY_FOCUS_CHOICES.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} min
              </option>
            ))}
          </Select>
          <Select aria-label="Break length" value={prefs.breakMinutes} onChange={(e) => void update(setPrefs({ breakMinutes: Number(e.target.value) }))}>
            {STUDY_BREAK_CHOICES.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} min break
              </option>
            ))}
          </Select>
          <Select aria-label="Rounds" value={prefs.rounds} onChange={(e) => void update(setPrefs({ rounds: Number(e.target.value) }))}>
            {STUDY_ROUND_CHOICES.map((rounds) => (
              <option key={rounds} value={rounds}>
                {rounds} {rounds === 1 ? 'round' : 'rounds'}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div className="flex max-w-full flex-wrap justify-center gap-3">
        <Button variant="primary" size="lg" className="max-w-full" onClick={onToggle} disabled={state.subjects.length === 0}>
          {running?.endsAt ? <StopIcon /> : <Icon name={running || onBreak ? 'pause' : 'play'} size={14} />}
          <span className="truncate">{running ? pauseWord(state) : onBreak ? 'End break' : subject ? `Start ${subject.name}` : 'Start'}</span>
        </Button>
        {running && (
          <Button size="lg" onClick={() => void update(api().invoke('study:break'))}>
            Take a break
          </Button>
        )}
      </div>
      {onBreak && <p className="-mt-4 text-sm text-ink-2">{onBreak.mode === 'stopwatch' ? 'The timer starts again by itself.' : `Round ${onBreak.round} of ${onBreak.rounds} starts by itself.`}</p>}
    </section>
  )
}

const StopIcon = () => <Square aria-hidden size={12} fill="currentColor" />

/** A stopwatch carries on from where it was; a countdown that's stopped has lost its round. */
const pauseWord = (state: StudyState) => (state.running?.endsAt ? 'Stop' : 'Pause')

/** What Start times: the running or resting activity, else the last one today, else the first. */
function nextSubject(state: StudyState): StudySubject | null {
  const id = state.running?.subjectId ?? state.onBreak?.subjectId ?? state.today[0]?.subjectId
  return state.subjects.find((subject) => subject.id === id) ?? state.subjects[0] ?? null
}

function SubjectForm({ initial, onSave, onCancel }: { initial?: StudySubject; onSave: (name: string) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <form
      aria-label={initial ? `Change ${initial.name}` : 'New activity'}
      className="flex flex-col gap-3 py-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) onSave(name.trim()).catch((error: unknown) => setProblem(cleanError(error)))
      }}
    >
      <Input ref={ref} aria-label="Activity name" aria-invalid={problem !== null} placeholder="Writing, Spanish, guitar…" maxLength={MAX_STUDY_SUBJECT_NAME} value={name} onChange={(e) => setName(e.target.value)} />
      {problem && (
        <p role="alert" className="sc-error mt-0">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!name.trim()}>
          {initial ? 'Save' : 'Add activity'}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function SubjectRow({ subject, state, today, update }: { subject: StudySubject; state: StudyState; today: number; update: StudyUpdate }) {
  const [editing, setEditing] = useState(false)
  const running = state.running?.subjectId === subject.id ? state.running : null
  if (editing)
    return (
      <li>
        <SubjectForm
          initial={subject}
          onCancel={() => setEditing(false)}
          onSave={async (name) => {
            await update(api().invoke('study:subject-save', subject.id, { name, hue: subject.hue }))
            setEditing(false)
          }}
        />
      </li>
    )
  return (
    <li className="sc-row group px-0">
      <button
        type="button"
        aria-label={`${running ? pauseWord(state) : 'Start'} ${subject.name}`}
        onClick={() => void update(running ? api().invoke('study:stop') : api().invoke('study:start', subject.id))}
        className={cx('sc-icon-btn', running && 'sc-icon-btn--primary')}
      >
        {running?.endsAt ? <StopIcon /> : <Icon name={running ? 'pause' : 'play'} size={14} />}
      </button>
      <span className="sc-row__text">
        <span className={cx('sc-row__title truncate', running && 'font-semibold')}>{subject.name}</span>
        {running && <span className="sc-row__meta">Since {clock(running.startedAt)}</span>}
      </span>
      <span className="flex items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
        <IconButton size="sm" label={`Rename ${subject.name}`} onClick={() => setEditing(true)}>
          <Pencil size={14} />
        </IconButton>
        <RemoveSubject name={subject.name} onRemove={() => void update(api().invoke('study:subject-remove', subject.id))} />
      </span>
      <span className="sc-row__time">{stopwatch(today)}</span>
    </li>
  )
}

function RemoveSubject({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [asking, setAsking] = useState(false)
  if (asking)
    return (
      <Button variant="danger" size="sm" autoFocus onBlur={() => setAsking(false)} onClick={onRemove}>
        Remove?
      </Button>
    )
  return (
    <IconButton size="sm" label={`Remove ${name}`} onClick={() => setAsking(true)}>
      <X size={14} />
    </IconButton>
  )
}

function Activities({ state, todayOn, update }: { state: StudyState; todayOn: (id: string) => number; update: StudyUpdate }) {
  const [adding, setAdding] = useState(false)
  return (
    <section aria-label="Activities">
      <h2 className="text-lg leading-[1.3]">Activities</h2>
      <ul>
        {state.subjects.map((subject) => (
          <SubjectRow key={subject.id} subject={subject} state={state} today={todayOn(subject.id)} update={update} />
        ))}
      </ul>
      {adding ? (
        <SubjectForm
          onCancel={() => setAdding(false)}
          onSave={async (name) => {
            // Each new activity still gets a colour of its own, for anything saved that reads one.
            await update(api().invoke('study:subject-save', null, { name, hue: STUDY_HUES[state.subjects.length % STUDY_HUES.length]! }))
            setAdding(false)
          }}
        />
      ) : (
        <Button variant="ghost" className="-ml-3" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} />
          Add activity
        </Button>
      )}
    </section>
  )
}

/** A setting's words and its control, on the page. */
function Line({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4">
      <span className="flex min-w-0 flex-col">
        <span>{label}</span>
        {hint && <span className="text-sm text-ink-2">{hint}</span>}
      </span>
      {children}
    </div>
  )
}

function WhileTiming({ prefs, update }: { prefs: StudyPrefs; update: StudyUpdate }) {
  return (
    <section aria-label="While timing" className="mt-8">
      <h2 className="text-lg leading-[1.3]">While timing</h2>
      <Line label="Pause when I step away">
        <Switch label="Pause when I step away" checked={prefs.idleMinutes > 0} onChange={(on) => void update(setPrefs({ idleMinutes: on ? DEFAULT_STUDY_PREFS.idleMinutes : 0 }))} />
      </Line>
      <Line
        label="Block distracting sites"
        hint={
          <a href="sc://blocker/" className="sc-link">
            Choose the sites
          </a>
        }
      >
        <Switch label="Block distracting sites" checked={prefs.focusMode} onChange={(focusMode) => void update(setPrefs({ focusMode }))} />
      </Line>
      <Settings prefs={prefs} update={update} />
    </section>
  )
}

/** The rest, folded away until wanted: the goal, how long away is away, sounds and the sidebar. */
function Settings({ prefs, update }: { prefs: StudyPrefs; update: StudyUpdate }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="ghost" className="-ml-3" aria-expanded={open} onClick={() => setOpen(!open)}>
        Timer settings
        <ChevronDown aria-hidden size={16} className={cx('transition-transform', open && 'rotate-180')} />
      </Button>
      {open && (
        <div className="flex flex-col gap-1 pt-1">
          <Line label="Daily goal">
            <Select aria-label="Daily goal" value={prefs.goalMinutes} onChange={(e) => void update(setPrefs({ goalMinutes: Number(e.target.value) }))}>
              {STUDY_GOALS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {goalLabel(minutes)}
                </option>
              ))}
            </Select>
          </Line>
          {prefs.idleMinutes > 0 && (
            <Line label="Pause after" hint="With no key press or mouse move. That time isn’t counted.">
              <Select aria-label="Pause after" value={prefs.idleMinutes} onChange={(e) => void update(setPrefs({ idleMinutes: Number(e.target.value) }))}>
                {STUDY_IDLE_CHOICES.filter((minutes) => minutes > 0).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} min
                  </option>
                ))}
              </Select>
            </Line>
          )}
          <Line label="Sound at the end of a round">
            <span className="flex shrink-0 items-center gap-1">
              <IconButton label="Play the sound" disabled={prefs.sound === 'none' || prefs.volume === 0} onClick={() => playChime(prefs.sound, prefs.volume)}>
                <Volume2 size={18} />
              </IconButton>
              <Select
                aria-label="Sound at the end of a round"
                value={prefs.sound}
                onChange={(e) => {
                  const sound = e.target.value as StudySound
                  playChime(sound, prefs.volume)
                  void update(setPrefs({ sound }))
                }}
              >
                {STUDY_SOUNDS.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </Select>
            </span>
          </Line>
          {prefs.sound !== 'none' && (
            <Line label="Volume">
              <input
                type="range"
                aria-label="Sound volume"
                min={0}
                max={100}
                step={5}
                value={prefs.volume}
                className="w-36 accent-(--sc-accent)"
                onChange={(e) => void update(setPrefs({ volume: Number(e.target.value) }))}
                onPointerUp={(e) => playChime(prefs.sound, Number(e.currentTarget.value))}
                onKeyUp={(e) => playChime(prefs.sound, Number(e.currentTarget.value))}
              />
            </Line>
          )}
          <Line label="Show the timer in the sidebar">
            <SidebarSwitch />
          </Line>
          <p className="pt-2 text-sm text-ink-2">
            <kbd className="sc-kbd">Space</kbd> starts and pauses. <kbd className="sc-kbd">B</kbd> takes a break.
          </p>
        </div>
      )}
    </>
  )
}

function SidebarSwitch() {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => void api().invoke('settings:get').then((settings) => setOn(settings.sidebarTimer)), [])
  if (on === null) return null
  return (
    <Switch
      label="Show the timer in the sidebar"
      checked={on}
      onChange={(next) => {
        setOn(next)
        void api().invoke('settings:set', { sidebarTimer: next })
      }}
    />
  )
}

/**
 * The focus timer: a stopwatch or countdown per activity that adds up the day against a goal. It
 * pauses by itself when the person walks away. What it adds up to is on Focus stats (FocusStatsPage).
 */
export function FocusPage() {
  const { state, now, todayTotal, todayOn, problem, update } = useStudy()

  const toggle = useCallback(() => {
    if (!state) return
    if (state.running || state.onBreak) return void update(api().invoke('study:stop'))
    const subject = nextSubject(state)
    if (subject) void update(api().invoke('study:start', subject.id))
  }, [state, update])

  // Like other timer apps: Space starts and stops, B takes a break. Not while typing in a box. In place as soon as the
  // buttons they stand for are drawn, or a quick press was missed.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]')) return
      if (event.key === ' ') {
        event.preventDefault()
        toggle()
      } else if ((event.key === 'b' || event.key === 'B') && state?.running) {
        event.preventDefault()
        void update(api().invoke('study:break'))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle, state?.running, update])

  if (!state) return null
  const { running, onBreak, prefs } = state
  return (
    <>
      <PageHeader
        title="Focus timer"
        actions={
          <Segmented
            fill={false}
            label="Timer"
            value={prefs.mode}
            disabled={!!running || !!onBreak}
            options={[
              ['stopwatch', 'Stopwatch'],
              ['countdown', 'Countdown']
            ]}
            onChange={(mode) => void update(setPrefs({ mode }))}
          />
        }
      />
      {state.pausedReason === 'away' && !running && <Notice>The timer paused while you were away. That time isn’t counted.</Notice>}
      {problem && <Notice tone="problem">{problem}</Notice>}
      <div className="flex flex-wrap items-start gap-x-12 gap-y-8">
        <Timer state={state} now={now} todayTotal={todayTotal} update={update} onToggle={toggle} />
        <div className="min-w-0 flex-[1_1_280px]">
          <Activities state={state} todayOn={todayOn} update={update} />
          <WhileTiming prefs={prefs} update={update} />
        </div>
      </div>
      {state.days.some((day) => day.total > 0) && (
        <p>
          <a href="sc://stats/" className="sc-link">
            See your focus stats
          </a>
        </p>
      )}
    </>
  )
}
