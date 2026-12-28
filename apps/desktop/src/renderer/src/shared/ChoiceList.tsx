import type { ReactNode } from 'react'
import { cx, RadioGroup, Tick } from '@scbrowser/ui'

/**
 * A set of choices drawn one way everywhere: a mark, then the words, with the chosen row filled. Radios by
 * default; `multiple` makes ticks. `pickOnMove` false is for ones that act as soon as they're picked.
 */
export function ChoiceList({ label, multiple = false, pickOnMove, className, children }: { label: string; multiple?: boolean; pickOnMove?: boolean; className?: string; children: ReactNode }) {
  const look = cx('flex flex-col gap-1', className)
  if (!multiple)
    return (
      <RadioGroup label={label} pickOnMove={pickOnMove} className={look}>
        {children}
      </RadioGroup>
    )
  return (
    <div role="group" aria-label={label} className={look}>
      {children}
    </div>
  )
}

/** The mark at a choice's start: a filled middle for one of several, a tick for any of several. */
export function ChoiceMark({ on, multiple = false }: { on: boolean; multiple?: boolean }) {
  if (multiple) return <Tick checked={on} />
  return (
    <span aria-hidden className={cx('grid size-5.5 shrink-0 place-items-center rounded-sm border-2 bg-raised', on ? 'border-accent' : 'border-outline')}>
      {on && <span className="size-2.5 rounded-xs bg-accent" />}
    </span>
  )
}

export function Choice({
  checked,
  label,
  note,
  disabled,
  multiple = false,
  trailing,
  onSelect
}: {
  checked: boolean
  label: ReactNode
  note?: ReactNode
  disabled?: boolean
  multiple?: boolean
  /** Something after the words, such as a field that goes with the choice. */
  trailing?: ReactNode
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role={multiple ? 'checkbox' : 'radio'}
      aria-checked={checked}
      disabled={disabled}
      onClick={onSelect}
      className={cx('flex w-full min-w-0 items-start gap-3 rounded-md px-3 py-2.5 text-left transition-colors disabled:opacity-55', checked ? 'bg-accent-soft text-on-accent-soft' : 'enabled:hover:bg-hover')}
    >
      <ChoiceMark on={checked} multiple={multiple} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{label}</span>
        {note && <span className={cx('text-sm', !checked && 'text-ink-2')}>{note}</span>}
      </span>
      {trailing}
    </button>
  )
}
