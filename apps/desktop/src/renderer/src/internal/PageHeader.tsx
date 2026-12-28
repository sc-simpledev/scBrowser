import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '@scbrowser/ui'

/**
 * The top of every sc:// page: its name, and the page's own buttons to the right. `summary` is only
 * for what a person needs before using the page (what's sent, what's kept), never to say what it's for.
 */
export function PageHeader({ title, summary, actions, className }: { title: ReactNode; summary?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cx('flex flex-col gap-2', className)}>
      {/* As high as the buttons, so a page with none doesn't sit higher than its neighbours. */}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* It takes the keyboard as a part of Settings or Design opens (`focusTitle`), and says so as any control does. */}
        <h1 className="min-w-0 rounded-xs outline-offset-4 [overflow-wrap:anywhere] focus-visible:outline-3 focus-visible:outline-focus-ring">{title}</h1>
        {actions}
      </div>
      {summary && <p className="max-w-[68ch] text-ink-2">{summary}</p>}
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
