/**
 * How Terra Code's own parts look. It's a working tool, so its lines are smaller and closer than other
 * pages'; what it shares with the chat (the box, bubbles, cards, lines that open) is in shared/chatLook.ts.
 */

/** A line in the session panel or over the message box: an icon, words, and something at the end. */
export const LINE = 'flex min-h-9 min-w-0 items-center gap-2 rounded-md px-2.5 text-left text-sm'

/** The same as a button, on the page or sidebar. On a panel its fill is the lighter one, `ON_PANEL`. */
export const LINE_BUTTON = `${LINE} transition-colors enabled:hover:bg-hover`
export const ON_PANEL = 'enabled:hover:bg-raised!'

/** What a line opens to, indented to its words. */
export const FOLDED = 'flex min-w-0 flex-col pl-6.5'

/** A button or menu in the bar over the conversation. */
export const BAR_BUTTON = 'flex h-9 max-w-full min-w-0 items-center gap-1.5 rounded-md px-2.5 text-sm text-ink-nav transition-colors hover:bg-hover aria-expanded:bg-hover'

/** A name typed over in its own place. */
export const INLINE_INPUT = 'sc-input h-9! min-w-0 flex-1 px-2.5! text-sm'

/** The two kinds of small print: something to know, and something wrong. */
export const NOTE = 'text-sm text-ink-2'
export const PROBLEM = 'text-sm text-danger [overflow-wrap:anywhere]'

/** Buttons of a row, shown under the pointer, for the keyboard, and on touch. The row is `group`. */
export const ROW_BUTTONS = 'flex shrink-0 items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100'
