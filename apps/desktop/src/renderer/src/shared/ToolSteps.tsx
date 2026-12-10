import { useState } from 'react'
import { Check, ChevronRight, Wrench } from 'lucide-react'
import { cx } from '@scbrowser/ui'
import { Thinking } from './ReplyContent'

/**
 * What the reply did to answer (searches, pages read, tools used), as the Claude app shows tool use:
 * one quiet line naming the latest, which opens to the whole list.
 */
export function ToolSteps({ steps, working, className }: { steps: string[]; working: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const last = steps.at(-1) ?? ''
  return (
    <div className={cx('flex w-full max-w-120 flex-col overflow-hidden rounded-lg border border-border text-xs', className)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-9 items-center gap-2 px-3 text-left text-text-muted transition-colors hover:bg-surface-hover hover:text-text">
        {working ? <span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" /> : <Wrench aria-hidden size={13} strokeWidth={1.75} className="shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{working ? last : steps.length === 1 ? last : `${steps.length} steps · ${last}`}</span>
        <ChevronRight aria-hidden size={13} strokeWidth={1.75} className={cx('shrink-0 transition-transform duration-(--sc-duration-fast)', open && 'rotate-90')} />
      </button>
      {open && (
        <ol className="sc-scroll-quiet flex max-h-72 flex-col gap-1 overflow-y-auto border-t border-border px-3 py-2 text-text-muted">
          {steps.map((step, index) => (
            <li key={index} className="flex min-w-0 items-center gap-2">
              <Check aria-hidden size={12} strokeWidth={2} className="shrink-0 text-accent" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{step}</span>
            </li>
          ))}
          {working && <Thinking label="Working" />}
        </ol>
      )}
    </div>
  )
}

