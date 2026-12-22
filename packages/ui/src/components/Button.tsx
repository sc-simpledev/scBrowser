import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cx } from '../cx'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /**
   * `primary` is the page's one main action, `ghost` is words alone, `danger` is words in red, and
   * `danger-fill` is the yes in a box that asks before something that can't be undone.
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-fill'
  /** 36, 44 or 52 px high. */
  size?: 'sm' | 'md' | 'lg'
}

const variants = {
  primary: 'sc-btn--primary',
  secondary: '',
  ghost: 'sc-btn--text',
  danger: 'sc-btn--danger',
  'danger-fill': 'sc-btn--danger-fill'
} as const

const sizes = { sm: 'sc-btn--sm', md: '', lg: 'sc-btn--lg' } as const

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...rest }, ref) {
  return <button ref={ref} type={type} className={cx('sc-btn sc-no-drag shrink-0', variants[variant], sizes[size], className)} {...rest} />
})
