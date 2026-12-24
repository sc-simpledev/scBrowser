import { randomUUID } from 'node:crypto'
import { withContext, type PageContext } from '@scbrowser/ai'
import {
  BRIEF_ASK_PAGES,
  BRIEF_ASK_PROMPT,
  BRIEF_PAGES,
  BRIEF_TOKENS,
  briefQuestion,
  MAX_BRIEF_QUESTION,
  MAX_KEPT_QUESTIONS,
  previousBriefNote,
  briefPrompt,
  briefQuery,
  briefTitle,
  cleanFollow,
  DEFAULT_BRIEF_PREFS,
  FOCUS_RECAP_PROMPT,
  followsNote,
  MAX_BRIEF_FOLLOWS,
  readingBriefPrompt,
  splitBriefEdit,
  SOURCE_TOPICS,
  HOSTED_BRIEFS_PER_DAY,
  localDay,
  MAX_BRIEF_ISSUES,
  MAX_BRIEF_SCHEDULES,
  MAX_BRIEF_TEXT,
  MAX_ISSUES_PER_SCHEDULE,
  nextBriefRun,
  type BriefAskOptions,
  type BriefInput,
  type BriefIssue,
  type BriefPrefs,
  type BriefReply,
  type BriefSchedule,
  type BriefState,
  type BriefSummary,
  type CitationSource
} from '@scbrowser/shared'
import type { Recency } from './ai/webSearch'
import type { KeyValueRepo } from './storage/kv'

const SCHEDULES_KEY = 'briefs:schedules'
const ISSUES_KEY = 'briefs:issues'
const PREFS_KEY = 'briefs:prefs'
const HOSTED_KEY = 'briefs:hosted-usage'
/** The newest brief already opened by itself at a start, so the same one isn't opened every time. */
const SHOWN_KEY = 'briefs:shown-at-start'

const TICK_MS = 60_000
/** Soon after starting, so a brief missed while scTerra was closed is ready quickly. */
const FIRST_TICK_MS = 15_000
/** A brief finished this soon after starting counts as one the person opened scTerra to. */
export const STARTUP_WINDOW_MS = 5 * 60_000
/** A failed run tries again after this, a few times, before waiting for its next time. */
const RETRY_MS = 30 * 60_000
const MAX_RETRIES = 3
/** The longest a model may take over one brief. Without a limit, one that never answers held up every brief until a restart. */
const WRITE_LIMIT_MS = 10 * 60_000

export class BriefLimitError extends Error {}

export interface BriefDeps {
  kv: KeyValueRepo
  /** Whether the chat model is scTerra AI, or null when no model is chosen. */
  hosted: () => boolean | null
  write: (system: string, user: string, maxTokens: number, signal?: AbortSignal) => Promise<string>
  search: (query: string, options: { recency: Recency; read: number; sites: string[] }) => Promise<PageContext[]>
  online: () => boolean
  /** Unread reading list pages, read for a reading list brief, with a list of all of them last. Empty when nothing is unread. */
  readingPages?: (read: number) => Promise<PageContext[]>
  /** The focus timer's last week in words, or null with nothing to recap. */
  focusWeek?: () => string | null
  onChange: (summary: BriefSummary) => void
  /** A brief has just been written. `startup` when it was soon after scTerra opened. */
  onReady: (issue: BriefIssue, startup: boolean) => void
  now?: () => number
  /** Off in tests, which call `tick` themselves. */
  timers?: boolean
  /** Times the usual daily briefs on scTerra AI, as scTerra AI's own limits are (the default-browser bonus, 1.1.6). */
  hostedMultiplier?: () => number
}

/**
 * Runs the person's briefs at their times, one at a time: a web search on the topic, then one
 * request to their chat model. Nothing runs unless the person set the brief up.
 */
export class BriefService {
  private readonly running = new Set<string>()
  private queue: Promise<unknown> = Promise.resolve()
  private readonly retries = new Map<string, number>()
  private readonly startedAt: number
  private readonly timers: ReturnType<typeof setTimeout>[] = []

