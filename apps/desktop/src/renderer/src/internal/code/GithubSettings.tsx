import { ExternalLink, FolderGit2, LogOut, Plus, Terminal } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button, Checkbox, cx, Icon, Input } from '@scbrowser/ui'
import { isGithubRepoName, type CoderGithubStatus, type Settings } from '@scbrowser/shared'
import { api } from '../api'
import { Choices } from './PanelSettings'
import { CopyButton, Spinner } from './CodeParts'
import { RepoPicker } from './ProjectStart'
import { NOTE, PROBLEM } from './codeLook'

const cleanError = (message: string) => message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** Where a fine-grained token is made, with the permissions Terra Code uses filled in where GitHub allows. */
export const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new'

/** Terra Code's GitHub sign-in, loaded once and again when asked. */
export function useGithubStatus(): { status: CoderGithubStatus | null; reload: () => void; set: (status: CoderGithubStatus) => void } {
  const [status, setStatus] = useState<CoderGithubStatus | null>(null)
  const reload = useCallback(() => void api().invoke('coder:github-status').then(setStatus, () => setStatus(null)), [])
  useEffect(reload, [reload])
  // Connecting, linking or creating in one place shows everywhere on the page, such as the start screen's line.
  useEffect(() => {
    const follow = (event: Event) => setStatus((event as CustomEvent<CoderGithubStatus>).detail)
    window.addEventListener(GITHUB_CHANGED_EVENT, follow)
    return () => window.removeEventListener(GITHUB_CHANGED_EVENT, follow)
  }, [])
  const set = useCallback((next: CoderGithubStatus) => {
    setStatus(next)
    window.dispatchEvent(new CustomEvent(GITHUB_CHANGED_EVENT, { detail: next }))
  }, [])
  return { status, reload, set }
}

const GITHUB_CHANGED_EVENT = 'sc-github-changed'

export const githubLabel = (status: CoderGithubStatus | null, access: Settings['coderGithub']) => {
  if (!status?.source) return 'Not connected'
  if (status.error) return 'Needs you'
  if (status.project === 'not-git' || status.project === 'no-remote') return 'Not linked'
  return access === 'write' ? 'Look and act' : access === 'read' ? 'Look only' : 'Off'
}

/**
 * Connecting GitHub: the GitHub CLI's sign-in in one click where it's there, or a token pasted in.
 * Then how much Terra Code may do there: nothing, look, or look and act (asking each time).
 */
