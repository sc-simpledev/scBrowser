import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cx } from '../cx'
import { Tooltip } from './Tooltip'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name, also used as the tooltip. */
  label: string
  shortcut?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  /** 36 px, or 28 px inside a bar or a row. */
  size?: 'sm' | 'md'
  /** `quiet` shows only under the pointer, for a toolbar or a row of several; `filled` stands alone; `primary` while it's running. */
  variant?: 'quiet' | 'filled' | 'primary'
  children: ReactNode
}

const variants = {
  quiet: 'sc-tool text-ink-nav hover:bg-hover active:bg-press aria-pressed:bg-accent-soft aria-pressed:text-on-accent-soft',
  filled: 'sc-tool sc-tool--filled bg-soft text-on-accent-soft hover:bg-soft-hover',
  primary: 'sc-tool sc-tool--primary bg-accent text-on-accent hover:bg-accent-hover'
} as const

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ label, shortcut, side, size = 'md', variant = 'quiet', className, children, ...rest }, ref) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={side}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        className={cx(
          'sc-no-drag inline-flex shrink-0 items-center justify-center transition-colors',
          'disabled:pointer-events-none disabled:opacity-40',
          variants[variant],
          size === 'md' ? 'size-9 rounded-button' : 'size-7 rounded-button-sm',
          className
        )}
        {...rest}
      >
        {children}
      </button>
    </Tooltip>
  )
})
