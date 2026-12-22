import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cx } from '../cx'
import { Icon } from './Icon'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} spellCheck={false} className={cx('sc-input', className)} {...rest} />
})

/** A text box of several lines, styled as `Input`. */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx('sc-input', className)} {...rest} />
})

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} className={cx('sc-input sc-select', className)} {...rest} />
})

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}

export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className="sc-switch disabled:pointer-events-none" />
}

interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  /** What it's for, beside the box; also its accessible name. */
  children: ReactNode
  /** A quieter line under the label. */
  hint?: ReactNode
  disabled?: boolean
  className?: string
}

/** The tick box by itself, for a row that is its own label. `checked` alone draws it without an input. */
export function Tick({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden className={cx('grid size-5.5 shrink-0 place-items-center rounded-sm', checked ? 'bg-accent text-on-accent' : 'border-2 border-outline bg-raised')}>
      {checked && <Icon name="tick" size={14} />}
    </span>
  )
}

/** A tick box and its words. A real input underneath, so it takes the keyboard and Playwright's `check()`. */
export function Checkbox({ checked, onChange, children, hint, disabled, className }: CheckboxProps) {
  return (
    <label className={cx('flex min-w-0 items-start gap-2.5 text-sm text-ink', disabled ? 'opacity-50' : 'cursor-pointer', className)}>
      <span className="sc-tick">
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <Icon name="tick" size={14} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span>{children}</span>
        {hint && <span className="text-xs text-ink-2">{hint}</span>}
      </span>
    </label>
  )
}
