import { CODER_MAX_STEPS, type CoderContextBreakdown, type CoderDoctorItem, type CoderAgentRun, type CoderAnswer, type CoderCloudRun, type CoderQuestion, type CoderQuestionAnswer, type CoderApprovalKind, type CoderChange, type CoderEvent, type CoderOutcomeFile, type CoderJob, type CoderTodo, type CoderToolName, type CoderRunMode } from '@scbrowser/shared'
import { themeValues } from '@scbrowser/ui/standalone'

export type Item =
  /** What the person sent. `turnId` names the turn it started, for rewinding to before it. */
  | { kind: 'task'; text: string; turnId?: string; pictures?: number; shown?: string; mode?: CoderRunMode }
  | { kind: 'text'; text: string }
  /** The model's reasoning before a step, where it gives it. */
  | { kind: 'reasoning'; text: string }
  /** `agent` names the helper run that took this step, which shows it inside its card instead. */
  | { kind: 'tool'; id: string; tool: CoderToolName; summary: string; ok: boolean | null; output: string; live?: string; agent?: string; undoable?: boolean; undone?: boolean }
  | { kind: 'approval'; id: string; type: CoderApprovalKind; summary: string; detail: string; answer: CoderAnswer | null; rule?: string; always?: string }
  | { kind: 'note'; text: string; error: boolean; network?: boolean }
  /** How a run ended and what it left changed. `silent` when the model's last reply said nothing. */
  | { kind: 'outcome'; state: 'finished' | 'stopped' | 'failed'; files: CoderOutcomeFile[]; total: number; ms: number | null; silent: boolean; untracked?: boolean }
  /** Questions the model asked. `answers` is undefined while it waits, null if they were closed unanswered. */
  | { kind: 'question'; id: string; questions: CoderQuestion[]; answers?: CoderQuestionAnswer[] | null }
  /** A task sent to the cloud, and what it did once read back (not saved: it's fetched again when asked). */
  | { kind: 'cloud'; run: CoderCloudRun; events?: CoderEvent[] | null }
  /** A command the person ran themselves with `!`. `code` is undefined while it runs. */
  | { kind: 'shell'; id: string; command: string; output: string; code?: number | null; ms?: number }
  /** What fills the model's memory, as /context shows it. */
  | { kind: 'context'; breakdown: CoderContextBreakdown }
  /** Terra Code's setup, checked, as /doctor shows it. */
  | { kind: 'doctor'; items: CoderDoctorItem[] }

export interface ContextUse {
  used: number
  limit: number
  inputTokens: number
  outputTokens: number
}

/** Everything the screen shows for a session, which events change. */
export interface CodeState {
  items: Item[]
  todo: CoderTodo[]
  changes: CoderChange[]
  jobs: CoderJob[]
  /** Helpers sent off this session, by the id of the step that started them. */
  agents: CoderAgentRun[]
  context: ContextUse | null
  streaming: string
  /** Reasoning still arriving for this step. */
  reasoning: string
  step: number | null
  working: boolean
  retrySeconds: number | null
  /** When the run under way started, and how long the last one took. */
  runStartedAt: number | null
  lastRunMs: number | null
  /** The last run started here, and how many items stood before what it did. */
  run: { id: string; at: number } | null
}

export const emptyState = (): CodeState => ({ items: [], todo: [], changes: [], jobs: [], agents: [], context: null, streaming: '', reasoning: '', step: null, working: false, retrySeconds: null, runStartedAt: null, lastRunMs: null, run: null })

type Outcome = Extract<Item, { kind: 'outcome' }>

export const OUTCOME_WORDS: Record<CoderOutcomeFile['change'], string> = { created: 'Created', changed: 'Changed', moved: 'Moved', deleted: 'Deleted' }

/** The run in one line: how it ended, and how many files it left changed. */
export function outcomeTitle({ state, total, silent, untracked }: Pick<Outcome, 'state' | 'total' | 'silent' | 'untracked'>): string {
  const files = total === 1 ? '1 file changed' : `${total} files changed`
  if (state !== 'finished') return `${state === 'failed' ? 'Failed' : 'Stopped'}, with ${files}`
  const what = total > 0 ? files : untracked ? 'this folder is too big to list what the commands changed' : 'no files changed'
  return `Finished, ${what}${silent ? '. The model ended without a message' : ''}`
}

