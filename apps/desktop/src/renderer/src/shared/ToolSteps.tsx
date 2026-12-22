import { useState } from 'react'
import { Check, ChevronRight, Wrench } from 'lucide-react'
import { cx, Spinner } from '@scbrowser/ui'
import { FOLD, FOLD_BODY } from './chatLook'
import { Thinking } from './ReplyContent'

/**
 * What the reply did to answer (searches, pages read, tools used):
 * one quiet line naming the latest, which opens to the whole list.
 */
export function ToolSteps({ steps, working, className }: { steps: string[]; working: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const last = steps.at(-1) ?? ''
  return (
    <div className={cx('flex w-full flex-col', className)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={FOLD}>
        {working ? <Spinner /> : <Wrench aria-hidden size={16} className="shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{working || steps.length === 1 ? last : `${steps.length} steps · ${last}`}</span>
        <ChevronRight aria-hidden size={16} className={cx('shrink-0 transition-transform duration-(--sc-duration-fast)', open && 'rotate-90')} />
      </button>
      {open && (
        <ol className={FOLD_BODY}>
          {steps.map((step, index) => (
            <li key={index} className="flex min-w-0 items-baseline gap-2">
              <Check aria-hidden size={14} className="shrink-0 translate-y-0.5 text-accent" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{step}</span>
            </li>
          ))}
          {working && <Thinking label="Working" />}
        </ol>
      )}
    </div>
  )
}

