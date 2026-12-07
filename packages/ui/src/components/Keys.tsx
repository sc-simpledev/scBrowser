import { cx } from '../cx'

/**
 * A shortcut as key caps, one per key, as theme.html draws keys: "Ctrl Shift N" is three small
 * bordered caps. Screen readers hear the plain words once.
 */
export function Keys({ label, className }: { label: string; className?: string }) {
  const keys = label.split(/\s+/).filter(Boolean)
  return (
    <span className={cx('inline-flex shrink-0 items-center', className)}>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="inline-flex items-center gap-0.5">
        {keys.map((key, index) => (
          <kbd key={index} className="min-w-[18px] rounded-sm border border-border bg-surface px-1 text-center font-sans text-2xs leading-4 font-medium text-text-muted">
            {key}
          </kbd>
        ))}
      </span>
    </span>
  )
}