export function GithubSettings({ prefs, onPrefs, github }: { prefs: Settings; onPrefs: (patch: Partial<Settings>) => void; github: ReturnType<typeof useGithubStatus> }) {
  const { status, set } = github
  const [pasting, setPasting] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The code to type on github.com while a device sign-in waits. */
  const [deviceCode, setDeviceCode] = useState<string | null>(null)
  const signIn = () => {
    setError(null)
    setBusy(true)
    void api()
      .invoke('coder:github-device-start')
      .then(({ code }) => {
        setDeviceCode(code)
        act(api().invoke('coder:github-device-wait'))
      }, (failure: Error) => {
        setError(cleanError(failure.message))
        setBusy(false)
      })
  }
  const act = (promise: Promise<CoderGithubStatus>) => {
    setBusy(true)
    setError(null)
    void promise
      .then(
        (next) => {
          set(next)
          setToken('')
          setPasting(false)
          setDeviceCode(null)
          // Connecting turns looking on in the main process; the page's copy catches up.
          if (next.source && prefs.coderGithub === 'off') onPrefs({ coderGithub: 'read' })
        },
        (failure: Error) => {
          setError(cleanError(failure.message))
          setDeviceCode(null)
        }
      )
      .finally(() => setBusy(false))
  }

  if (!status) return <p className={NOTE}>Checking GitHub…</p>

  if (!status.source)
    return (
      <div className="flex flex-col gap-3">
        <Steps step={1} />
        <p className={NOTE}>Let Terra Code read issues, pull requests and Actions runs, and with your yes, open issues and pull requests. Cloud runs need it too. First, sign in to your GitHub account:</p>
        {deviceCode && (
          <div role="status" className="flex flex-col gap-2 text-sm">
            <span>Type this code on the GitHub page that opened:</span>
            <span className="flex items-center gap-2">
              <code className="font-mono text-lg font-semibold tracking-[0.15em]">{deviceCode}</code>
              <CopyButton text={deviceCode} label="Copy the code" />
            </span>
            <span className="flex items-center gap-2 text-ink-2">
              <Spinner /> Waiting for you to approve it
            </span>
          </div>
        )}
        {status.deviceFlow && !deviceCode && (
          <Button size="sm" variant={pasting ? 'secondary' : 'primary'} disabled={busy} onClick={signIn} className="self-start">
            Sign in with GitHub
          </Button>
        )}
        {status.cliReady && !deviceCode ? (
          <Button size="sm" variant={status.deviceFlow || pasting ? 'secondary' : 'primary'} disabled={busy} onClick={() => act(api().invoke('coder:github-use-cli'))} className="self-start">
            <Terminal aria-hidden size={16} />
            Use the GitHub CLI’s sign-in
          </Button>
        ) : status.deviceFlow || deviceCode ? null : (
          <p className="text-sm">
            Quickest: install the GitHub CLI and run <code className="font-mono text-xs whitespace-nowrap">gh auth login</code>, then come back here.
          </p>
        )}
        {pasting ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              act(api().invoke('coder:github-save-token', token))
            }}
          >
            <Input type="password" aria-label="GitHub token" autoFocus value={token} placeholder="github_pat_…" onChange={(event) => setToken(event.target.value)} className="font-mono text-xs" />
            <p className={NOTE}>Kept encrypted on this computer. Give it Contents, Issues, Pull requests and Actions; cloud runs also need Workflows and Secrets.</p>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" type="submit" variant="primary" disabled={busy || !token.trim()}>
                {busy ? 'Checking…' : 'Connect'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void api().invoke('browser:open', NEW_TOKEN_URL)}>
                Make a token
                <ExternalLink aria-hidden size={14} />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPasting(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setPasting(true)} className="sc-link self-start text-sm">
            {status.cliReady ? 'Or paste a token instead' : 'Paste a token'}
          </button>
        )}
        {error && <p className={PROBLEM}>{error}</p>}
      </div>
    )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">
            {status.login ? (
              <>
                Signed in as <span className="font-medium">@{status.login}</span>
              </>
            ) : (
              'Connected'
            )}
          </span>
          <span className="text-ink-2">{status.source === 'cli' ? 'With the GitHub CLI’s sign-in' : 'With a token, kept encrypted'}</span>
        </span>
        <Button size="sm" variant="ghost" className="-mr-2.5" disabled={busy} onClick={() => act(api().invoke('coder:github-disconnect'))}>
          <LogOut aria-hidden size={14} />
          Disconnect
        </Button>
      </div>
      {status.error && <p className={PROBLEM}>{status.error}</p>}
      <ProjectStep status={status} onStatus={set} />
      <Choices
        label="What Terra Code may do on GitHub"
        value={prefs.coderGithub}
        onChange={(coderGithub) => onPrefs({ coderGithub })}
        options={[
          { id: 'read', label: 'Look only', hint: 'Issues, pull requests, code and Actions runs' },
          { id: 'write', label: 'Look and act', hint: 'Also opens issues, pull requests and comments, asking each time. Cloud runs need this' },
          { id: 'off', label: 'Off', hint: 'Stays connected, but Terra Code doesn’t use it' }
        ]}
      />
      {error && <p className={PROBLEM}>{error}</p>}
    </div>
  )
}

