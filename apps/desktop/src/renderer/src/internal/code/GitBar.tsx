import { ArrowDown, ArrowUp, ArrowUpDown, CircleAlert, ExternalLink, GitBranch, GitBranchPlus, GitMerge, GitPullRequest, GitPullRequestArrow, GitCommitHorizontal, ArrowLeft, MessageSquareText, RefreshCw, Sparkles, Undo2, UploadCloud, X, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Checkbox, cx, IconButton, Input, Menu, MenuItem, MenuLabel, MenuSeparator, Select, Spinner, Textarea } from '@scbrowser/ui'
import type { CoderCommit, CoderGitState, CoderMergeMethod, CoderPullRequest } from '@scbrowser/shared'
import { api } from '../api'
import { CHAT_CARD } from '../../shared/chatLook'
import { Choice, ChoiceList } from '../../shared/ChoiceList'
import { BAR_BUTTON, NOTE, PROBLEM } from './codeLook'

const cleanError = (message: string) => message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** What the git menu and its cards can do. */
export type GitAction = 'push' | 'pull' | 'sync' | 'pr' | 'merge-pr' | 'new-branch' | 'merge-branch' | 'resolve' | 'abort' | 'refresh' | 'publish' | `switch:${string}` | `explain:${string}` | `revert:${string}`

/**
 * Where the session's git stands, kept fresh: read when it opens, when `tick` changes (a run ended,
 * something was committed), and every minute while a pull request's checks are still running.
 */
export function useGitState(session: string, enabled: boolean, tick: unknown): { git: CoderGitState | null; refresh: (withPr?: boolean) => Promise<CoderGitState | null> } {
  const [git, setGit] = useState<CoderGitState | null>(null)
  const latest = useRef(0)
  const refresh = useCallback(
    async (withPr = true) => {
      if (!enabled) {
        setGit(null)
        return null
      }
      const asked = ++latest.current
      const next = await api()
        .invoke('coder:git-state', session, withPr)
        .catch(() => null)
      if (asked === latest.current) setGit((current) => (next && !withPr && current ? { ...next, pr: current.pr, github: current.github } : next))
      return next
    },
    [session, enabled]
  )
  useEffect(() => {
    // Quick first, so the branch shows at once; then again with GitHub's side.
    void refresh(false).then(() => refresh(true))
  }, [refresh, tick])
  const pending = git?.pr?.state === 'open' && git.pr.checks === 'pending'
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => void refresh(true), 60_000)
    return () => clearInterval(timer)
  }, [pending, refresh])
  return { git, refresh }
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

export function checksLabel(pr: CoderPullRequest): string {
  if (pr.state === 'merged') return 'merged'
  if (pr.state === 'closed') return 'closed'
  if (pr.draft) return 'draft'
  return pr.checks === 'passing' ? 'checks passed' : pr.checks === 'failing' ? 'checks failing' : pr.checks === 'pending' ? 'checks running' : 'open'
}

function Row({ icon: Icon, label, hint, disabled, danger, current, onClick }: { icon: LucideIcon; label: string; hint?: string; disabled?: boolean; danger?: boolean; current?: boolean; onClick: () => void }) {
  return <MenuItem icon={<Icon size={16} />} label={label} hint={hint} disabled={disabled} danger={danger} checked={current} onClick={current ? () => undefined : onClick} />
}

/**
 * The branch in Terra Code's bar, as a button: how far it is ahead of and behind GitHub, its pull
 * request, and a menu to push, pull, open or merge a pull request, and switch or make branches.
 */
