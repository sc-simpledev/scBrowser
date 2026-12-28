import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { radioKeys } from '../keys'

/** Only the picked choice is a Tab stop, or the first that can be, with none picked yet. */
function settle(group: HTMLElement) {
  const choices = [...group.querySelectorAll<HTMLElement>('[role="radio"]')]
  const able = choices.filter((choice) => !choice.hasAttribute('disabled'))
  const stop = able.find((choice) => choice === document.activeElement) ?? able.find((choice) => choice.getAttribute('aria-checked') === 'true') ?? able[0]
  for (const choice of choices) choice.tabIndex = choice === stop ? 0 : -1
}

/**
 * A set of choices, one of which is on. Its `role="radio"` buttons can be drawn any way at all: the arrow
 * keys go through them, picking each, and Tab goes past the lot. `pickOnMove` false leaves the picking to
 * Space or Enter, for choices that do something at once.
 */
export function RadioGroup({ label, disabled, pickOnMove = true, className, style, children }: { label: string; disabled?: boolean; pickOnMove?: boolean; className?: string; style?: CSSProperties; children: ReactNode }) {
  const group = useRef<HTMLDivElement>(null)
  // After every render, as that's when another becomes the one that's on.
  useLayoutEffect(() => settle(group.current!))
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled}
      onKeyDown={(event) => radioKeys(event, pickOnMove)}
      onFocus={(event) => settle(event.currentTarget)}
      // Left, it's the picked one that Tab comes back to.
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && settle(event.currentTarget)}
      className={className}
      style={style}
    >
      {children}
    </div>
  )
}