  constructor(private readonly deps: BriefDeps) {
    this.startedAt = this.now()
    if (deps.timers !== false) {
      const first = setTimeout(() => void this.tick(), FIRST_TICK_MS)
      const every = setInterval(() => void this.tick(), TICK_MS)
      first.unref?.()
      every.unref?.()
      this.timers.push(first, every)
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  schedules(): BriefSchedule[] {
    const saved = this.deps.kv.get(SCHEDULES_KEY)
    return Array.isArray(saved) ? (saved as BriefSchedule[]) : []
  }

  issues(): BriefIssue[] {
    const saved = this.deps.kv.get(ISSUES_KEY)
    return Array.isArray(saved) ? (saved as BriefIssue[]) : []
  }

  prefs(): BriefPrefs {
    const saved = this.deps.kv.get(PREFS_KEY)
    return { ...DEFAULT_BRIEF_PREFS, ...(saved && typeof saved === 'object' ? (saved as Partial<BriefPrefs>) : {}) }
  }

  /** Briefs used today on scTerra AI. */
  /** Briefs a day on scTerra AI. */
  hostedPerDay(): number {
    return HOSTED_BRIEFS_PER_DAY * Math.max(1, this.deps.hostedMultiplier?.() ?? 1)
  }

  hostedUsed(): number {
    const saved = this.deps.kv.get(HOSTED_KEY) as { day?: string; count?: number } | undefined
    return saved?.day === localDay(this.now()) && Number.isInteger(saved.count) ? saved.count! : 0
  }

  state(): BriefState {
    return {
      schedules: this.schedules(),
      issues: this.issues(),
      running: [...this.running],
      prefs: this.prefs(),
      hosted: this.deps.hosted(),
      hostedLeft: Math.max(0, this.hostedPerDay() - this.hostedUsed()),
      hostedPerDay: this.hostedPerDay()
    }
  }

  summary(): BriefSummary {
    const unseen = this.issues().filter((issue) => issue.unseen)
    const latest = unseen[0] ?? null
    return { unseen: unseen.length, latest: latest && { id: latest.id, title: latest.title, createdAt: latest.createdAt } }
  }

  private saveSchedules(schedules: BriefSchedule[]): void {
    this.deps.kv.set(SCHEDULES_KEY, schedules)
  }

  private saveIssues(issues: BriefIssue[]): void {
    this.deps.kv.set(ISSUES_KEY, issues)
    this.deps.onChange(this.summary())
  }

  private patch(id: string, change: Partial<BriefSchedule>): void {
    this.saveSchedules(this.schedules().map((schedule) => (schedule.id === id ? { ...schedule, ...change } : schedule)))
  }

  save(id: string | null, input: BriefInput): BriefSchedule {
    const now = this.now()
    const source = input.source ?? 'web'
    const fixed = source === 'web' ? null : SOURCE_TOPICS[source]
    const topic = fixed?.topic ?? input.topic.replace(/\s+/g, ' ').trim()
    const title = input.title.trim() || fixed?.title || briefTitle(topic)
    const web = source === 'web'
    const fields = { title, topic, time: input.time, frequency: input.frequency, weekday: input.weekday, length: input.length, sites: web ? (input.sites ?? []) : [], onlyNew: web && (input.onlyNew ?? false), source }
    const schedules = this.schedules()
    if (id === null) {
      if (schedules.length >= MAX_BRIEF_SCHEDULES) throw new Error(`You can have ${MAX_BRIEF_SCHEDULES} briefs at most.`)
      const schedule: BriefSchedule = { id: randomUUID(), ...fields, paused: false, createdAt: now, nextRunAt: nextBriefRun(fields, now), lastRunAt: null, error: null }
      this.saveSchedules([...schedules, schedule])
      return schedule
    }
    const existing = schedules.find((schedule) => schedule.id === id)
    if (!existing) throw new Error('That brief no longer exists.')
    const retimed = existing.time !== fields.time || existing.frequency !== fields.frequency || existing.weekday !== fields.weekday
    const next = { ...existing, ...fields, ...(retimed ? { nextRunAt: nextBriefRun(fields, now, existing.lastRunAt) } : {}) }
    this.saveSchedules(schedules.map((schedule) => (schedule.id === id ? next : schedule)))
    return next
  }

  /** Its briefs so far stay, to read or delete on their own. */
  remove(id: string): void {
    this.saveSchedules(this.schedules().filter((schedule) => schedule.id !== id))
    this.retries.delete(id)
  }

  /** Coming back from a pause starts at its next time, rather than running for the times it missed. */
  pause(id: string, paused: boolean): void {
    const schedule = this.schedules().find((candidate) => candidate.id === id)
    if (!schedule) return
    this.patch(id, { paused, ...(paused ? {} : { nextRunAt: nextBriefRun(schedule, this.now(), schedule.lastRunAt), error: null }) })
  }

  /** Follows a story in a web brief: each brief after this opens with what's new on it. */
  follow(id: string, story: string): void {
    const schedule = this.schedules().find((candidate) => candidate.id === id)
    if (!schedule) throw new Error('That brief no longer exists.')
    if ((schedule.source ?? 'web') !== 'web') throw new Error('Only briefs from the web can follow stories.')
    const clean = cleanFollow(story)
    if (!clean) throw new Error('Say which story to follow.')
    const follows = schedule.follows ?? []
    if (follows.some((other) => other.toLowerCase() === clean.toLowerCase())) return
    if (follows.length >= MAX_BRIEF_FOLLOWS) throw new Error(`A brief can follow ${MAX_BRIEF_FOLLOWS} stories at most.`)
    this.patch(id, { follows: [...follows, clean] })
  }

  unfollow(id: string, story: string): void {
    const schedule = this.schedules().find((candidate) => candidate.id === id)
    if (schedule) this.patch(id, { follows: (schedule.follows ?? []).filter((other) => other !== story) })
  }

  setPrefs(prefs: Partial<BriefPrefs>): void {
    const next = { ...this.prefs() }
    if (typeof prefs.openOnStart === 'boolean') next.openOnStart = prefs.openOnStart
    if (typeof prefs.notify === 'boolean') next.notify = prefs.notify
    if (typeof prefs.keepQuestions === 'boolean') next.keepQuestions = prefs.keepQuestions
    this.deps.kv.set(PREFS_KEY, next)
    // Turning it off forgets what was kept, as the switch says.
    if (prefs.keepQuestions === false && this.issues().some((issue) => issue.questions?.length)) {
      this.saveIssues(this.issues().map(({ questions: _gone, ...issue }) => issue))
    }
  }

  /** Forgets one kept question, named by when it was asked. */
  forgetQuestion(issueId: string, askedAt: number): void {
    const issues = this.issues()
    if (!issues.some((issue) => issue.id === issueId && issue.questions?.some((kept) => kept.askedAt === askedAt))) return
    this.saveIssues(issues.map((issue) => (issue.id === issueId ? { ...issue, questions: issue.questions!.filter((kept) => kept.askedAt !== askedAt) } : issue)))
  }

  markSeen(id: string | null): void {
    const issues = this.issues()
    if (!issues.some((issue) => issue.unseen && (id === null || issue.id === id))) return
    this.saveIssues(issues.map((issue) => (id === null || issue.id === id ? { ...issue, unseen: false } : issue)))
  }

  deleteIssue(id: string): void {
    this.saveIssues(this.issues().filter((issue) => issue.id !== id))
  }

  /**
   * Whether scTerra should open the briefs page as it starts: there's an unread brief it hasn't
   * already opened that way. Calling it records that they were shown.
   */
  takeStartupBriefs(): boolean {
    if (!this.prefs().openOnStart) return false
    const shown = Number(this.deps.kv.get(SHOWN_KEY) ?? 0)
    const fresh = this.issues().filter((issue) => issue.unseen && issue.createdAt > shown)
    if (fresh.length === 0) return false
    this.deps.kv.set(SHOWN_KEY, Math.max(...fresh.map((issue) => issue.createdAt)))
    return true
  }

  /**
   * Answers in a brief's chat: from the brief and its sources, with a web search too when asked, or
   * by rewriting the brief when that's what was asked for. Questions are kept only if the person
   * chose that; a rewrite is kept, with the brief before it for Undo.
   */
  async ask(issueId: string, question: string, options: BriefAskOptions = {}): Promise<BriefReply> {
    const issue = this.issues().find((candidate) => candidate.id === issueId)
    const asked = question.trim().slice(0, MAX_BRIEF_QUESTION)
    if (!issue) throw new Error('That brief no longer exists.')
    if (!asked) throw new Error('Ask a question first.')
    if (this.deps.hosted() === null) throw new Error('Choose a model in AI setup first.')
    let numbered: (PageContext & { id: number })[] = []
    if (options.web) {
      // Numbered after the brief's own sources, so its citations still mean what they did.
      const first = Math.max(0, ...issue.sources.map((source) => source.n)) + 1
      // A short question is about the brief's subject, which the search needs to know.
      const query = asked.split(/\s+/).length < 5 ? `${issue.title} ${asked}` : asked
      const pages = await this.deps.search(query, { recency: 'w', read: BRIEF_ASK_PAGES, sites: [] }).catch(() => [])
      numbered = pages.map((page, index) => ({ ...page, id: first + index }))
    }
    const found: CitationSource[] = numbered.map((page) => ({ n: page.id, tabId: null, title: page.title.slice(0, 300), url: page.url, kind: 'page' }))
    const [message] = withContext([{ role: 'user', content: briefQuestion(issue, asked) }], numbered, null)
    // Room for the whole brief again, in case it's rewritten.
    const reply = (await this.inTime((signal) => this.deps.write(BRIEF_ASK_PROMPT, message!.content, Math.max(4_000, BRIEF_TOKENS[issue.length]), signal))).trim()
    const { answer, revised } = splitBriefEdit(reply)
    const keep = answer !== '' && this.prefs().keepQuestions
    if (revised || keep) {
      // Read again now, as the brief may have changed or gone while the answer was written.
      this.saveIssues(
        this.issues().map((candidate) => {
          if (candidate.id !== issueId) return candidate
          let next = candidate
          if (revised) {
            const sources = [...candidate.sources, ...found.filter((source) => !candidate.sources.some((other) => other.n === source.n))]
            next = { ...next, previousText: candidate.text, text: revised.slice(0, MAX_BRIEF_TEXT), sources }
          }
          if (keep) {
            // The time names it for Forget, so no two share one.
            const askedAt = Math.max(this.now(), (candidate.questions?.at(-1)?.askedAt ?? 0) + 1)
            const kept = { question: asked, answer, askedAt, ...(found.length ? { sources: found } : {}) }
            next = { ...next, questions: [...(candidate.questions ?? []), kept].slice(-MAX_KEPT_QUESTIONS) }
          }
          return next
        })
      )
    }
    return { answer, sources: found, edited: revised !== null }
  }

  /** Puts a brief back as it was before the last change asked for in its chat. */
  undoEdit(issueId: string): void {
    const issues = this.issues()
    if (!issues.some((issue) => issue.id === issueId && issue.previousText !== undefined)) return
    this.saveIssues(issues.map(({ previousText, ...issue }) => (issue.id === issueId && previousText !== undefined ? { ...issue, text: previousText } : previousText === undefined ? issue : { ...issue, previousText })))
  }

  /** Runs every brief whose time has come. */
  async tick(): Promise<void> {
    if (!this.deps.online()) return
    const now = this.now()
    const due = this.schedules().filter((schedule) => !schedule.paused && schedule.nextRunAt <= now && !this.running.has(schedule.id))
    for (const schedule of due) await this.run(schedule.id, false).catch(() => undefined)
  }

  /** Writes a brief now. Briefs run one at a time, so a list of them never piles up requests. */
  run(id: string, manual = true): Promise<BriefIssue> {
    if (this.running.has(id)) return Promise.reject(new Error('That brief is already being written.'))
    this.running.add(id)
    this.deps.onChange(this.summary())
    const job = this.queue.then(() => this.write(id, manual))
    this.queue = job.catch(() => undefined)
    return job.finally(() => {
      this.running.delete(id)
      this.deps.onChange(this.summary())
    })
  }

  private async write(id: string, manual: boolean): Promise<BriefIssue> {
    const schedule = this.schedules().find((candidate) => candidate.id === id)
    if (!schedule) throw new Error('That brief no longer exists.')
    const now = this.now()
    try {
      const hosted = this.deps.hosted()
      if (hosted === null) throw new Error('Choose a model in AI setup first.')
      if (hosted && this.hostedUsed() >= this.hostedPerDay()) {
        throw new BriefLimitError(`You've had today's ${this.hostedPerDay()} briefs on scTerra AI. Briefs on your own API key have no limit.`)
      }
      const { system, user, numbered } = await this.request(schedule, now)
      const text = (await this.inTime((signal) => this.deps.write(system, user, BRIEF_TOKENS[schedule.length], signal))).trim()
      if (!text) throw new Error('The AI sent back nothing.')
      if (hosted) this.deps.kv.set(HOSTED_KEY, { day: localDay(this.now()), count: this.hostedUsed() + 1 })

      const sources: CitationSource[] = numbered.map((page) => ({ n: page.id, tabId: null, title: page.title.slice(0, 300), url: page.url, kind: 'page' }))
      const issue: BriefIssue = { id: randomUUID(), scheduleId: id, title: schedule.title, topic: schedule.topic, length: schedule.length, createdAt: this.now(), text: text.slice(0, MAX_BRIEF_TEXT), sources, unseen: true }
      this.retries.delete(id)
      const current = this.schedules().find((candidate) => candidate.id === id)
      // One written by hand leaves the next time as it was, unless that was this brief's own time, missed
      // or put off by a failure: it's written now, so it isn't written again half an hour later.
      const settled = manual && !overdue(current ?? schedule, now)
      if (current) this.patch(id, { lastRunAt: now, error: null, nextRunAt: settled ? current.nextRunAt : nextBriefRun(current, now, now) })
      this.saveIssues(trimIssues([issue, ...this.issues()]))
      this.deps.onReady(issue, !manual && this.now() - this.startedAt < STARTUP_WINDOW_MS)
      return issue
    } catch (error) {
      const message = error instanceof Error ? error.message : "Couldn't write the brief."
      const current = this.schedules().find((candidate) => candidate.id === id)
      if (current && !manual) this.patch(id, { error: message, nextRunAt: this.retryAt(current, error, now) })
      else if (current) this.patch(id, { error: message })
      throw error
    }
  }

  /** Waits for the model, but not for ever. */
  private async inTime(work: (signal: AbortSignal) => Promise<string>): Promise<string> {
    const stop = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('The AI took too long to answer.'))
        stop.abort()
      }, WRITE_LIMIT_MS)
    })
    try {
      return await Promise.race([work(stop.signal), late])
    } finally {
      clearTimeout(timer)
    }
  }

  /** What to send for a brief: the instructions, the request with its pages, and the pages to cite. */
  private async request(schedule: BriefSchedule, now: number): Promise<{ system: string; user: string; numbered: (PageContext & { id: number })[] }> {
    const source = schedule.source ?? 'web'
    if (source === 'focus') {
      const week = this.deps.focusWeek?.() ?? null
      if (!week) throw new Error('The focus timer has nothing from the last two weeks to recap yet.')
      return { system: FOCUS_RECAP_PROMPT, user: `<focus-week>\n${week}\n</focus-week>\n\nWrite my weekly recap.`, numbered: [] }
    }
    if (source === 'reading') {
      const pages = (await this.deps.readingPages?.(BRIEF_PAGES[schedule.length])) ?? []
      if (pages.length === 0) throw new Error('Nothing is waiting in your reading list.')
      const numbered = pages.map((page, index) => ({ ...page, id: index + 1 }))
      const [message] = withContext([{ role: 'user', content: 'Catch me up on my unread reading list.' }], numbered, null)
      return { system: readingBriefPrompt(schedule.length, now), user: message!.content, numbered }
    }
    const recency: Recency = schedule.frequency === 'daily' ? 'd' : 'w'
    const pages = await this.deps.search(briefQuery(schedule.topic), { recency, read: BRIEF_PAGES[schedule.length], sites: schedule.sites ?? [] })
    if (pages.length === 0) throw new Error("The web search didn't find anything on this topic.")
    // A followed story gets a search of its own, keeping only the best page read for it.
    const follows = schedule.follows ?? []
    for (const story of follows.slice(0, 3)) {
      const found = await this.deps.search(story, { recency, read: 1, sites: [] }).catch(() => [])
      const page = found.find((candidate) => !candidate.title.startsWith('Web search:') && !pages.some((other) => other.url === candidate.url))
      if (page) pages.push(page)
    }
    const numbered = pages.map((page, index) => ({ ...page, id: index + 1 }))
    const previous = schedule.onlyNew ? this.issues().find((issue) => issue.scheduleId === schedule.id) : undefined
    const request = `Write my ${schedule.length} brief on: ${schedule.topic}${previous ? previousBriefNote(previous.text, previous.createdAt) : ''}${followsNote(follows)}`
    const [message] = withContext([{ role: 'user', content: request }], numbered, null)
    return { system: briefPrompt(schedule.length, now), user: message!.content, numbered }
  }

  /** When to try a failed brief again: tomorrow after the daily limit, soon after a passing failure. */
  private retryAt(schedule: BriefSchedule, error: unknown, now: number): number {
    if (error instanceof BriefLimitError) {
      const tomorrow = new Date(now)
      tomorrow.setDate(tomorrow.getDate() + 1)
      tomorrow.setHours(0, 0, 0, 0)
      return nextBriefRun({ ...schedule, frequency: 'daily' }, tomorrow.getTime() - 1)
    }
    const tries = (this.retries.get(schedule.id) ?? 0) + 1
    if (tries <= MAX_RETRIES) {
      this.retries.set(schedule.id, tries)
      return now + RETRY_MS
    }
    this.retries.delete(schedule.id)
    return nextBriefRun(schedule, now, schedule.lastRunAt)
  }

  destroy(): void {
    this.timers.forEach((timer) => clearTimeout(timer))
  }
}

/** Whether a brief's next run is one it's late for: due already, or trying again after a failure, which is never at its own time. */
function overdue(schedule: Pick<BriefSchedule, 'time' | 'nextRunAt' | 'error'>, now: number): boolean {
  const next = new Date(schedule.nextRunAt)
  const [hours, minutes] = schedule.time.split(':').map(Number)
  return schedule.nextRunAt <= now || (schedule.error !== null && (next.getHours() !== hours || next.getMinutes() !== minutes))
}

/** Keeps the newest of each brief, and the newest overall. */
export function trimIssues(issues: BriefIssue[]): BriefIssue[] {
  const counts = new Map<string, number>()
  return issues
    .filter((issue) => {
      const count = (counts.get(issue.scheduleId) ?? 0) + 1
      counts.set(issue.scheduleId, count)
      return count <= MAX_ISSUES_PER_SCHEDULE
    })
    .slice(0, MAX_BRIEF_ISSUES)
}
