import { Circle, CircleCheck, ListChecks } from 'lucide-react'
import { cx } from '@scbrowser/ui'
import { shortCount, type PlanStep } from '@scbrowser/shared'

/**
 * The checklist a Cowork reply keeps with update_plan, as Claude shows its to-do list: done steps
 * ticked and struck through, the one being worked on marked while the reply runs, and how much of
 * the model the job has used so far.
 */
export function PlanCard({ steps, working, tokens }: { steps: PlanStep[]; working: boolean; tokens?: number }) {
  const done = steps.filter((step) => step.done).length
  const current = working ? steps.findIndex((step) => !step.done) : -1
  return (
    <section aria-label="Plan" className="flex w-full max-w-120 flex-col overflow-hidden rounded-lg border border-border text-xs">
      <header className="flex h-9 items-center gap-2 px-3 text-text-muted">
        <ListChecks aria-hidden size={13} strokeWidth={1.75} className="shrink-0" />
        <span className="flex-1 font-medium text-text">Plan</span>
        <span className="tabular-nums">
          {done} of {steps.length} done
          {tokens ? <span title={`${tokens.toLocaleString()} tokens used by this reply so far`}> · {shortCount(tokens)} tokens</span> : null}
        </span>
      </header>
      <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} className="h-0.5 bg-surface-hover">
        <div className="h-full bg-accent transition-[width] duration-(--sc-duration-fast)" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="flex flex-col gap-1.5 px-3 py-2.5">
        {steps.map((step, index) => (
          <li key={index} aria-current={index === current ? 'step' : undefined} className={cx('flex min-w-0 items-start gap-2', step.done ? 'text-text-faint' : index === current ? 'text-text' : 'text-text-muted')}>
            {step.done ? (
              <CircleCheck aria-label="Done" size={13} strokeWidth={2} className="mt-px shrink-0 text-accent" />
            ) : index === current ? (
              <span aria-label="Working on it" className="mt-[3px] grid size-[11px] shrink-0 place-items-center rounded-full border-[1.5px] border-accent">
                <span className="size-1 animate-pulse rounded-full bg-accent" />
              </span>
            ) : (
              <Circle aria-label="To do" size={13} strokeWidth={1.75} className="mt-px shrink-0" />
            )}
            <span className={cx('min-w-0 [overflow-wrap:anywhere]', step.done && 'line-through decoration-text-faint/60')}>{step.text}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
