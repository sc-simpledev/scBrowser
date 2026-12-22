import { CircleDot, GitFork, Lock, Search, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Checkbox, cx, IconButton, Spinner } from '@scbrowser/ui'
import { CODER_INIT_TASK, MCP_DIRECTORY, type CoderIssue, type CoderProjectSetup, type GithubRepo } from '@scbrowser/shared'
import { api } from '../api'
import { ASK_LINE, ASK_LINE_TEXT, CHAT_CARD } from '../../shared/chatLook'
import { NOTE, PROBLEM } from './codeLook'

const cleanError = (message: string) => message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** "3 days ago", for when a repository was last pushed to. */
function ago(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  if (!Number.isFinite(days)) return ''
  if (days < 1) return 'today'
  if (days < 2) return 'yesterday'
  if (days < 30) return `${days} days ago`
  const months = Math.floor(days / 30)
  return months < 12 ? `${months} ${months === 1 ? 'month' : 'months'} ago` : `${Math.floor(months / 12)} y ago`
}

/** The search at the top of a list to pick from, with the way out of it at its end. */
function Finder({ label, value, onChange, onClose }: { label: string; value: string; onChange: (value: string) => void; onClose: () => void }) {
  return (
    <div className={cx(ASK_LINE, 'shrink-0 gap-2.5 pr-1.5')}>
      <Search aria-hidden size={16} className="shrink-0 text-ink-nav" />
      <input autoFocus value={value} aria-label={label} placeholder={label} onChange={(event) => onChange(event.target.value)} className={ASK_LINE_TEXT} />
      <IconButton size="sm" label="Close" onClick={onClose}>
        <X size={16} />
      </IconButton>
    </div>
  )
}

/** A row of such a list. */
const PICK = 'flex w-full min-w-0 items-center gap-3 rounded-md px-2.5 py-1.5 text-left transition-colors enabled:hover:bg-hover disabled:opacity-60'

/** Picks one of the person's GitHub repositories and clones it, without a terminal. */
export function CloneCard({ onCloned, onClose, onConnect }: { onCloned: (folder: string) => void; onClose: () => void; onConnect: () => void }) {
  return (
    <RepoPicker
      label="Clone from GitHub"
      working="Cloning"
      onClose={onClose}
      onConnect={onConnect}
      onPick={(repo) =>
        api()
          .invoke('coder:clone', repo.fullName)
          .then((folder) => {
            if (folder) onCloned(folder)
          })
      }
    />
  )
}

