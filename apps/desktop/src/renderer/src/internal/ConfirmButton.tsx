import { useEffect, useState, type ComponentProps } from 'react'
import { Button, cx } from '@scbrowser/ui'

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
      aria-live="polite"
      data-asking={asking ? '' : undefined}
      // The caller's own classes (its size, its colour) stay, and while it asks it is red over any colour of theirs.
      className={cx(className, 'data-asking:text-danger!')}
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
