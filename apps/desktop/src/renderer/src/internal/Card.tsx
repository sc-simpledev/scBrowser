import { Children, type HTMLAttributes, type ReactNode } from 'react'
import { cx } from '@scbrowser/ui'

/**
 * A box of related things, as theme.html's cards: its name and a line on what it holds at the top,
 * a hairline under them, then its rows. `flush` is for rows that keep their own padding (settings,
 * lists); otherwise the body is padded like the header.
 */
export function Card({
  title,
  description,
  actions,
  flush,
  className,
  bodyClassName,
  id,
  label,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  title?: ReactNode
  description?: ReactNode
  /** Small buttons to the right of the title. */
  actions?: ReactNode
  flush?: boolean
  className?: string
  bodyClassName?: string
  id?: string
  /** Names the box for screen readers when the title isn't plain text. */
  label?: string
  children?: ReactNode
}) {
  const named = title !== undefined
  // Nothing to show (each child false or null) leaves the header on its own, with no empty body under a hairline.
  const filled = Children.toArray(children).length > 0
  return (
    <section {...rest} id={id} aria-label={label ?? (typeof title === 'string' ? title : undefined)} className={cx('flex min-w-0 flex-col rounded-lg border border-border bg-surface', className)}>
      {named && (
        <header className={cx('flex items-start justify-between gap-3 px-5 pt-4', filled ? 'border-b border-border pb-3.5' : 'pb-4')}>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-md leading-[1.35] font-semibold tracking-[-0.005em]">{title}</h2>
            {description && <p className="text-xs leading-normal text-text-muted">{description}</p>}
          </div>
          {actions && <div className="-mt-0.5 -mr-1.5 flex shrink-0 items-center gap-1">{actions}</div>}
        </header>
      )}
      {filled && (
        <div className={cx(flush ? 'flex flex-col divide-y divide-border [&>*:last-child]:rounded-b-[inherit]' : 'px-5 py-4', !named && flush && '[&>*:first-child]:rounded-t-[inherit]', bodyClassName)}>{children}</div>
      )}
    </section>
  )
}
