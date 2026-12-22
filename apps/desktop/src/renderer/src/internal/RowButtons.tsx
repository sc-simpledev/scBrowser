import type { ReactNode } from 'react'
import { cx } from '@scbrowser/ui'
import { ON_HOVER } from './lists'

/** For a button in sight on a panel's row (`CARD_ROW`): the row lights up in the button's own colour, so the button steps on from it. */
export const ON_LIT_ROW = 'group-focus-within:bg-hover group-hover:bg-hover hover:bg-press'

/**
 * The buttons at the end of a list's row: `children` show on the row under the pointer or keyboard, and
 * `kept` stay in sight after them. A narrow window has no room to hold a gap open for hidden buttons,
 * so there they lie over the end of the row's words, on the row's own fill.
 */
export function RowButtons({ kept, panel, children }: { kept?: ReactNode; /** The row is a panel's (`CARD_ROW`). */ panel?: boolean; children: ReactNode }) {
  return (
    <div className="relative flex shrink-0 items-center gap-3 self-stretch">
      <div className={cx(ON_HOVER, 'max-[720px]:absolute max-[720px]:inset-y-0 max-[720px]:right-full max-[720px]:w-max max-[720px]:px-2', panel ? 'max-[720px]:bg-raised' : 'max-[720px]:bg-panel')}>{children}</div>
      {kept}
    </div>
  )
}
