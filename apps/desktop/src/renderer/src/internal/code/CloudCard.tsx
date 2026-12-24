import { Check, Cloud, Download, ExternalLink, GitBranch, GitPullRequest, Server, Wrench, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button, cx, Icon } from '@scbrowser/ui'
import type { CoderCloudRun, CoderEvent } from '@scbrowser/shared'
import { CHAT_CARD, FOLD, FOLD_BODY } from '../../shared/chatLook'
import { ReplyMarkdown } from '../../shared/ReplyContent'
import { Chevron, Spinner, useElapsed } from './CodeParts'
import { NOTE, PROBLEM } from './codeLook'
import { applyEvent, emptyState, shortDuration } from './codeState'

const STATE_WORDS: Record<CoderCloudRun['state'], string> = {
  starting: 'Starting in the cloud',
  queued: 'Waiting for GitHub to start it',
  working: 'Working in the cloud',
  done: 'Finished in the cloud',
  failed: 'Stopped in the cloud',
  cancelled: 'Cancelled'
}

/** The same, for a run on the person's own server. */
const SERVER_WORDS: Record<CoderCloudRun['state'], string> = {
  starting: 'Sending it to your server',
  queued: 'Starting on your server',
  working: 'Working on your server',
  done: 'Finished on your server',
  failed: 'Stopped on your server',
  cancelled: 'Cancelled'
}

export interface CloudCardProps {
  run: CoderCloudRun
  /** What it did, read back from its log once it's finished. Undefined until asked for. */
  events?: CoderEvent[] | null
  onOpen: (url: string) => void
  onCancel: () => void
  onPr: () => void
  onFetch: () => void
  onSteps: () => void
  /** Carries on here, with the model told what the run did. */
  onContinue: () => void
}

