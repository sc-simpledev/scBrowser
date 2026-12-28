import { cx } from '../cx'
import { RadioGroup } from './RadioGroup'

/** One of two to four options side by side, the chosen one filled. `fill` stretches them to share the width evenly. */
export function Segmented<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
  disabled,
  fill = true,
  size = 'md'
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (value: T) => void
  disabled?: boolean
  fill?: boolean
  size?: 'sm' | 'md'
}) {
  return (
    <RadioGroup label={label} disabled={disabled} className={cx('sc-seg', size === 'sm' && 'sc-seg--sm', fill && 'flex', disabled && 'opacity-50')}>
      {options.map(([option, text]) => (
        <button key={String(option)} type="button" role="radio" aria-checked={value === option} disabled={disabled} onClick={() => onChange(option)}>
          {text}
        </button>
      ))}
    </RadioGroup>
  )
}
