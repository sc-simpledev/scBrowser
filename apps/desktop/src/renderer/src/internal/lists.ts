/**
 * How every list on scTerra's own pages looks, as theme.html draws lists: rows in one box with
 * hairlines between them, and a row's buttons shown only under the pointer or keyboard.
 */

/** The box. No clipping, so a row's menu can hang below it. */
export const LIST = 'flex flex-col divide-y divide-border rounded-lg border border-border bg-surface'

/** One row. A link stretched over it (`ROW_LINK`) opens it; buttons sit above that link. */
export const ROW = 'group relative flex min-h-11 items-center gap-3 px-3 first:rounded-t-[inherit] last:rounded-b-[inherit] hover:bg-surface-hover focus-within:bg-surface-hover'

/** A row's main link, stretched over the whole row, under its buttons. */
export const ROW_LINK = "truncate after:absolute after:inset-0 after:content-['']"

/** A row's buttons: shown on the row under the pointer or keyboard, and while one of its menus is open. */
export const ON_HOVER = 'relative flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100'

/** A list's heading, in theme.html's small capitals. */
export const LIST_LABEL = 'text-sm font-semibold text-text'

/** A row in a `Card`: lined up with the card's title. */
export const CARD_ROW = ROW.replace(' px-3 ', ' px-5 ')

/** The rows of a list in a `Card`, which draws the box itself. */
export const CARD_LIST = 'flex flex-col divide-y divide-border'