/** A task running on GitHub Actions or the person's server: how it's going, then what it did and where its work is. */
export function CloudCard({ run, events, onOpen, onCancel, onPr, onFetch, onSteps, onContinue }: CloudCardProps) {
  const [open, setOpen] = useState(false)
  const finished = run.state === 'done' || run.state === 'failed' || run.state === 'cancelled'
  const elapsed = useElapsed(run.startedAt, run.endedAt)
  const steps = useMemo(() => {
    if (!events) return null
    const state = events.reduce(applyEvent, emptyState())
    return state.items.filter((item) => item.kind === 'tool' && item.tool !== 'todo' && !item.agent)
  }, [events])
  const repoUrl = `https://github.com/${run.repo}`
  const branchUrl = `${repoUrl}/tree/${run.branch.split('/').map(encodeURIComponent).join('/')}`
  const onServer = run.where === 'server'
  const words = onServer ? SERVER_WORDS : STATE_WORDS
  // A server's branch is on GitHub only if it pushed it there.
  const onGithub = !onServer || (!!run.pushed && run.repo.includes('/'))
  return (
    <section aria-label={onServer ? 'Run on your server' : 'Cloud run'} className={CHAT_CARD}>
      <header className="flex min-w-0 items-start gap-2.5">
        <span className="grid size-6 shrink-0 place-items-center text-ink-nav">{finished ? onServer ? <Server aria-hidden size={18} /> : <Cloud aria-hidden size={18} /> : <Spinner label={words[run.state]} className="size-4" />}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
            <span className={cx('font-semibold', run.state === 'failed' && 'text-danger')}>{words[run.state]}</span>
            {run.state === 'done' && <Icon name="tick" size={16} className="text-accent" />}
            <span className="text-sm text-ink-2 tabular-nums">{shortDuration(elapsed)}</span>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm text-ink-2">
            <span className="flex min-w-0 items-start gap-1.5">
              <GitBranch aria-hidden size={14} className="mt-0.75 shrink-0" />
              <span className="min-w-0 font-mono text-xs leading-normal [overflow-wrap:anywhere]">{run.branch}</span>
            </span>
            <span className="shrink-0">from {run.base}</span>
            {onServer && run.host && <span className="min-w-0 truncate">on {run.host}</span>}
          </span>
        </span>
        {run.runUrl && (
          <Button variant="ghost" size="sm" className="-mt-1.5 -mr-2" onClick={() => onOpen(run.runUrl!)}>
            Log
            <ExternalLink aria-hidden size={14} />
          </Button>
        )}
      </header>
      {run.warning && <p className={NOTE}>{run.warning}</p>}
      {run.error && <p className={PROBLEM}>{run.error}</p>}
      {!finished && run.live && run.live.length > 0 && (
        <ul aria-label="Latest steps" className="flex flex-col gap-1.5 text-sm">
          {run.live.map((step, index) => (
            <li key={index} className={cx('flex min-w-0 items-center gap-2.5', index < run.live!.length - 1 && 'text-ink-2')}>
              {index === run.live!.length - 1 ? <Spinner /> : <Check aria-hidden size={14} className="shrink-0" />}
              <span className="min-w-0 truncate">{step}</span>
            </li>
          ))}
        </ul>
      )}
      {!finished && <p className={NOTE}>You can close scTerra or turn this computer off. It carries on, and this shows what it did when you’re back.</p>}
      {run.summary && (
        <div className="sc-scroll-quiet max-h-80 overflow-y-auto select-text">
          <ReplyMarkdown text={run.summary} onOpenLink={onOpen} />
        </div>
      )}
      {finished && (run.runId || onServer) && run.state !== 'cancelled' && (
        <div className="flex flex-col">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              // Asked again when the log couldn't be read last time.
              if (!open && !events) onSteps()
              setOpen(!open)
            }}
            className={cx(FOLD, 'text-sm')}
          >
            <Wrench aria-hidden size={16} className="shrink-0" />
            <span className="min-w-0 truncate">{steps ? `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}` : 'Steps it took'}</span>
            <Chevron open={open} />
          </button>
          {open && (
            <div className={FOLD_BODY}>
              {events === undefined || (events === null && !steps) ? (
                <p>{events === null ? (onServer ? 'The server didn’t give the log back.' : 'GitHub didn’t give the log back.') : 'Reading the log…'}</p>
              ) : steps && steps.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                  {steps.map((item) =>
                    item.kind === 'tool' ? (
                      <li key={item.id} className="flex min-w-0 items-center gap-2">
                        {item.ok === false ? <X aria-hidden size={14} className="shrink-0 text-danger" /> : <Check aria-hidden size={14} className="shrink-0" />}
                        <span title={item.summary} className="min-w-0 truncate">
                          {item.summary}
                        </span>
                      </li>
                    ) : null
                  )}
                </ul>
              ) : (
                <p>No steps were logged.</p>
              )}
            </div>
          )}
        </div>
      )}
      {(!finished || run.state === 'done' || run.runUrl) && (
        <div className="flex flex-wrap items-center gap-2">
          {!finished && (
            <Button size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
          {run.state === 'done' && (
            <>
              {onGithub && (
                <Button size="sm" variant="primary" onClick={onPr}>
                  <GitPullRequest aria-hidden size={16} />
                  {run.prUrl ? 'Open pull request' : 'Make a pull request'}
                </Button>
              )}
              <Button size="sm" onClick={onContinue} title="Fetch its branch, and tell Terra Code here what it did">
                Continue here
              </Button>
              <Button size="sm" variant="ghost" onClick={onFetch} title={onServer ? `Brings ${run.branch} here from ${run.host ?? 'the server'}` : `git fetch origin ${run.branch}`}>
                <Download aria-hidden size={16} />
                Fetch the branch
              </Button>
              {onGithub && (
                <Button size="sm" variant="ghost" onClick={() => onOpen(branchUrl)}>
                  View on GitHub
                </Button>
              )}
            </>
          )}
          {(run.state === 'failed' || run.state === 'cancelled') && run.runUrl && (
            <Button size="sm" onClick={() => onOpen(run.runUrl!)}>
              See why on GitHub
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