/** "3 days ago", short, for a commit in the menu. */
function since(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (minutes < 60) return `${minutes} min`
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h`
  return `${Math.round(minutes / (60 * 24))} d`
}

export function GitMenu({ session, git, busy, working, onAction }: { session: string; git: CoderGitState; busy: boolean; working: boolean; onAction: (action: GitAction) => void }) {
  const [open, setOpen] = useState(false)
  const [commits, setCommits] = useState<CoderCommit[]>([])
  const [commit, setCommit] = useState<CoderCommit | null>(null)
  // The branch's last commits, read each time the menu opens.
  useEffect(() => {
    if (!open) return setCommit(null)
    void api().invoke('coder:git-log', session).then(setCommits, () => setCommits([]))
  }, [open, session])
  const act = (action: GitAction) => {
    setOpen(false)
    onAction(action)
  }
  const onBase = !!git.branch && git.branch === git.defaultBranch
  const pr = git.pr
  const stopped = busy || working
  const name = git.branch ?? 'no branch'
  return (
    <Menu
      label="Git"
      className="min-w-0 shrink"
      open={open}
      onOpenChange={setOpen}
      trigger={(props) => (
        <button
          type="button"
          aria-label={`Branch ${name}${git.ahead ? `, ${plural(git.ahead, 'commit')} to push` : ''}${git.behind ? `, ${plural(git.behind, 'commit')} to pull` : ''}. Git menu`}
          title="Push, pull, pull requests and branches"
          {...props}
          onClick={() => {
            if (!open) onAction('refresh')
            props.onClick()
          }}
          className={cx(BAR_BUTTON, 'max-w-[min(16rem,22cqw)]! font-mono text-xs')}
        >
          {busy ? <Spinner label="Working" /> : <GitBranch aria-hidden size={14} className="shrink-0" />}
          <span className="truncate">{name}</span>
          {git.ahead > 0 && (
            <span className="flex shrink-0 items-center font-semibold text-accent-ink">
              <ArrowUp aria-hidden size={14} />
              {git.ahead}
            </span>
          )}
          {git.behind > 0 && (
            <span className="flex shrink-0 items-center font-semibold text-ink">
              <ArrowDown aria-hidden size={14} />
              {git.behind}
            </span>
          )}
          {git.conflicts.length > 0 && <CircleAlert aria-hidden size={14} className="shrink-0 text-danger" />}
          {pr && pr.state === 'open' && <PrMark pr={pr} />}
        </button>
      )}
    >
      {() =>
        commit ? (
          <>
            <MenuItem icon={<ArrowLeft size={16} />} label="Back" onClick={() => setCommit(null)} />
            <MenuSeparator />
            <MenuLabel>
              <span className="font-mono">{commit.sha.slice(0, 7)}</span> · {commit.author} · {since(commit.when)} ago
            </MenuLabel>
            <p className="px-2.5 pb-2 text-sm [overflow-wrap:anywhere]">{commit.subject}</p>
            <MenuItem icon={<MessageSquareText size={16} />} label="Explain this commit" hint="Terra Code reads it and says what it did" disabled={working} onClick={() => act(`explain:${commit.sha}`)} />
            <MenuItem icon={<Undo2 size={16} />} label="Revert it" hint="A new commit that undoes it, asking before it runs git" disabled={working || !!git.midway} onClick={() => act(`revert:${commit.sha}`)} />
          </>
        ) : (
        <>
          {git.midway && (
            <>
              <p className="px-2.5 pt-1.5 pb-2 text-sm text-danger">
                {git.midway === 'rebase' ? 'A rebase' : 'A merge'} stopped{git.conflicts.length ? ` with conflicts in ${plural(git.conflicts.length, 'file')}` : ''}.
              </p>
              {git.conflicts.length > 0 && <Row icon={Sparkles} label="Resolve the conflicts with Terra Code" disabled={working} onClick={() => act('resolve')} />}
              <Row icon={Undo2} label={`Give up the ${git.midway}`} hint="Back to how things were before it" danger disabled={stopped} onClick={() => act('abort')} />
              <MenuSeparator />
            </>
          )}
          {git.remote && !git.midway && (
            <>
              {git.behind > 0 && git.ahead > 0 ? (
                <Row icon={ArrowUpDown} label="Sync with GitHub" hint={`Pull ${plural(git.behind, 'commit')}, then push ${git.ahead}`} disabled={stopped} onClick={() => act('sync')} />
              ) : git.behind > 0 ? (
                <Row icon={ArrowDown} label={`Pull ${plural(git.behind, 'commit')}`} disabled={stopped} onClick={() => act('pull')} />
              ) : (
                <Row icon={ArrowUp} label={git.upstream ? (git.ahead > 0 ? `Push ${plural(git.ahead, 'commit')}` : 'Push') : `Push ${git.branch ?? 'this branch'} to GitHub`} hint={git.upstream ? (git.ahead === 0 ? 'Nothing new to push' : undefined) : 'For the first time'} disabled={stopped || !git.branch || (!!git.upstream && git.ahead === 0)} onClick={() => act('push')} />
              )}
              {git.behind === 0 && <Row icon={RefreshCw} label="Pull" hint="Get any new commits from GitHub" disabled={stopped} onClick={() => act('pull')} />}
            </>
          )}
          {git.repo && !git.midway && (
            <>
              {git.remote && <MenuSeparator />}
              {pr && pr.state === 'open' ? (
                <>
                  <Row icon={ExternalLink} label={`Pull request #${pr.number}`} hint={`${pr.title} · ${checksLabel(pr)}`} onClick={() => (setOpen(false), void api().invoke('browser:open', pr.url))} />
                  <Row icon={GitMerge} label={`Merge #${pr.number} into ${pr.base}`} hint={pr.checks === 'failing' ? 'Its checks are failing' : pr.mergeable === false ? 'It has conflicts with the base' : 'On GitHub, then tidy up here'} disabled={stopped} onClick={() => act('merge-pr')} />
                </>
              ) : (
                <Row
                  icon={GitPullRequestArrow}
                  label="Create a pull request…"
                  hint={!git.github ? 'Connect GitHub in Terra Code settings first' : onBase ? `You’re on ${git.branch}: it makes a branch first` : `From ${git.branch ?? 'this branch'} into ${git.defaultBranch ?? 'the default branch'}`}
                  disabled={stopped || !git.github || !git.branch}
                  onClick={() => act('pr')}
                />
              )}
              {pr && pr.state !== 'open' && <Row icon={ExternalLink} label={`#${pr.number} is ${pr.state}`} hint={pr.title} onClick={() => (setOpen(false), void api().invoke('browser:open', pr.url))} />}
            </>
          )}
          {/* The midway section ends in a line of its own, and nothing may come before the branches. */}
          {!git.midway && (git.remote || git.repo) && <MenuSeparator />}
          <MenuLabel>Branches</MenuLabel>
          <div tabIndex={-1} className="sc-scroll-quiet flex max-h-44 shrink-0 flex-col overflow-y-auto">
            {git.branches.map((branch) => (
              <Row key={branch} icon={GitBranch} label={branch} current={branch === git.branch} disabled={stopped || !!git.midway} onClick={() => act(`switch:${branch}`)} />
            ))}
          </div>
          <Row icon={GitBranchPlus} label="New branch…" hint="Your changes come along" disabled={stopped || !!git.midway} onClick={() => act('new-branch')} />
          <Row icon={GitMerge} label={`Merge a branch into ${git.branch ?? 'this one'}…`} disabled={stopped || !!git.midway || git.branches.length < 2} onClick={() => act('merge-branch')} />
          {!git.remote && !git.midway && (
            <>
              <MenuSeparator />
              <Row icon={UploadCloud} label="Publish to GitHub…" hint="Make a repository for this project and push it" disabled={stopped} onClick={() => act('publish')} />
            </>
          )}
          {commits.length > 0 && (
            <>
              <MenuSeparator />
              <MenuLabel>Recent commits</MenuLabel>
              <div tabIndex={-1} className="sc-scroll-quiet flex max-h-44 shrink-0 flex-col overflow-y-auto">
                {commits.slice(0, 10).map((entry) => (
                  <MenuItem key={entry.sha} icon={<GitCommitHorizontal size={16} />} label={entry.subject} hint={`${entry.sha.slice(0, 7)} · ${since(entry.when)} ago`} onClick={() => setCommit(entry)} />
                ))}
              </div>
            </>
          )}
        </>
        )
      }
    </Menu>
  )
}

