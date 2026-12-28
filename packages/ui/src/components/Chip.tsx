import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cx } from '../cx'

/** A small switch under a message box (Web, Tabs, Act on page): filled teal while it's on. */
export const Chip = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean; size?: 'sm' | 'md' }>(function Chip({ on, size = 'md', className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={on}
      className={cx(
        'flex shrink-0 items-center gap-1.5 rounded-button-sm text-xs transition-colors disabled:pointer-events-none disabled:opacity-50',
        size === 'md' ? 'h-8 px-2.5' : 'h-7 px-2',
        on ? 'bg-accent-soft font-semibold text-on-accent-soft hover:bg-soft-hover' : 'text-ink-nav hover:bg-hover',
        className
      )}
      {...rest}
    />
  )
})
