import { useEffect, useState, type ComponentProps } from 'react'
import { X } from 'lucide-react'
import { Button, cx, Tooltip } from '@scbrowser/ui'

const CONFIRM_MS = 4000

/** For what can't be undone: the first press asks, and the second does it. It forgets after a few seconds. */
export function ConfirmButton({ onConfirm, confirmLabel = 'Are you sure?', className, children, ...rest }: Omit<ComponentProps<typeof Button>, 'onClick'> & { onConfirm: () => void; confirmLabel?: string }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [asking])
  return (
    <Button
      {...rest}
      variant={asking ? 'danger-fill' : rest.variant}
      aria-live="polite"
      data-asking={asking ? '' : undefined}
      className={className}
      onBlur={(event) => {
        // A tooltip around it hides on blur too.
        rest.onBlur?.(event)
        setAsking(false)
      }}
      onClick={() => {
        if (asking) onConfirm()
        setAsking(!asking)
      }}
    >
      {asking ? confirmLabel : children}
    </Button>
  )
}

/** The same as the cross at the end of a row, which says what it takes away. `large` is for one standing beside 36px buttons. */
export function ConfirmCross({ label, confirmLabel = 'Delete?', large, onConfirm }: { label: string; confirmLabel?: string; large?: boolean; onConfirm: () => void }) {
  return (
    <Tooltip label={label}>
      <ConfirmButton size="sm" variant="ghost" confirmLabel={confirmLabel} onConfirm={onConfirm} className={cx('px-0 data-asking:px-2', large ? 'h-9 min-w-9' : 'h-7 min-w-7 rounded-sm')}>
        <X aria-hidden size={16} className="text-ink-nav" />
        <span className="sr-only">{label}</span>
      </ConfirmButton>
    </Tooltip>
  )
}