function PrMark({ pr }: { pr: CoderPullRequest }) {
  const colour = pr.checks === 'failing' ? 'text-danger' : pr.checks === 'passing' ? 'text-success' : 'text-ink-2'
  return (
    <span title={`#${pr.number}: ${checksLabel(pr)}`} className={cx('flex shrink-0 items-center gap-1', colour)}>
      <GitPullRequest aria-hidden size={14} />#{pr.number}
    </span>
  )
}

/** The note shown above the box while a merge or pull has stopped on conflicts. */
export function ConflictBar({ git, working, onResolve, onAbort }: { git: CoderGitState; working: boolean; onResolve: () => void; onAbort: () => void }) {
  if (!git.midway) return null
  return (
    <section aria-label="Merge conflicts" className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft px-4 py-2.5 text-sm">
      <CircleAlert aria-hidden size={16} className="shrink-0 text-danger" />
      <span className="min-w-60 flex-1 text-danger [overflow-wrap:anywhere]">
        {git.midway === 'rebase' ? 'A rebase' : 'A merge'} stopped{git.conflicts.length ? ` on conflicts in ${git.conflicts.length === 1 ? git.conflicts[0] : plural(git.conflicts.length, 'file')}` : ''}.
      </span>
      <span className="flex items-center gap-1">
        {git.conflicts.length > 0 && (
          <Button size="sm" variant="primary" disabled={working} onClick={onResolve}>
            Resolve with Terra Code
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={working} onClick={onAbort}>
          Give up
        </Button>
      </span>
    </section>
  )
}

function CardShell({ title, children, onCancel }: { title: string; children: ReactNode; onCancel: () => void }) {
  return (
    <section aria-label={title} className={CHAT_CARD}>
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 [overflow-wrap:anywhere]">{title}</h3>
        <IconButton size="sm" label="Close" onClick={onCancel} className="-mt-0.5 -mr-1">
          <X size={16} />
        </IconButton>
      </div>
      {children}
    </section>
  )
}


/** A branch name from a few words, as people would write one. */
export const branchFromWords = (words: string) =>
  words
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)

/** Opens a pull request: the quick model writes the title and description from the commits, and the person checks them. */
export function PullRequestCard({ session, git, onDone, onCancel }: { session: string; git: CoderGitState; onDone: (note: string, pr: CoderPullRequest) => void; onCancel: () => void }) {
  const onBase = !!git.branch && git.branch === git.defaultBranch
  const [base, setBase] = useState(git.defaultBranch ?? 'main')
  const [branch, setBranch] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [draft, setDraft] = useState(false)
  const [writing, setWriting] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The branch made for this, so trying again after a failure doesn't try to make it twice. */
  const made = useRef<string | null>(null)
  useEffect(() => {
    setWriting(true)
    void api()
      .invoke('coder:pr-draft', session, base)
      .then(
        (written) => {
          setTitle((current) => current || written.title)
          setBody((current) => current || written.body)
          if (onBase) setBranch((current) => current || branchFromWords(written.title))
        },
        () => undefined
      )
      .finally(() => setWriting(false))
    // Written once for the base it opened with; changing the base keeps what's been written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      if (onBase && made.current !== branch.trim()) {
        await api().invoke('coder:git-switch', session, branch, true)
        made.current = branch.trim()
      }
      const pr = await api().invoke('coder:pr-create', session, { title, body, base, draft })
      onDone(`Opened pull request #${pr.number}: ${pr.title}`, pr)
    } catch (failure) {
      setError(cleanError((failure as Error).message))
      setBusy(false)
    }
  }
  const bases = [...new Set([git.defaultBranch, ...git.branches].filter((name): name is string => !!name && name !== git.branch))]
  return (
    <CardShell title="Create a pull request" onCancel={onCancel}>
      {onBase && (
        <label className="flex flex-col">
          <span className="sc-label">You’re on {git.branch}, so the work goes on a new branch first</span>
          <Input aria-label="New branch name" value={branch} placeholder="feature/short-name" onChange={(e) => setBranch(e.target.value)} className="font-mono text-xs" />
        </label>
      )}
      <Input aria-label="Pull request title" value={title} placeholder={writing ? 'Writing a title…' : 'What it does'} onChange={(e) => setTitle(e.target.value)} className="font-medium" />
      <Textarea aria-label="Pull request description" value={body} placeholder={writing ? 'Writing a description…' : 'Why, and how it was tested'} onChange={(e) => setBody(e.target.value)} className="h-36! font-mono text-xs" />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          Into
          <Select aria-label="Base branch" value={base} onChange={(e) => setBase(e.target.value)} className="max-w-56 font-mono text-xs">
            {bases.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <Checkbox checked={draft} onChange={setDraft}>
          As a draft
        </Checkbox>
        <span className="text-ink-2">{git.upstream && git.ahead === 0 ? 'Everything is pushed.' : 'Pushes the branch first.'}</span>
      </div>
      {error && <p className={PROBLEM}>{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy || !title.trim() || !base || (onBase && !branch.trim())} onClick={() => void submit()}>
          {busy ? 'Opening…' : 'Open the pull request'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </CardShell>
  )
}

const METHODS: { id: CoderMergeMethod; label: string; hint: string }[] = [
  { id: 'squash', label: 'Squash', hint: 'One tidy commit on the base' },
  { id: 'merge', label: 'Merge commit', hint: 'Keeps every commit, joined by a merge' },
  { id: 'rebase', label: 'Rebase', hint: 'Every commit, replayed in a line' }
]

/** Merges the open pull request on GitHub, then brings this folder back to the base, up to date. */
export function MergeCard({ session, pr, onDone, onCancel }: { session: string; pr: CoderPullRequest; onDone: (note: string) => void; onCancel: () => void }) {
  const [method, setMethod] = useState<CoderMergeMethod>('squash')
  const [remove, setRemove] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    setBusy(true)
    setError(null)
    void api()
      .invoke('coder:pr-merge', session, pr.number, method, remove)
      .then(onDone, (failure: Error) => {
        setError(cleanError(failure.message))
        setBusy(false)
      })
  }
  return (
    <CardShell title={`Merge #${pr.number} into ${pr.base}`} onCancel={onCancel}>
      <p>{pr.title}</p>
      {(pr.checks === 'failing' || pr.checks === 'pending' || pr.mergeable === false) && (
        <p className="flex items-start gap-2 text-sm text-danger">
          <CircleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
          {pr.mergeable === false ? 'GitHub says it has conflicts with the base: pull the base in first.' : pr.checks === 'failing' ? 'Its checks are failing. /fix-ci can look into why.' : 'Its checks are still running.'}
        </p>
      )}
      <ChoiceList label="How to merge" className="-mx-1">
        {METHODS.map((option) => (
          <Choice key={option.id} checked={method === option.id} label={option.label} note={option.hint} onSelect={() => setMethod(option.id)} />
        ))}
      </ChoiceList>
      <Checkbox checked={remove} onChange={setRemove}>
        Remove the branch afterwards, here and on GitHub
      </Checkbox>
      {error && <p className={PROBLEM}>{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={submit}>
          {busy ? 'Merging…' : 'Merge'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void api().invoke('browser:open', pr.url)}>
          Open on GitHub
        </Button>
      </div>
    </CardShell>
  )
}

/** A name for a new branch, or a branch to merge in. */
export function BranchCard({ session, git, kind, onDone, onCancel }: { session: string; git: CoderGitState; kind: 'new' | 'merge'; onDone: (note: string) => void; onCancel: () => void }) {
  const others = git.branches.filter((name) => name !== git.branch)
  const [value, setValue] = useState(kind === 'merge' ? (git.defaultBranch && git.defaultBranch !== git.branch ? git.defaultBranch : (others[0] ?? '')) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    setBusy(true)
    setError(null)
    const call = kind === 'new' ? api().invoke('coder:git-switch', session, value, true) : api().invoke('coder:git-merge', session, value)
    void call.then(onDone, (failure: Error) => {
      const message = cleanError(failure.message)
      // A merge that stopped on conflicts isn't a failure of the card: the bar takes it from here.
      if (message.startsWith('CONFLICTS: ')) return onDone(message.slice('CONFLICTS: '.length))
      setError(message)
      setBusy(false)
    })
  }
  return (
    <CardShell title={kind === 'new' ? 'New branch' : `Merge a branch into ${git.branch ?? 'this one'}`} onCancel={onCancel}>
      {kind === 'new' ? (
        <Input
          aria-label="Branch name"
          autoFocus
          value={value}
          placeholder="feature/short-name"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && value.trim() && submit()}
          className="font-mono text-xs"
        />
      ) : (
        <Select aria-label="Branch to merge in" value={value} onChange={(e) => setValue(e.target.value)} className="max-w-full self-start font-mono text-xs">
          {[...others, ...(git.defaultBranch && git.remote ? [`origin/${git.defaultBranch}`] : [])].map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      )}
      <p className={NOTE}>{kind === 'new' ? `Made from ${git.branch ?? 'here'}. Changes you haven’t committed come along.` : 'Here, on this computer. If it stops on conflicts, Terra Code can resolve them.'}</p>
      {error && <p className={PROBLEM}>{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy || !value.trim()} onClick={submit}>
          {kind === 'new' ? 'Make it' : 'Merge'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </CardShell>
  )
}
