/** Where letters mean something already: boxes to type in, and lists and menus that jump to a letter. */
const TAKES_LETTERS = 'input, textarea, select, [contenteditable], [role=menu], [role=listbox], [role=slider], [role=dialog]'

/** Whether a key is the start of a word typed with nothing to type in, which a new tab sends to its search box. */
export function startsTyping(e: KeyboardEvent): boolean {
  // AltGr is how some keyboards write @ and €, and says Ctrl and Alt on Windows.
  const shortcut = (e.ctrlKey || e.altKey || e.metaKey) && !e.getModifierState('AltGraph')
  // An input method's keys, and an accent waiting for its letter, start a word as well. Space scrolls, and presses the button it's on.
  const letter = (e.key.length === 1 && e.key !== ' ') || e.key === 'Process' || e.key === 'Dead'
  return letter && !shortcut && !e.defaultPrevented && !(e.target as Partial<Element> | null)?.closest?.(TAKES_LETTERS)
}