const DONE_NOTES: Record<string, string | null> = { finished: null, stopped: 'Stopped.', 'step-limit': `Stopped after ${CODER_MAX_STEPS} steps. Send a message to carry on.` }

/** Live output kept per running command: the end is what matters. */
const LIVE_CHARS = 6000

/** Reasoning that was still arriving, kept in the conversation once something else comes. */
function settleReasoning(state: CodeState): CodeState {
  if (!state.reasoning.trim()) return state.reasoning ? { ...state, reasoning: '' } : state
  return { ...state, reasoning: '', items: [...state.items, { kind: 'reasoning', text: state.reasoning.trim() }] }
}

const ended = (state: CodeState): Pick<CodeState, 'runStartedAt' | 'lastRunMs'> => ({ runStartedAt: null, lastRunMs: state.runStartedAt ? Date.now() - state.runStartedAt : state.lastRunMs })

/** One event applied to the screen. The same for a run as it happens and for one caught up on later. */
export function applyEvent(state: CodeState, event: CoderEvent): CodeState {
  let next: CodeState = { ...state }
  if (event.type === 'retrying') return { ...next, retrySeconds: event.seconds }
  next.retrySeconds = null
  if (event.type === 'thinking') next.step = event.step
  else if (event.type !== 'stream' && event.type !== 'output' && event.type !== 'context' && event.type !== 'jobs' && event.type !== 'reasoning' && event.type !== 'agent') next.step = null
  // Anything else the model sends means its reasoning for this step is over. Its reply arriving
  // doesn't: the reasoning's final event follows that, and settles it whole.
  if (event.type !== 'reasoning' && event.type !== 'stream' && event.type !== 'context' && event.type !== 'output' && event.type !== 'jobs' && event.type !== 'agent') next = settleReasoning(next)
  switch (event.type) {
    case 'stream':
      return { ...next, streaming: event.text }
    case 'reasoning':
      return event.final ? settleReasoning({ ...next, reasoning: event.text }) : { ...next, reasoning: event.text }
    case 'agent': {
      const known = next.agents.some((run) => run.id === event.run.id)
      return { ...next, agents: known ? next.agents.map((run) => (run.id === event.run.id ? event.run : run)) : [...next.agents, event.run] }
    }
    case 'todo':
      return { ...next, todo: event.items }
    case 'changes':
      return { ...next, changes: event.files }
    case 'jobs':
      return { ...next, jobs: event.jobs }
    case 'context':
      return { ...next, context: { used: event.used, limit: event.limit, inputTokens: event.inputTokens, outputTokens: event.outputTokens } }
    case 'thinking':
      return next
    case 'text':
      return { ...next, streaming: '', items: [...next.items, { kind: 'text', text: event.text }] }
    case 'tool':
      return { ...next, items: [...next.items, { kind: 'tool', id: event.id, tool: event.tool, summary: event.summary, ok: null, output: '', ...(event.agent ? { agent: event.agent } : {}) }] }
    case 'output':
      return { ...next, items: next.items.map((item) => (item.kind === 'tool' && item.id === event.id ? { ...item, live: ((item.live ?? '') + event.text).slice(-LIVE_CHARS) } : item)) }
    case 'tool-result':
      return { ...next, items: next.items.map((item) => (item.kind === 'tool' && item.id === event.id ? { ...item, ok: event.ok, output: event.output, live: undefined, ...(event.undoable ? { undoable: true } : {}) } : item)) }
    case 'question':
      return { ...next, items: [...next.items, { kind: 'question', id: event.id, questions: event.questions, ...(event.answers === undefined ? {} : { answers: event.answers }) }] }
    case 'approval':
      return { ...next, items: [...next.items, { kind: 'approval', id: event.id, type: event.kind, summary: event.summary, detail: event.detail, answer: event.answer ?? null, ...(event.rule ? { rule: event.rule } : {}), ...(event.always ? { always: event.always } : {}) }] }
    case 'note':
      return { ...next, items: [...next.items, { kind: 'note', text: event.text, error: false }] }
    case 'compacted':
      return { ...next, items: [...next.items.filter((item) => !(item.kind === 'note' && item.text.startsWith('Summarising'))), { kind: 'note', text: `Summarised the conversation so far to make room (about ${shortTokens(event.before)} down to ${shortTokens(event.after)}).`, error: false }] }
    case 'outcome': {
      const items = settleAsks(next.items)
      // Nothing said since the model's last step, or at all: the line has to speak for the run.
      const last = items.findLast((item) => item.kind !== 'note' && !(item.kind === 'tool' && item.tool === 'hook'))
      const silent = event.state === 'finished' && last?.kind !== 'text'
      return { ...next, items: [...items, { kind: 'outcome', state: event.state, files: event.files, total: event.total, ms: next.runStartedAt ? Date.now() - next.runStartedAt : null, silent, ...(event.untracked ? { untracked: true } : {}) }] }
    }
    case 'done': {
      const note = DONE_NOTES[event.reason]
      const items = settleAsks(next.items)
      return { ...next, ...ended(next), working: false, streaming: '', agents: stopAgents(next.agents), items: note ? [...items, { kind: 'note', text: note, error: false }] : items }
    }
    case 'error':
      return { ...next, ...ended(next), working: false, streaming: '', agents: stopAgents(next.agents), items: [...settleAsks(next.items), { kind: 'note', text: event.message, error: true, network: event.network }] }
  }
}

