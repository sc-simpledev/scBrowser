import type { ReactNode } from 'react'
import { cx } from '@scbrowser/ui'

/** A form's text box or menu with its name over it, so it still says what it is once filled in. `hint` goes under it. */
export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cx('flex min-w-0 flex-col', className)}>
      <span className="sc-label">{label}</span>
      {children}
      {hint && <span className="mt-1.5 text-sm text-ink-2">{hint}</span>}
    </label>
  )
}

/** Two boxes side by side in a form, or one over the other where there's no room. */
export const FIELD_PAIR = 'grid grid-cols-2 items-start gap-x-4 gap-y-4 max-[720px]:grid-cols-1'
