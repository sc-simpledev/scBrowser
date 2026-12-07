import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '@scbrowser/ui'

/**
 * The top of every sc:// page, as theme.html lays it out: where it sits in small capitals, the
 * page's name large, one line on what it's for, and the page's own buttons to the right.
 */
export function PageHeader({ section, title, summary, actions, className, children }: { section?: string | null; title: ReactNode; summary?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <header className={cx('flex items-end justify-between gap-x-6 gap-y-3 max-[720px]:flex-col max-[720px]:items-start', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {section && <p className="text-2xs font-semibold tracking-[0.06em] text-text-faint uppercase">{section}</p>}
        <h1 className="text-display leading-[1.1] font-semibold tracking-[-0.035em] max-[720px]:text-xl">{title}</h1>
        {summary && <p className="max-w-[68ch] text-sm text-text-muted">{summary}</p>}
        {children}
      </div>
      {actions}
    </header>
  )
}

/** Where a page's header keeps its buttons. PageFrame fills it in; pages put buttons there with PageActions. */
export const PageActionsSlot = createContext<HTMLElement | null>(null)

/** Buttons for the right of the page's header. They stay part of the page's React tree. */
export function PageActions({ children }: { children: ReactNode }) {
  const slot = useContext(PageActionsSlot)
  return slot ? createPortal(children, slot) : null
}