/**
 * A run that ended can't leave anything waiting: a change nobody answered wasn't made, so it reads as declined, a
 * question reads as closed, and a step cut off by Stop, which sends no result, as not done.
 */
const settleAsks = (items: Item[]): Item[] =>
  items.map((item) => {
    if (item.kind === 'approval' && item.answer === null) return { ...item, answer: 'deny' as const }
    if (item.kind === 'question' && item.answers === undefined) return { ...item, answers: null }
    if (item.kind === 'tool' && item.ok === null) return { ...item, ok: false, live: undefined }
    return item
  })

/** What the page puts on screen itself: messages sent while it worked, the person's own commands, runs elsewhere, /context and /doctor. */
const pageItem = (item: Item) => item.kind === 'task' || item.kind === 'shell' || item.kind === 'cloud' || item.kind === 'context' || item.kind === 'doctor'

/**
 * A saved screen, caught up with the last run's own events, which may have gone on after it was
 * saved. `settled` says the screen was saved with that run over, so it already holds all of it, and
 * things the events don't: steps undone since, notes, and what the person did next.
 */
export function catchUp(state: CodeState, replay: { turnId: string | null; task: string; events: CoderEvent[]; running: boolean }, settled: boolean): CodeState {
  const { items, run } = state
  const known = run !== null && run.id === replay.turnId
  const asked = replay.turnId ? items.findIndex((item) => item.kind === 'task' && item.turnId === replay.turnId) : -1
  const at = known ? run.at : asked + 1
  const before: Item[] = at > 0 ? items.slice(0, at) : [...items, { kind: 'task', text: replay.task, ...(replay.turnId ? { turnId: replay.turnId } : {}) }]
  const caught = replay.events.reduce(applyEvent, { ...state, items: before, working: replay.running, step: replay.running ? 1 : null, run: replay.turnId ? { id: replay.turnId, at: before.length } : null })
  // Its commands still running, and how full the model's memory is, are only ever in the events.
  if (known && settled && !replay.running) return { ...state, jobs: caught.jobs, context: caught.context }
  // Each goes back between the same steps as before.
  const after = at > 0 ? items.slice(at) : []
  const all = [...caught.items]
  after.forEach((item, index) => pageItem(item) && all.splice(Math.min(before.length + index, all.length), 0, item))
  return { ...caught, items: all }
}

/** A run that ended can't leave a helper looking busy. */
const stopAgents = (runs: CoderAgentRun[]) => runs.map((run) => (run.state === 'running' ? { ...run, state: 'failed' as const, endedAt: Date.now(), report: run.report ?? 'Stopped.' } : run))

