/**
 * How a conversation looks wherever there is one: the assistant, its side panel, a brief's questions
 * and Terra Code. Words sit straight on the page; only what the person said, and what needs a look or
 * an answer, has a fill of its own.
 *
 * The `sc-` names draw nothing themselves: they're what the assistant's other looks (sc://design, in
 * packages/ui/src/design.css) take hold of, as SAID, REPLY, ASKED and LOG are in the page and the side panel alike.
 */

/** The message box: a text box with a row of buttons in its foot. The whole box shows the focus. */
export const BOX = 'sc-chat-box @container relative flex flex-col rounded-lg border border-outline bg-raised has-[textarea:focus-visible]:outline-3 has-[textarea:focus-visible]:outline-focus-ring'
export const BOX_TEXT = 'w-full resize-none bg-transparent px-4 pt-3.5 text-ink outline-none [field-sizing:content] disabled:cursor-default'
export const BOX_FOOT = 'flex items-center gap-1 px-2 pb-2 @max-[20rem]:flex-wrap'
/** A plain button in the box. In dark the box is that button's own colour, so it takes a see-through fill, which shows on both. */
export const ON_BOX = 'bg-press! hover:bg-soft-hover!'
/** Between its two ends. In a very narrow box, as beside a report, what follows goes on a row of its own. */
export const BOX_GAP = 'min-w-0 flex-1 @max-[20rem]:basis-full'

/** A button in that foot which opens a menu: a word and a chevron, or an icon alone. */
export const BOX_BUTTON = 'flex h-9 min-w-0 items-center gap-1.5 rounded-sm px-2 text-sm whitespace-nowrap text-ink-nav transition-colors hover:bg-hover aria-expanded:bg-hover disabled:pointer-events-none disabled:opacity-50'

/** What the person said, at the right. */
export const SAID = 'sc-said rounded-lg bg-soft px-4 py-2.5 [overflow-wrap:anywhere]'

/** Round that message and its buttons, round each reply, and round the whole conversation. */
export const ASKED = 'sc-asked'
export const REPLY = 'sc-reply'
export const LOG = 'sc-log'

/** A line that says what was done, and opens to show it (searches, commands, thinking). */
export const FOLD = 'flex min-h-9 w-fit max-w-full items-center gap-2 rounded-md px-2.5 -mx-2.5 text-left text-ink-2 transition-colors hover:bg-hover aria-expanded:text-ink'

/** What it opens to, indented under the line. */
export const FOLD_BODY = 'sc-scroll-quiet flex max-h-72 flex-col gap-1.5 overflow-y-auto pt-1 pb-2 pl-6.5 text-sm text-ink-2'

/** Something in the conversation with a job of its own: a plan, a question, files made, a step to allow. */
export const CHAT_CARD = 'sc-card flex flex-col gap-3 rounded-lg bg-panel p-5'

/** Code, a command or a file's text inside any of these. */
export const CODE_BLOCK = 'sc-scroll-quiet overflow-auto rounded-md bg-soft px-3 py-2 font-mono text-xs whitespace-pre-wrap text-ink [overflow-wrap:anywhere]'

/** The small buttons under a message or a reply, shown under the pointer, for the keyboard, and on touch. */
export const UNDER_MESSAGE = 'flex h-8 items-center [@media(hover:none)]:opacity-100'

/** Something that goes with the message, in the box above the words or over what was sent. */
export const ATTACHED = 'flex min-w-0 max-w-64 items-center gap-2 rounded-sm bg-soft text-sm'

/** Opens what a reply made (a report, a file) beside the conversation. */
export const MADE = 'sc-card group flex w-full items-center gap-3 rounded-lg bg-panel p-3 text-left transition-colors enabled:hover:bg-soft aria-pressed:bg-accent-soft disabled:cursor-default'
export const MADE_ICON = 'grid size-10 shrink-0 place-items-center rounded-sm bg-raised text-accent-ink'

/** A pane beside the conversation: a frame of the sidebar's colour round a white sheet, with no lines. */
/** With no room beside the chat, it covers it. */
export const PANE = '@container/pane relative flex min-w-0 shrink flex-col bg-sidebar @max-[52rem]/assistant:absolute @max-[52rem]/assistant:inset-0 @max-[52rem]/assistant:z-30 @max-[52rem]/assistant:w-auto!'
export const PANE_HEAD = 'relative flex min-h-14 shrink-0 flex-wrap items-center justify-end gap-1 py-2 pr-2 pl-5'
/** Its name, which gives way first. A report says its own just below, so a narrow one leaves it out (`PANE_TITLE_EXTRA`). */
export const PANE_TITLE = 'min-w-10 flex-[1_1_0] truncate text-md font-semibold'
export const PANE_TITLE_EXTRA = '@max-[36rem]/pane:hidden'
/** The versions of what's in it, to step through. */
export const PANE_VERSIONS = 'flex shrink-0 items-center justify-center gap-1 pb-2 text-sm text-ink-2 tabular-nums'
/** One line to ask for a change to it, at the foot. */
export const ASK_LINE = 'flex min-h-11 items-center gap-1 rounded-md border border-outline bg-raised pr-1 pl-3.5 has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-focus-ring'
export const ASK_LINE_TEXT = 'h-10 min-w-0 flex-1 bg-transparent text-ink outline-none select-text'
