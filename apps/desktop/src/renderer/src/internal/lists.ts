/**
 * How every list on scTerra's own pages looks: rows on the page itself with no box or lines, a pale
 * fill on the one under the pointer, and that row's buttons shown only then.
 */

export const LIST = 'flex flex-col'

/** One row. A link stretched over it (`ROW_LINK`) opens it; buttons sit above that link. */
export const ROW = 'group relative flex min-h-14 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-panel focus-within:bg-panel'

/** A row's main link, stretched over the whole row, under its buttons. */
export const ROW_LINK = "truncate after:absolute after:inset-0 after:content-['']"

/** A row's two lines, and what stands at its end (a time, a size). */
export const ROW_TEXT = 'flex min-w-0 flex-1 flex-col'
export const ROW_TITLE = 'block truncate text-md font-medium'
export const ROW_META = 'block truncate text-sm text-ink-2'
export const ROW_END = 'shrink-0 text-ink-2 tabular-nums'

/** A row's buttons: shown on the row under the pointer or keyboard, and while one of its menus is open. */
export const ON_HOVER = 'relative flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100'

/** The quiet name over a run of rows, such as a day. */
export const LIST_LABEL = 'px-2 text-sm font-regular leading-normal tracking-normal text-ink-2'

/** A row in a panel (`Card`): lined up with its title, with a lighter fill than the panel's. */
export const CARD_ROW = 'group relative -mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-raised focus-within:bg-raised'