/** 12k, 1.2M: token counts in a few characters. */
export function shortTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 10_000) return `${Math.round(count / 1000)}k`
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`
  return String(count)
}

/** 45 s, 3 min 10 s, 1 h 2 min. */
export function shortDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** What a session has done, counted from what's on screen. */
export function sessionStats(items: Item[]) {
  let messages = 0
  let tools = 0
  let commands = 0
  let reads = 0
  let edits = 0
  let failed = 0
  for (const item of items) {
    if (item.kind === 'task') messages++
    if (item.kind !== 'tool' || item.tool === 'todo') continue
    tools++
    if (item.ok === false) failed++
    if (item.tool === 'run' || item.tool === 'diagnostics') commands++
    else if (item.tool === 'read' || item.tool === 'search' || item.tool === 'glob' || item.tool === 'list') reads++
    else if (item.tool === 'write' || item.tool === 'edit' || item.tool === 'patch' || item.tool === 'delete' || item.tool === 'move') edits++
  }
  return { messages, tools, commands, reads, edits, failed }
}

/** The most a session's screen is saved as, a little under what the main process takes. */
const MAX_SAVED_CHARS = 5_500_000

/**
 * What's kept of a chat: long output is cut, and nothing can still be waiting for an answer. In a very
 * long one the oldest steps lose what they printed first, or the whole session would stop being saved.
 */
export function savedItems(items: Item[], most = MAX_SAVED_CHARS): Item[] {
  const kept = items.map(savedItem)
  let over = kept.reduce((sum, item) => sum + JSON.stringify(item).length + 1, 0) - most
  for (let at = 0; at < kept.length && over > 0; at++) {
    const item = kept[at]!
    if (item.kind !== 'tool' && item.kind !== 'shell' && item.kind !== 'reasoning') continue
    const shorter: Item = item.kind === 'reasoning' ? { ...item, text: '…' } : { ...item, output: '' }
    over -= JSON.stringify(item).length - JSON.stringify(shorter).length
    kept[at] = shorter
  }
  return kept
}

function savedItem(item: Item): Item {
  if (item.kind === 'tool') {
    const { live: _live, ...rest } = item
    return { ...rest, ok: item.ok ?? false, output: item.output.slice(0, 4000) }
  }
  if (item.kind === 'approval') return { ...item, answer: item.answer ?? 'deny', detail: item.detail.slice(0, 4000) }
  if (item.kind === 'reasoning') return { ...item, text: item.text.slice(0, 8000) }
  if (item.kind === 'question' && item.answers === undefined) return { ...item, answers: null }
  if (item.kind === 'shell') return { ...item, output: item.output.slice(-4000), code: item.code === undefined ? null : item.code }
  // One still being set up when the page went away never got a run of its own.
  if (item.kind === 'cloud') return { kind: 'cloud', run: item.run.id.startsWith('pending-') ? { ...item.run, state: 'failed', endedAt: item.run.endedAt ?? Date.now(), error: item.run.error ?? 'It didn’t finish starting. Send the task again.' } : item.run }
  return item
}

/** The screen of a session as Markdown, for saving. */
export function sessionMarkdown(title: string, items: Item[], todo: CoderTodo[]): string {
  const lines = [`# ${title}`, '']
  for (const item of items) {
    if (item.kind === 'task') lines.push(`## ${item.shown ?? item.text}`.replace(/\n/g, ' '), '')
    else if (item.kind === 'text') lines.push(item.text, '')
    else if (item.kind === 'reasoning') lines.push(...item.text.split('\n').map((line) => `> *${line || ' '}*`), '')
    else if (item.kind === 'tool') lines.push(`- ${item.ok === false ? '✗' : '✓'} ${item.summary}`)
    else if (item.kind === 'approval' && item.answer === 'deny') lines.push(`- Declined: ${item.summary}`)
    else if (item.kind === 'note') lines.push(`> ${item.text}`, '')
    else if (item.kind === 'outcome') lines.push(`> ${outcomeTitle(item)}`, ...item.files.map((file) => `> - ${OUTCOME_WORDS[file.change]}: ${file.from ? `${file.from} → ` : ''}${file.path}`), '')
    else if (item.kind === 'doctor') lines.push('### Setup', '', ...item.items.map((one) => `- ${one.state === 'ok' ? '✓' : one.state === 'warn' ? '⚠' : '–'} **${one.label}:** ${one.detail}`), '')
    else if (item.kind === 'shell') lines.push('```console', `$ ${item.command}`, ...(item.output ? [item.output] : []), '```', '')
    else if (item.kind === 'cloud') lines.push(`> ${item.run.where === 'server' ? `Run on ${item.run.host ?? 'a server'}` : 'Cloud run'} on ${item.run.branch}: ${item.run.state}${item.run.prUrl ? ` (${item.run.prUrl})` : ''}`, '', ...(item.run.summary ? [item.run.summary, ''] : []))
    else if (item.kind === 'question') lines.push(...item.questions.map((question, index) => `- **${question.question}** ${item.answers ? (item.answers[index] ?? []).join(', ') || '(skipped)' : '(not answered)'}`), '')
  }
  if (todo.length) lines.push('', '## Checklist', '', ...todo.map((step) => `- [${step.done ? 'x' : ' '}] ${step.text}`))
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * The session as a page to send someone or attach to a pull request: what was asked, what Terra
 * Code said and did, each step's output folded. Every piece of text is escaped, and the page's
 * policy blocks scripts and requests, so opening it runs and fetches nothing.
 */