/** A searchable list of the person's GitHub repositories; picking one runs `onPick`. */
export function RepoPicker({ label, working, onPick, onClose, onConnect, compact }: { label: string; working: string; onPick: (repo: GithubRepo) => Promise<unknown>; onClose: () => void; onConnect?: () => void; compact?: boolean }) {
  const [query, setQuery] = useState('')
  const [repos, setRepos] = useState<GithubRepo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  useEffect(() => {
    // GitHub can answer an earlier search after a later one, which mustn't replace its results.
    let stale = false
    const timer = setTimeout(
      () =>
        void api()
          .invoke('coder:github-repos', query)
          .then(
            (found) => {
              if (stale) return
              setRepos(found)
              setError(null)
            },
            (failure: Error) => !stale && setError(cleanError(failure.message))
          ),
      query ? 250 : 0
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])
  const pick = (repo: GithubRepo) => {
    setPicking(repo.fullName)
    setError(null)
    void onPick(repo)
      .catch((failure: Error) => setError(cleanError(failure.message)))
      .finally(() => setPicking(null))
  }
  const needsGithub = error !== null && /Connect GitHub/.test(error)
  return (
    <section aria-label={label} className="flex max-w-160 flex-col gap-2">
      <Finder label="Find a repository" value={query} onChange={setQuery} onClose={onClose} />
      {needsGithub ? (
        <div className="flex flex-col items-start gap-3 pt-1">
          GitHub isn’t connected yet.
          {onConnect && (
            <Button size="sm" onClick={onConnect}>
              Connect GitHub
            </Button>
          )}
        </div>
      ) : (
        <ul aria-label="Repositories" className={cx('sc-scroll-quiet flex flex-col overflow-y-auto', compact ? 'max-h-60' : 'max-h-80')}>
          {repos === null && !error && (
            <li className={cx(NOTE, 'flex items-center gap-2 px-2.5 py-2')}>
              <Spinner /> Finding your repositories…
            </li>
          )}
          {repos?.length === 0 && <li className={cx(NOTE, 'px-2.5 py-2')}>Nothing matches.</li>}
          {repos?.map((repo) => (
            <li key={repo.fullName}>
              <button type="button" disabled={picking !== null} onClick={() => pick(repo)} title={repo.fullName} className={PICK}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={cx('flex min-w-0 items-center gap-1.5 font-medium', compact && 'text-sm')}>
                    <span className="truncate">{repo.fullName}</span>
                    {repo.private && <Lock aria-label="Private" size={14} className="shrink-0 text-ink-2" />}
                  </span>
                  {repo.description && <span className="truncate text-sm text-ink-2">{repo.description}</span>}
                </span>
                {picking === repo.fullName ? <Spinner label={working} /> : <span className="shrink-0 text-sm text-ink-2">{ago(repo.pushedAt)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && !needsGithub && <p className={PROBLEM}>{error}</p>}
    </section>
  )
}

const DISMISSED_KEY = 'terra-code:setup-dismissed'
const dismissed = (folder: string) => {
  try {
    return (JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]).includes(folder)
  } catch {
    return false
  }
}
const dismiss = (folder: string) => {
  try {
    const list = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...list, folder].slice(-200)))
  } catch {
    // It comes back next time.
  }
}

/**
 * The first time a folder is opened: its stack, the commands it could run without asking, MCP
 * servers that fit it, and writing TERRA.md, all chosen on one card.
 */
export function SetupCard({ folder, onStart, onShown, aside }: { folder: string; onStart: (task: string, shown: string) => void; /** Told whether the card is on screen, so the starters can wait. */ onShown?: (shown: boolean) => void; /** A line at the foot of the card, such as GitHub's. */ aside?: ReactNode }) {
  const [setup, setSetup] = useState<CoderProjectSetup | null>(null)
  const [rules, setRules] = useState<string[]>([])
  const [servers, setServers] = useState<string[]>([])
  const [init, setInit] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHidden] = useState(() => dismissed(folder))
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setHidden(dismissed(folder))
    setLoaded(false)
    void api()
      .invoke('coder:project-setup')
      .then((found) => {
        setSetup(found)
        setRules(found?.rules ?? [])
        setServers(found?.mcp ?? [])
        setInit(!found?.instructions)
      }, () => setSetup(null))
      .finally(() => setLoaded(true))
  }, [folder])
  // Nothing to set up: the card would only be in the way.
  const showing = !hidden && !!setup && !(setup.rules.length === 0 && setup.mcp.length === 0 && setup.instructions)
  // Only once it's known, so the starters don't flash up and away while it loads.
  useEffect(() => {
    if (loaded || hidden) onShown?.(showing)
  }, [loaded, hidden, showing, onShown])
  if (!showing || !setup) return null
  const close = () => {
    dismiss(folder)
    setHidden(true)
  }
  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      if (rules.length) {
        const current = (await api().invoke('coder:setup')).rules
        await api().invoke('coder:set-rules', { allow: [...new Set([...current.allow, ...rules])], deny: current.deny })
      }
      for (const id of servers) {
        const entry = MCP_DIRECTORY.find((candidate) => candidate.id === id)
        if (!entry || entry.keys.length) continue
        await api().invoke('coder:mcp-save', entry.config.type === 'stdio' ? { name: entry.name, type: 'stdio', command: entry.config.command, args: entry.config.args, env: {}, enabled: true } : { name: entry.name, type: 'http', url: entry.config.url, headers: {}, enabled: true })
      }
      close()
      if (init && !setup.instructions) onStart(CODER_INIT_TASK, '/init')
    } catch (failure) {
      setError(cleanError(failure instanceof Error ? failure.message : 'It couldn’t be set up.'))
    } finally {
      setBusy(false)
    }
  }
  const toggle = (list: string[], value: string, set: (next: string[]) => void) => set(list.includes(value) ? list.filter((one) => one !== value) : [...list, value])
  const suggested = setup.mcp.map((id) => MCP_DIRECTORY.find((entry) => entry.id === id)).filter((entry) => !!entry && entry.keys.length === 0)
  return (
    <section aria-label="Set up this project" className={cx(CHAT_CARD, 'gap-4')}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3>Set up this project</h3>
          <p className={NOTE}>Each choice can be changed later in the session panel.{setup.stack.length > 0 && ` Found here: ${setup.stack.join(', ')}.`}</p>
        </div>
        <IconButton size="sm" label="Not now" className="-mt-0.5 -mr-1" onClick={close}>
          <X size={16} />
        </IconButton>
      </div>
      {setup.rules.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-sm font-medium">Run these without asking</legend>
          {setup.rules.map((rule) => (
            <Tick key={rule} on={rules.includes(rule)} onClick={() => toggle(rules, rule, setRules)}>
              <code className="font-mono text-xs leading-5.5">{rule}</code>
            </Tick>
          ))}
        </fieldset>
      )}
      {suggested.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-sm font-medium">Add MCP servers that fit</legend>
          {suggested.map((entry) => (
            <Tick key={entry!.id} on={servers.includes(entry!.id)} onClick={() => toggle(servers, entry!.id, setServers)}>
              <span className="font-medium">{entry!.name}</span> <span className="text-ink-2">{entry!.description}</span>
            </Tick>
          ))}
        </fieldset>
      )}
      {!setup.instructions && (
        <Tick on={init} onClick={() => setInit(!init)}>
          Look around first and write TERRA.md, the project’s notes for Terra Code
        </Tick>
      )}
      {error && <p className={PROBLEM}>{error}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void apply()}>
            {busy ? 'Setting up…' : 'Set up'}
          </Button>
          <Button size="sm" variant="ghost" onClick={close}>
            Not now
          </Button>
        </div>
        {aside && <div className="ml-auto min-w-0">{aside}</div>}
      </div>
    </section>
  )
}

