import { Bot, Brain, Cloud, Compass, Cpu, Folder, GitBranch, Layers, Monitor, PanelRightClose, Server, Shield, Square, SquareArrowOutUpRight, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, cx, IconButton, Input } from '@scbrowser/ui'
import { changedFiles, CODER_EFFORTS, type CoderAgentRun, type CoderContextBreakdown, type CoderEffort, type CoderMode, type CoderServerCheck, type CoderStatus, type CoderTodo, type CoderWorktree, type Settings } from '@scbrowser/shared'
import { Choices, EffortChoices, sandboxLabel, ModeChoices, ModelChoices, SandboxChoices, SettingRow, SettingsTab, SwitchRow } from './PanelSettings'
import { api } from '../api'
import { useGithubStatus } from './GithubSettings'
import type { ModelPick } from './Composer'
import { ChangeIcon, ChangePath, ChecklistItems, CONTEXT_SHADES, LineCounts, Spinner, useElapsed } from './CodeParts'
import { LINE, LINE_BUTTON, NOTE, PROBLEM, ROW_BUTTONS } from './codeLook'
import { FilesTab } from './FilesTab'
import { sessionStats, shortDuration, shortTokens, type CodeState } from './codeState'
import { MODES } from './Composer'

function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cx('flex flex-col gap-1.5 px-4 pt-3 pb-2', className)}>
      <div className="flex items-center gap-2">
        <h3 className="text-base leading-normal tracking-normal">{title}</h3>
        {aside && <span className="ml-auto flex items-center gap-1 text-sm text-ink-2 tabular-nums">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

function Row({ icon: Drawn, label, value, title, onClick }: { icon: LucideIcon; label: ReactNode; value?: ReactNode; title?: string; onClick?: () => void }) {
  const body = (
    <>
      <Drawn aria-hidden size={16} className="shrink-0 text-ink-nav" />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {value !== undefined && <span className="shrink-0 text-ink-2 tabular-nums">{value}</span>}
    </>
  )
  return onClick ? (
    <button type="button" title={title} onClick={onClick} className={cx(LINE_BUTTON, '-mx-2.5')}>
      {body}
    </button>
  ) : (
    <div title={title} className={cx(LINE, '-mx-2.5')}>
      {body}
    </div>
  )
}

/** "3 commands", or nothing at all for none, so a line of counts only says what happened. */
const counted = (count: number, one: string, many = `${one}s`) => (count ? `${count} ${count === 1 ? one : many}` : null)

function AgentRow({ run }: { run: CoderAgentRun }) {
  const elapsed = useElapsed(run.startedAt, run.endedAt)
  const Kind = run.name === 'explore' ? Compass : Bot
  return (
    <li className="flex min-w-0 items-start gap-2 text-sm">
      <Kind aria-hidden size={16} className="mt-0.5 shrink-0 text-ink-nav" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span title={run.task} className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 font-medium">{run.name.charAt(0).toUpperCase() + run.name.slice(1)}</span>
          <span className="min-w-0 truncate text-ink-2">{run.task}</span>
        </span>
        <span className={cx('truncate text-xs tabular-nums', run.state === 'failed' ? 'text-danger' : 'text-ink-2')}>
          {run.state === 'running' ? (run.last ?? 'Starting') : run.state === 'done' ? 'Reported back' : 'Stopped'} · {run.steps} steps · {shortDuration(elapsed)}
        </span>
      </span>
      {run.state === 'running' && <Spinner className="mt-1" />}
    </li>
  )
}

export type PanelTab = 'session' | 'files' | 'settings'

/** Where a session's tasks run: here, on GitHub Actions, or on the person's own server over SSH. */
export type CodeWhere = 'local' | 'cloud' | 'server'

const WHERE_LABEL: Record<CodeWhere, string> = { local: 'This computer', cloud: 'GitHub Actions', server: 'Your server' }

/** The person's own server: its address, a check that scTerra can get in, and whether it pushes what it makes. */
function ServerSetup({ prefs, onPrefs, cloudPr, onCloudPr, hosted }: { prefs: Settings | null; onPrefs: (patch: Partial<Settings>) => void; cloudPr: boolean; onCloudPr: (pr: boolean) => void; hosted: boolean }) {
  const saved = prefs?.coderServer ?? ''
  const [host, setHost] = useState(saved)
  const [check, setCheck] = useState<CoderServerCheck | 'checking' | null>(null)
  useEffect(() => setHost(saved), [saved])
  const save = () => {
    const next = host.trim()
    if (next !== saved) {
      onPrefs({ coderServer: next })
      setCheck(null)
    }
  }
  const test = () => {
    save()
    setCheck('checking')
    void api()
      .invoke('coder:server-check', host.trim())
      .then(setCheck, (error: Error) => setCheck({ ok: false, message: error.message, node: null, git: null, system: null }))
  }
  return (
    <div className="flex flex-col gap-2 pt-1">
      <label className="flex flex-col">
        <span className="sc-label">Server</span>
        <span className="flex gap-1.5">
          <Input aria-label="Server" value={host} onChange={(e) => setHost(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && test()} placeholder="user@host" className="min-w-0 flex-1 font-mono text-xs" />
          <Button className="px-4" disabled={!host.trim() || check === 'checking'} onClick={test}>
            {check === 'checking' ? 'Checking…' : 'Check'}
          </Button>
        </span>
        <span className={cx(NOTE, 'pt-1.5')}>An address, or a name from ~/.ssh/config.</span>
      </label>
      {check && check !== 'checking' && (
        <p role="status" className={check.ok ? 'text-sm text-success' : PROBLEM}>
          {check.message}
        </p>
      )}
      <SwitchRow label="Push its branch" hint="To this project’s remote, with the server’s own git sign-in" checked={prefs?.coderServerPush ?? false} onChange={(coderServerPush) => onPrefs({ coderServerPush })} />
      {prefs?.coderServerPush && <SwitchRow label="Open a pull request" hint="On GitHub, when it’s done, if anything changed" checked={cloudPr} onChange={onCloudPr} />}
      <p className={NOTE}>
        Needs SSH with a key, plus git and Node 20 or newer there. Your folder goes as it is, uncommitted changes too; the work comes back as a branch you fetch. Every step is allowed there, so use an account set aside for it. It uses this session’s model{hosted ? ' (scTerra AI, with its shared limits)' : ''}.
      </p>
    </div>
  )
}

/** Why the cloud can't be used yet, or null when it can. */
export function cloudBlocker(status: CoderStatus, github: ReturnType<typeof useGithubStatus>['status'], access: Settings['coderGithub'] | undefined): string | null {
  if (!status.git) return 'The project needs to be a git repository on GitHub.'
  if (!github) return 'Checking GitHub…'
  if (!github.source) return 'Connect GitHub first, in Settings, under Connections.'
  if (!github.repo) return 'This project’s git remote isn’t on GitHub. Push it there first.'
  if (access !== 'write') return 'Let Terra Code look and act on GitHub, in Settings, under Connections.'
  return null
}

export interface SessionPanelProps {
  /** The session on screen, to ask what fills its model's memory. */
  sessionId: string
  status: CoderStatus
  worktree: CoderWorktree | null
  mode: CoderMode
  onMode: (mode: CoderMode) => void
  model: ModelPick | null
  onModel: (model: ModelPick | null) => void
  modelName: string
  providerName: string | null
  effort: CoderEffort | null
  onEffort: (effort: CoderEffort | null) => void
  prefs: Settings | null
  onPrefs: (patch: Partial<Settings>) => void
  state: CodeState
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  /** A setting to open when the Settings tab is asked for by name, such as /mcp. */
  settingsFocus: string | null
  onSetupChanged: () => void
  onClose: () => void
  onOpenFolder: () => void
  /** Opens the review, on one file if it's given. */
  onReview: (path?: string) => void
  onCommit: () => void
  onCompact: () => void
  onStopJob: (id: number) => void
  /** The person changed the checklist. */
  onTodo: (items: CoderTodo[]) => void
  /** Hands the open steps to helpers working side by side. */
  onParallel: () => void
  where: CodeWhere
  onWhere: (where: CodeWhere) => void
  /** Open a pull request when a cloud run is done. */
  cloudPr: boolean
  onCloudPr: (pr: boolean) => void
  /** The Settings tab, open at one setting. */
  onOpenSettings: (focus: string) => void
  /** Opens a changed file in the person's editor. */
  onOpenFile: (path: string) => void
  /** Attaches a project file to the message being written. */
  onAttach: (path: string) => void
  /** Files sent with every message, and pinning or unpinning one. */
  pins: string[]
  onPin: (path: string) => void
}

/** Beside the conversation: where it's working, how full its memory is, and what it's doing. */
export function SessionPanel(props: SessionPanelProps) {
  const { sessionId, status, worktree, mode, onMode, model, onModel, modelName, providerName, effort, onEffort, prefs, onPrefs, state, tab, onTab, settingsFocus, onSetupChanged, onClose, onOpenFolder, onReview, onCommit, onCompact, onStopJob, onTodo, onParallel, where, onWhere, cloudPr, onCloudPr, onOpenSettings, onOpenFile, onAttach, pins, onPin } = props
  const github = useGithubStatus()
  const blocker = cloudBlocker(status, github.status, prefs?.coderGithub)
  const { context, todo, agents, jobs, items, working, runStartedAt, lastRunMs } = state
  // A moved file once, as everywhere else that counts them.
  const changes = changedFiles(state.changes)
  const [showAllAgents, setShowAllAgents] = useState(false)
  // What fills the model's memory, part by part, asked again as the session moves on.
  const [parts, setParts] = useState<CoderContextBreakdown | null>(null)
  const usedNow = context?.used ?? 0
  useEffect(() => {
    if (tab !== 'session' || !context) return setParts(null)
    let stale = false
    void api()
      .invoke('coder:context', sessionId, mode)
      .then(
        (breakdown) => !stale && setParts(breakdown),
        () => !stale && setParts(null)
      )
    return () => {
      stale = true
    }
  }, [sessionId, mode, tab, usedNow, working, !!context])
  const [open, setOpen] = useState<string | null>(null)
  const toggle = (name: string) => setOpen((current) => (current === name ? null : name))
  const showReasoning = prefs?.coderShowReasoning ?? true
  const sandboxValue = prefs?.coderSandbox ?? 'off'
  const sandbox = sandboxLabel(sandboxValue, status.sandboxAvailable, !!status.devContainer)
  const runMs = useElapsed(runStartedAt)
  const stats = sessionStats(items)
  const added = changes.reduce((sum, file) => sum + file.added, 0)
  const removed = changes.reduce((sum, file) => sum + file.removed, 0)
  const running = jobs.filter((job) => job.running)
  const effortLabel = effort ? (CODER_EFFORTS.find((option) => option.id === effort)?.label ?? effort) : 'Auto'
  const modeLabel = MODES.find((option) => option.id === mode)?.label ?? mode
  const folder = status.folder ? status.folder.split(/[\\/]/).filter(Boolean).at(-1) : null
  const shownAgents = showAllAgents ? agents : agents.slice(-5)
  return (
    <aside aria-label="Session" className="flex h-full w-full flex-col bg-sidebar">
      {/* Geist Mono is wide, and the panel isn't. */}
      <div className="flex shrink-0 items-center gap-2 pt-3 pr-3 pb-2 pl-4 in-data-[font=mono]:gap-1">
        <div role="tablist" aria-label="Session panel" className="sc-seg sc-seg--sm in-data-[font=mono]:gap-0">
          {(['session', 'files', 'settings'] as const).map((name) => (
            <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => onTab(name)} className="px-2.5! in-data-[font=mono]:px-1!">
              {name === 'session' ? 'Session' : name === 'files' ? 'Files' : 'Settings'}
            </button>
          ))}
        </div>
        {working && (
          <span title={`Working for ${shortDuration(runMs)}`} className="flex min-w-0">
            <Spinner />
          </span>
        )}
        <IconButton label="Hide the session panel" className="-mr-1 ml-auto" onClick={onClose}>
          <PanelRightClose size={18} />
        </IconButton>
      </div>
      <div className="sc-scroll-quiet relative min-h-0 flex-1 overflow-y-auto pb-6">
        {tab === 'files' && status.folder ? (
          <FilesTab sessionId={sessionId} changes={changes} pins={pins} onPin={onPin} onAttach={onAttach} onOpenFile={onOpenFile} />
        ) : tab === 'settings' ? (
          <SettingsTab prefs={prefs} onPrefs={onPrefs} mode={mode} onMode={onMode} effort={effort} onEffort={onEffort} sandboxAvailable={status.sandboxAvailable} devContainer={!!status.devContainer} focus={settingsFocus} onSetupChanged={onSetupChanged} github={github} />
        ) : (
          <>
          <Section title="Environment">
            <div className="flex flex-col">
              <Row icon={Folder} label={folder ?? 'No folder chosen'} title={status.folder ?? undefined} onClick={status.folder ? onOpenFolder : undefined} />
              <SettingRow icon={where === 'cloud' ? Cloud : where === 'server' ? Server : Monitor} label="Runs on" value={where === 'server' && prefs?.coderServer ? prefs.coderServer : WHERE_LABEL[where]} open={open === 'where'} onToggle={() => (toggle('where'), github.reload())}>
                <Choices<CodeWhere>
                  label="Runs on"
                  value={where}
                  onChange={onWhere}
                  options={[
                    { id: 'local', label: 'This computer', hint: 'Works in your folder, asking as it goes' },
                    { id: 'cloud', label: 'GitHub Actions', hint: 'From GitHub’s copy of the branch. Carries on with this computer off, and pushes to a branch of its own', disabled: blocker !== null && where !== 'cloud' },
                    { id: 'server', label: 'Your server', hint: 'A computer of yours, over SSH. Carries on with this one off' }
                  ]}
                />
                {where === 'server' && <ServerSetup prefs={prefs} onPrefs={onPrefs} cloudPr={cloudPr} onCloudPr={onCloudPr} hosted={status.hosted && !model} />}
                {blocker && where !== 'server' && (
                  <p className="text-sm">
                    {blocker}{' '}
                    {!blocker.startsWith('Checking') && (
                      <button type="button" onClick={() => onOpenSettings('github')} className="sc-link">
                        Open settings
                      </button>
                    )}
                  </p>
                )}
                {where === 'cloud' && <SwitchRow label="Open a pull request" hint="When it’s done, if anything changed" checked={cloudPr} onChange={onCloudPr} />}
                {where === 'cloud' && <p className={NOTE}>Every step is allowed there, as GitHub’s machine is thrown away after. It uses this session’s model{status.hosted && !model ? ' (scTerra AI, with its shared limits)' : ''} and your Actions minutes.</p>}
              </SettingRow>
              {(worktree || status.branch) && <Row icon={GitBranch} label={<span className="font-mono text-xs">{worktree?.branch ?? status.branch}</span>} value={worktree ? 'Separate copy' : undefined} />}
              <SettingRow icon={Shield} label="Permissions" value={modeLabel} open={open === 'mode'} onToggle={() => toggle('mode')}>
                <ModeChoices mode={mode} onMode={onMode} />
              </SettingRow>
              <SettingRow icon={Layers} label="Sandbox" value={sandbox} open={open === 'sandbox'} onToggle={() => toggle('sandbox')}>
                <SandboxChoices value={sandboxValue} available={status.sandboxAvailable} container={!!status.devContainer} onChange={(coderSandbox) => onPrefs({ coderSandbox })} />
              </SettingRow>
            </div>
          </Section>

          <Section title="Model">
            <div className="flex flex-col">
              <SettingRow icon={Cpu} label={modelName} value={model ? model.providerName : (providerName ?? undefined)} open={open === 'model'} onToggle={() => toggle('model')}>
                <ModelChoices model={model} onModel={onModel} />
              </SettingRow>
              <SettingRow icon={Brain} label="Thinking" value={effortLabel} open={open === 'effort'} onToggle={() => toggle('effort')}>
                <EffortChoices effort={effort} onEffort={onEffort} />
                {prefs && <SwitchRow label="Show reasoning" hint="Folded above each step" checked={showReasoning} onChange={(coderShowReasoning) => onPrefs({ coderShowReasoning })} />}
              </SettingRow>
            </div>
          </Section>

          {/* What follows fills in as it works; before that, one line says so instead of empty sections. */}
          {!context && changes.length === 0 && stats.tools === 0 && <p className={cx(NOTE, 'px-4 pt-3')}>Memory, changes and activity show here as Terra Code works.</p>}

          {context && (() => {
            // How full, out of what, and what it's full of.
            const used = parts?.used ?? context.used
            const limit = parts?.limit ?? context.limit
            const full = Math.min(1, used / Math.max(1, limit))
            const shown = Math.round(full * 100)
            const width = (tokens: number) => `${Math.max(0, Math.min(100, (tokens / Math.max(1, limit)) * 100))}%`
            return (
              <Section title="Context">
                <div className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className={cx('font-medium tabular-nums', full > 0.8 && 'text-danger')}>{shown}% used</span>
                    <span className="text-ink-2 tabular-nums">
                      {shortTokens(used)} / {shortTokens(limit)}
                    </span>
                  </div>
                  <div role="meter" aria-label="Memory used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown} className="flex h-2 overflow-hidden rounded-xs bg-track">
                    {parts ? parts.parts.map((part, index) => <span key={part.label} className={CONTEXT_SHADES[index % CONTEXT_SHADES.length]} style={{ width: width(part.tokens) }} />) : used > 0 && <span className={full > 0.8 ? 'bg-danger' : 'bg-accent'} style={{ width: width(used) }} />}
                  </div>
                  {parts && (
                    <ul aria-label="What fills it" className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-x-2 gap-y-1 text-xs">
                      {parts.parts
                        .filter((part) => part.tokens > 0)
                        .map((part) => {
                          const index = parts.parts.indexOf(part)
                          return (
                            <li key={part.label} className="contents">
                              <span aria-hidden className={cx('size-2.5 rounded-xs', CONTEXT_SHADES[index % CONTEXT_SHADES.length])} />
                              <span className="truncate">{part.label}</span>
                              <span className="text-right text-ink-2 tabular-nums">{shortTokens(part.tokens)}</span>
                              <span className="w-11 text-right text-ink-2 tabular-nums">{((part.tokens / Math.max(1, limit)) * 100).toFixed(1)}%</span>
                            </li>
                          )
                        })}
                    </ul>
                  )}
                  <p className={cx(NOTE, 'tabular-nums')}>
                    {shortTokens(context.inputTokens)} in · {shortTokens(context.outputTokens)} out this session
                  </p>
                  {full >= 0.25 && (
                    <Button size="sm" className="self-start" disabled={working} onClick={onCompact}>
                      Compact now
                    </Button>
                  )}
                  {full > 0.8 && <p className={NOTE}>Nearly full. Older steps get summarised soon.</p>}
                </div>
                {(prefs?.coderBudget ?? 0) > 0 && (
                  <div className="flex flex-col gap-1.5 pt-1.5">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-medium">Budget</span>
                      <span className="text-ink-2 tabular-nums">
                        {shortTokens(context.inputTokens + context.outputTokens)} of {shortTokens(prefs!.coderBudget)}
                      </span>
                    </div>
                    <div role="meter" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, (context.inputTokens + context.outputTokens) / prefs!.coderBudget) * 100)} className="h-2 overflow-hidden rounded-xs bg-track">
                      <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.min(100, ((context.inputTokens + context.outputTokens) / prefs!.coderBudget) * 100)}%` }} />
                    </div>
                  </div>
                )}
              </Section>
            )
          })()}

          {todo.length > 0 && (
            <Section title="Checklist" aside={`${todo.filter((item) => item.done).length} of ${todo.length}`}>
              <ChecklistItems items={todo} working={working} onChange={onTodo} onParallel={onParallel} />
            </Section>
          )}

          {agents.length > 0 && (
            <Section
              title="Agents"
              aside={
                agents.length > 5 ? (
                  <button type="button" onClick={() => setShowAllAgents(!showAllAgents)} className="sc-link">
                    {showAllAgents ? 'Latest' : `All ${agents.length}`}
                  </button>
                ) : (
                  `${agents.filter((run) => run.state === 'running').length} working`
                )
              }
            >
              <ul className="flex flex-col gap-2">
                {shownAgents.map((run) => (
                  <AgentRow key={run.id} run={run} />
                ))}
              </ul>
            </Section>
          )}

          {running.length > 0 && (
            <Section title="Background" aside={`${running.length} running`}>
              <ul className="flex flex-col">
                {running.map((job) => (
                  <li key={job.id} className="flex min-h-9 min-w-0 items-center gap-2 text-sm">
                    <Spinner label="Running" />
                    <code title={job.command} className="min-w-0 flex-1 truncate font-mono text-xs">
                      {job.command}
                    </code>
                    <IconButton size="sm" label={`Stop ${job.command}`} onClick={() => onStopJob(job.id)}>
                      <Square size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {changes.length > 0 && (
            <Section
              title="Changes"
              aside={
                <>
                  {changes.length} {changes.length === 1 ? 'file' : 'files'} <LineCounts added={added} removed={removed} />
                </>
              }
            >
              <ul className="-mx-2.5 flex flex-col">
                {changes.slice(0, 12).map((file) => (
                  <li key={file.path} className="group relative flex min-w-0 items-center">
                    <button type="button" onClick={() => onReview(file.path)} className={cx(LINE_BUTTON, 'flex-1')}>
                      <ChangeIcon file={file} />
                      <ChangePath file={file} />
                      <LineCounts added={file.added} removed={file.removed} />
                    </button>
                    {file.status !== 'deleted' && (
                      <span className={cx(ROW_BUTTONS, 'absolute right-1 rounded-sm bg-soft')}>
                        <IconButton size="sm" label={`Open ${file.path.split('/').at(-1)} in your editor`} onClick={() => onOpenFile(file.path)}>
                          <SquareArrowOutUpRight size={14} />
                        </IconButton>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {changes.length > 12 && <p className={NOTE}>And {changes.length - 12} more</p>}
              <div className="flex gap-2 pt-1">
                {(status.git || worktree) && (
                  <Button variant="primary" size="sm" disabled={working} onClick={onCommit}>
                    Commit
                  </Button>
                )}
                <Button size="sm" onClick={() => onReview()}>
                  Review
                </Button>
              </div>
            </Section>
          )}

          {stats.tools > 0 && (
            <Section title="Activity" aside={lastRunMs !== null && !working ? `Last run ${lastRunMs < 1000 ? 'under 1 s' : shortDuration(lastRunMs)}` : undefined}>
              <p className={NOTE}>
                {[counted(stats.messages, 'message'), counted(stats.tools, 'step'), counted(stats.commands, 'command'), counted(stats.reads, 'look', 'looks'), counted(stats.edits, 'edit'), counted(stats.failed, 'failed', 'failed')].filter(Boolean).join(' · ')}
              </p>
            </Section>
          )}
          </>
        )}
      </div>
    </aside>
  )
}