export function sessionHtml(title: string, items: Item[], todo: CoderTodo[], savedAt = new Date()): string {
  const out: string[] = []
  const text = (value: string) => `<div class="text">${escapeHtml(value)}</div>`
  for (const item of items) {
    if (item.kind === 'task') out.push(`<div class="task">${escapeHtml(item.shown ?? item.text)}</div>`)
    else if (item.kind === 'text') out.push(text(item.text))
    else if (item.kind === 'reasoning') out.push(`<details class="step"><summary>Thought</summary><pre>${escapeHtml(item.text)}</pre></details>`)
    else if (item.kind === 'tool') {
      const mark = item.ok === false ? '<span class="bad">✗</span>' : '<span class="ok">✓</span>'
      out.push(item.output ? `<details class="step"><summary>${mark} ${escapeHtml(item.summary)}</summary><pre>${escapeHtml(item.output)}</pre></details>` : `<div class="step">${mark} ${escapeHtml(item.summary)}</div>`)
    } else if (item.kind === 'approval' && item.answer === 'deny') out.push(`<div class="step"><span class="bad">✗</span> Declined: ${escapeHtml(item.summary)}</div>`)
    else if (item.kind === 'note') out.push(`<div class="note">${escapeHtml(item.text)}</div>`)
    else if (item.kind === 'outcome') out.push(`<div class="note">${escapeHtml([outcomeTitle(item), ...item.files.map((file) => `${OUTCOME_WORDS[file.change]}: ${file.from ? `${file.from} → ` : ''}${file.path}`)].join('\n')).replaceAll('\n', '<br>')}</div>`)
    else if (item.kind === 'shell') out.push(`<pre>$ ${escapeHtml(item.command)}${item.output ? `\n${escapeHtml(item.output)}` : ''}</pre>`)
    else if (item.kind === 'question') out.push(`<ul>${item.questions.map((question, index) => `<li><b>${escapeHtml(question.question)}</b> ${escapeHtml(item.answers ? (item.answers[index] ?? []).join(', ') || '(skipped)' : '(not answered)')}</li>`).join('')}</ul>`)
  }
  if (todo.length) out.push(`<h2>Checklist</h2><ul class="todo">${todo.map((step) => `<li>${step.done ? '☑' : '☐'} ${escapeHtml(step.text)}</li>`).join('')}</ul>`)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{${themeValues('light')}}
@media(prefers-color-scheme:dark){:root{${themeValues('dark')}}}
:root{--corner:0 var(--sc-round-control) var(--sc-round-control) var(--sc-round-control);--mono:ui-monospace,monospace}
body{margin:0;background:var(--sc-page);color:var(--sc-ink);font:16px/1.5 var(--font-sc)}
main{max-width:760px;margin:0 auto;padding:48px 24px 64px;display:flex;flex-direction:column;gap:14px}
h1{font-size:38px;line-height:42px;letter-spacing:-.03em;margin:0;overflow-wrap:anywhere}.meta{color:var(--sc-ink-2);font-size:15px;margin-bottom:16px}
h2{font-size:20px;line-height:26px;margin:16px 0 0}
.task{align-self:flex-end;max-width:85%;background:var(--sc-soft);border-radius:0 var(--sc-round-panel) var(--sc-round-panel) var(--sc-round-panel);padding:10px 16px;white-space:pre-wrap;overflow-wrap:anywhere}
.text{white-space:pre-wrap;overflow-wrap:anywhere}.note,.step{color:var(--sc-ink-2);font-size:15px}
.step summary{cursor:pointer}.ok{color:var(--sc-accent-ink)}.bad{color:var(--sc-danger)}
pre{font:14px/1.5 var(--mono);color:var(--sc-ink);background:var(--sc-panel);border-radius:var(--corner);padding:12px 16px;overflow:auto;white-space:pre}
ul{margin:0;padding-left:20px}.todo{list-style:none;padding:0}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<div class="meta">A Terra Code session, saved ${escapeHtml(savedAt.toLocaleString())}</div>
${out.join('\n')}
</main>
</body>
</html>
`
}
