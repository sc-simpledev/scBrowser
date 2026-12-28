/** A conversation as last drawn: which one, how tall it and what shows of it were, and how many messages of the person's it had. */
export interface DrawnLog {
  log: HTMLElement
  height: number
  view: number
  said: number
}

/** How many messages in a conversation are the person's. */
export const saidIn = (turns: readonly { role: string }[]): number => turns.filter(({ role }) => role === 'user').length

/**
 * Keeps the newest message in sight as a conversation grows, or gives up some of its room to what's under it,
 * unless the person has scrolled up to read. One just sent is always shown, as is the end of a conversation
 * drawn anew. Where they were is told from how tall it all was before, as a long answer that comes in one piece
 * would put its end far away from anybody.
 */
export function followEnd(log: HTMLElement, said: number, drawn: DrawnLog | null): DrawnLog {
  if (drawn?.log !== log || said > drawn.said || drawn.height - log.scrollTop - drawn.view < 160) log.scrollTop = log.scrollHeight
  return { log, height: log.scrollHeight, view: log.clientHeight, said }
}
