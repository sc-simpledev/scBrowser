import { Children, type HTMLAttributes, type ReactNode } from 'react'
import { cx } from '@scbrowser/ui'

/**
 * A group of related things under a heading. As a panel it's one job of the page, so a page has at most
 * two (Settings aside, where each group is one); everything else is `plain`, on the page itself.
 * `flush` is for rows, which space themselves (`CARD_ROW`, settings' `Row`).
 */
export function Card({
  title,
  description,
  actions,
  flush,
  plain,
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
  /** On the white page, with no panel behind it. */
  plain?: boolean
  className?: string
  bodyClassName?: string
  id?: string
  /** Names the group for screen readers when the title isn't plain text. */
  label?: string
  children?: ReactNode
}) {
  // Nothing to show (each child false or null) leaves the heading on its own, with no gap under it.
  const filled = Children.toArray(children).length > 0
  return (
    <section {...rest} id={id} aria-label={label ?? (typeof title === 'string' ? title : undefined)} className={cx('flex min-w-0 flex-col', flush ? 'gap-2' : 'gap-4', !plain && 'sc-panel', className)}>
      {title !== undefined && (
        <header className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-lg leading-[1.3] tracking-[-0.01em]">{title}</h2>
            {description && <p className="max-w-[68ch] text-sm text-ink-2">{description}</p>}
          </div>
          {actions && <div className="-my-1 flex shrink-0 items-center gap-1">{actions}</div>}
        </header>
      )}
      {filled && <div className={cx('min-w-0', flush && 'flex flex-col', bodyClassName)}>{children}</div>}
    </section>
  )
}
