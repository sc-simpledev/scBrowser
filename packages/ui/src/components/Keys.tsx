import { cx } from '../cx'

/**
 * A shortcut as key caps, one per key: "Ctrl Shift N" is three small tiles. Screen readers hear the
 * plain words once.
 */
export function Keys({ label, className }: { label: string; className?: string }) {
  const keys = label.split(/\s+/).filter(Boolean)
  return (
    <span className={cx('inline-flex shrink-0 items-center', className)}>
      <span className="sr-only">{label}</span>
      <span aria-hidden className="inline-flex items-center gap-1">
        {keys.map((key, index) =>
          // The words between keys, as in "Ctrl 1 to 9", aren't keys to press.
          /^[a-z]{2,}$/.test(key) ? (
            <span key={index} className="text-sm text-ink-2">
              {key}
            </span>
          ) : (
            <kbd key={index} className="min-w-6 rounded-xs bg-press px-1.5 text-center font-sans text-xs leading-6 text-ink-nav">
              {key}
            </kbd>
          )
        )}
      </span>
    </span>
  )
}
