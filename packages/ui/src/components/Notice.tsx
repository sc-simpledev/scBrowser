import type { ReactNode } from 'react'
import { X } from './X'
import { cx } from '../cx'

/**
 * A line that tells the person something about the page: a pale strip with a small icon, an optional
 * action at the end and an optional close. `problem` turns it red.
 */
export function Notice({ tone = 'info', icon, action, onClose, closeLabel = 'Close this note', className, children }: { tone?: 'info' | 'problem'; icon?: ReactNode; action?: ReactNode; onClose?: () => void; closeLabel?: string; className?: string; children: ReactNode }) {
  return (
    <div role={tone === 'problem' ? 'alert' : 'note'} className={cx('flex min-h-11 items-center gap-3 rounded-md px-3.5 py-2 text-sm', tone === 'problem' ? 'bg-danger-soft text-danger' : 'bg-panel text-ink-nav', className)}>
      {icon && <span className="flex shrink-0">{icon}</span>}
      <span className="min-w-0 flex-1">{children}</span>
      {action && <span className="flex shrink-0 items-center gap-1 font-medium text-ink">{action}</span>}
      {onClose && (
        <button type="button" aria-label={closeLabel} onClick={onClose} className="-mr-1 grid size-7 shrink-0 place-items-center rounded-sm transition-colors hover:bg-hover">
          <X />
        </button>
      )}
    </div>
  )
}
