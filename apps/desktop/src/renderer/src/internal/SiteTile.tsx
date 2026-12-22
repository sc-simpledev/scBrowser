import { useState } from 'react'
import { cx } from '@scbrowser/ui'

/** A page's own icon where it has one, else the first letter of its name, at the start of a row. */
export function SiteTile({ name, icon, className }: { name: string; icon?: string | null; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span aria-hidden className={cx('grid size-8 shrink-0 place-items-center overflow-hidden rounded-sm bg-accent-soft text-sm font-semibold text-on-accent-soft', className)}>
      {icon && broken !== icon ? <img src={icon} alt="" className="size-4.5 object-contain" onError={() => setBroken(icon)} /> : (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '·').toUpperCase()}
    </span>
  )
}