function Tick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Checkbox checked={on} onChange={onClick}>
      {children}
    </Checkbox>
  )
}

export { GitFork as CloneIcon }

/**
 * The repository's open issues, to start a session from one: its words become the task, the branch
 * is named after it, and the pull request says it fixes it.
 */
export function IssuePicker({ session, onPick, onClose, onConnect }: { session: string; onPick: (issue: CoderIssue) => void; onClose: () => void; onConnect: () => void }) {
  const [issues, setIssues] = useState<CoderIssue[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    void api()
      .invoke('coder:github-issues', session)
      .then(setIssues, (failure: Error) => setError(cleanError(failure.message)))
  }, [session])
  const wanted = query.trim().toLowerCase()
  const shown = (issues ?? []).filter((issue) => !wanted || `${issue.number} ${issue.title} ${issue.labels.join(' ')}`.toLowerCase().includes(wanted))
  return (
    <section aria-label="Open issues" className="flex max-w-160 flex-col gap-2">
      <Finder label="Find an issue" value={query} onChange={setQuery} onClose={onClose} />
      {error ? (
        <div className="flex flex-col items-start gap-3 pt-1">
          <p>{error}</p>
          {/Connect GitHub/.test(error) && (
            <Button size="sm" onClick={onConnect}>
              Connect GitHub
            </Button>
          )}
        </div>
      ) : issues === null ? (
        <div className={cx(NOTE, 'flex items-center gap-2 px-2.5 py-2')}>
          <Spinner label="Loading" />
          Reading the open issues…
        </div>
      ) : shown.length === 0 ? (
        <p className={cx(NOTE, 'px-2.5 py-2')}>{issues.length === 0 ? 'No open issues.' : 'No issue matches that.'}</p>
      ) : (
        <ul aria-label="Issues" className="sc-scroll-quiet flex max-h-80 flex-col overflow-y-auto">
          {shown.map((issue) => (
            <li key={issue.number}>
              <button type="button" onClick={() => onPick(issue)} className={cx(PICK, 'items-start!')}>
                <CircleDot aria-hidden size={16} className="mt-1 shrink-0 text-ink-nav" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">{issue.title}</span>
                  <span className="text-sm text-ink-2 tabular-nums">
                    #{issue.number}
                    {issue.author && ` by ${issue.author}`}
                    {issue.labels.length > 0 && ` · ${issue.labels.join(', ')}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** What Terra Code is asked to do for an issue. */
export const issueTask = (issue: CoderIssue) =>
  `Work on GitHub issue #${issue.number}: ${issue.title}\n\n${issue.body || '(No description.)'}\n\n${issue.url}\n\nMake a branch named after the issue (issue-${issue.number}-…) before changing anything, fix it, check your work, and say what you changed. Mention "Fixes #${issue.number}" for the pull request.`
