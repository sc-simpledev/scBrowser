import { cx, Icon, Spinner } from '@scbrowser/ui'
import { shortCount, type PlanStep } from '@scbrowser/shared'
import { CHAT_CARD } from './chatLook'

/**
 * The checklist a Cowork reply keeps with update_plan: done steps
 * ticked and struck through, the one being worked on marked while the reply runs, and how much of
 * the model the job has used so far.
 */
export function PlanCard({ steps, working, tokens }: { steps: PlanStep[]; working: boolean; tokens?: number }) {
  const done = steps.filter((step) => step.done).length
  const current = working ? steps.findIndex((step) => !step.done) : -1
  return (
    <section aria-label="Plan" className={CHAT_CARD}>
      <header className="flex items-baseline gap-3">
        <h3 className="flex-1">Plan</h3>
        <span className="text-sm text-ink-2 tabular-nums">
          {done} of {steps.length} done
          {tokens ? <span title={`${tokens.toLocaleString()} tokens used by this reply so far`}> · {shortCount(tokens)} tokens</span> : null}
        </span>
      </header>
      <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} className="h-1.5 overflow-hidden rounded-xs bg-track">
        <div className="h-full bg-accent transition-[width] duration-(--sc-duration-fast)" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li key={index} aria-current={index === current ? 'step' : undefined} className={cx('flex min-w-0 items-start gap-2.5', step.done ? 'text-ink-2' : index === current && 'font-medium')}>
            {step.done ? (
              <span role="img" aria-label="Done" className="mt-0.5 grid size-4.5 shrink-0 place-items-center rounded-xs bg-accent text-on-accent">
                <Icon name="tick" size={12} />
              </span>
            ) : index === current ? (
              <span className="mt-0.5 grid size-4.5 shrink-0 place-items-center">
                <Spinner label="Working on it" />
              </span>
            ) : (
              <span role="img" aria-label="To do" className="mt-0.5 size-4.5 shrink-0 rounded-xs border-2 border-outline" />
            )}
            <span className={cx('min-w-0 [overflow-wrap:anywhere]', step.done && 'line-through')}>{step.text}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