/** Where someone is in connecting: their account, then this project, then what Terra Code may do. */
function Steps({ step }: { step: 1 | 2 | 3 }) {
  const names = ['Your account', 'This project', 'What it may do']
  return (
    <ol aria-label="Connecting GitHub" className="flex flex-col gap-1.5 text-sm">
      {names.map((name, index) => {
        const number = index + 1
        const done = number < step
        return (
          <li key={name} aria-current={number === step ? 'step' : undefined} className={cx('flex items-center gap-2.5', number === step ? 'font-medium' : 'text-ink-2')}>
            <span aria-hidden className={cx('grid size-6 shrink-0 place-items-center rounded-xs text-xs tabular-nums', done ? 'bg-accent text-on-accent' : number === step ? 'bg-accent-soft text-on-accent-soft' : 'bg-soft')}>
              {done ? <Icon name="tick" size={12} /> : number}
            </span>
            {name}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * Step 2: how the open folder stands with GitHub, with a way forward when it isn't linked: make a
 * new repository for it (and push what's there), or point it at one the person already has.
 */
function ProjectStep({ status, onStatus }: { status: CoderGithubStatus; onStatus: (status: CoderGithubStatus) => void }) {
  const folderName = (status.folder ?? '').split(/[\\/]/).filter(Boolean).at(-1) ?? ''
  const [mode, setMode] = useState<'idle' | 'create' | 'link'>('idle')
  const [name, setName] = useState('')
  const [makePrivate, setMakePrivate] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const linked = status.project === 'linked'
  const step = linked ? 3 : 2

  const create = () => {
    setBusy(true)
    setError(null)
    void api()
      .invoke('coder:github-create', name.trim() || folderName, makePrivate)
      .then(({ status: next, pushed, pushError }) => {
        onStatus(next)
        setMode('idle')
        setDone(pushed ? `Made ${next.repo} and pushed ${pushed} to it.` : pushError ? `Made ${next.repo}, but pushing didn’t work: ${pushError}` : `Made ${next.repo}. It’s empty until your first commit is pushed; Terra Code can do that when you ask.`)
      }, (failure: Error) => setError(cleanError(failure.message)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="flex flex-col gap-3">
      <Steps step={step} />
      {status.project === 'no-folder' && <p className="text-sm">Choose a project folder first. If it’s only on GitHub, use Clone from GitHub on Terra Code’s start screen.</p>}
      {linked && (
        <p className="text-sm [overflow-wrap:anywhere]">
          This project is <span className="font-mono text-xs">{status.repo}</span> on GitHub.{' '}
          <button type="button" className="sc-link" onClick={() => void api().invoke('browser:open', `https://github.com/${status.repo}`)}>
            Open
          </button>
        </p>
      )}
      {status.project === 'other-remote' && (
        <p className="text-sm">
          This project’s git remote is <span className="font-mono text-xs break-all">{status.remote}</span>, which isn’t on GitHub, so Terra Code can only reach GitHub as a whole.
        </p>
      )}
      {(status.project === 'not-git' || status.project === 'no-remote') && mode === 'idle' && (
        <>
          <p className="text-sm">{status.project === 'not-git' ? `${folderName || 'This folder'} isn’t on GitHub yet (it isn’t a git repository either; linking starts one).` : `${folderName || 'This project'} uses git but isn’t on GitHub yet.`} Put it there, or link it to a repository you already have:</p>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setName(folderName.replace(/[^\w.-]+/g, '-'))
                setMode('create')
              }}
            >
              <Plus aria-hidden size={16} />
              Create a repository
            </Button>
            <Button size="sm" onClick={() => setMode('link')}>
              Link to an existing one
            </Button>
          </div>
        </>
      )}
      {mode === 'create' && (
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            create()
          }}
        >
          <label className="flex flex-col">
            <span className="sc-label">Repository name</span>
            <Input aria-label="Repository name" autoFocus value={name} onChange={(event) => setName(event.target.value)} className="font-mono text-xs" />
          </label>
          <Checkbox checked={makePrivate} onChange={setMakePrivate}>
            Private (only you and people you add can see it)
          </Checkbox>
          <p className={NOTE}>Made on @{status.login}’s account. If the project has commits, the current branch is pushed to it.</p>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" type="submit" variant="primary" disabled={busy || !isGithubRepoName(name.trim())}>
              {busy ? 'Creating…' : 'Create and push'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setMode('idle')}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {mode === 'link' && (
        <RepoPicker
          compact
          label="Link to a repository"
          working="Linking"
          onClose={() => setMode('idle')}
          onPick={(repo) =>
            api()
              .invoke('coder:github-link', repo.fullName)
              .then((next) => {
                onStatus(next)
                setMode('idle')
                setDone(`Linked to ${repo.fullName}. Nothing was pushed or downloaded; ask Terra Code to pull or push when you’re ready.`)
              })
          }
        />
      )}
      {done && (
        <p role="status" className="text-sm [overflow-wrap:anywhere]">
          {done}
        </p>
      )}
      {error && <p className={PROBLEM}>{error}</p>}
    </div>
  )
}

/**
 * One line on Terra Code's start screen saying how the open project stands with GitHub, with the
 * next step one click away. Says nothing for a remote that isn't GitHub's.
 */
export function GithubStartLine({ folder, onSetUp }: { folder: string; onSetUp: () => void }) {
  const { status, reload } = useGithubStatus()
  useEffect(reload, [folder, reload])
  if (!status || status.project === 'other-remote' || status.project === 'no-folder') return null
  const words = !status.source
    ? status.repo
      ? `This project is ${status.repo} on GitHub. Connect your account to let Terra Code see its issues and pull requests.`
      : 'GitHub isn’t connected.'
    : status.repo
      ? null
      : 'This project isn’t on GitHub yet.'
  if (status.source && status.repo)
    return (
      <p className="flex items-start gap-2 text-sm text-ink-2">
        <FolderGit2 aria-hidden size={16} className="mt-0.5 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          On GitHub as <span className="font-mono text-xs text-ink">{status.repo}</span>
        </span>
      </p>
    )
  return (
    <p className="flex items-start gap-2 text-sm text-ink-2">
      <FolderGit2 aria-hidden size={16} className="mt-0.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {words}{' '}
        <button type="button" onClick={onSetUp} className="sc-link">
          {status.source ? 'Put it on GitHub' : 'Connect GitHub'}
        </button>
      </span>
    </p>
  )
}
