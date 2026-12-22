import type { ReactNode } from 'react'
import { cx } from '@scbrowser/ui'

/** What a page or list shows with nothing in it: one sentence, and one button for the first thing to do, if there is one. */
export function EmptyState({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role="status" className={cx('flex flex-col items-start gap-4', className)}>
      <p className="max-w-[60ch] text-ink-2">{children}</p>
      {action}
    </div>
  )
}

/** A search on a list page that found nothing. */
export function NoMatches({ children = 'Nothing matches that search.' }: { children?: ReactNode }) {
  return <EmptyState>{children}</EmptyState>
}
