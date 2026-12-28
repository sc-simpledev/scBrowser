import type { Terminal } from '@xterm/xterm'
import { parseTerminalAsk, terminalWebLinksInCells, TERMINAL_ASK_OSC, type TerminalCell } from '@scbrowser/shared'

/** The page's colours, so a terminal suits light and dark like everything else. */
function themeColours() {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim()
  return {
    background: token('--sc-sidebar'),
    foreground: token('--sc-ink'),
    cursor: token('--sc-ink'),
    cursorAccent: token('--sc-sidebar'),
    selectionBackground: token('--sc-accent-soft') || 'rgba(64, 160, 160, 0.25)'
  }
}

const monoFont = () => getComputedStyle(document.documentElement).getPropertyValue('--sc-font-mono').trim() || 'monospace'

/** How every terminal looks. Programs pick their colours for a dark screen: one that wouldn't read on this one, as yellow on white, is made darker or lighter. */
export const terminalLook = () => ({ fontFamily: monoFont(), lineHeight: 1.25, cursorBlink: true, theme: themeColours(), minimumContrastRatio: 4.5 })

/** Recolours the terminal when the page switches between light and dark. Returns how to stop. */
export function followTheme(terminal: Terminal): () => void {
  // Light or dark, and the colours of the look from sc://design.
  const recolour = new MutationObserver(() => (terminal.options.theme = themeColours()))
  recolour.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent', 'class', 'style'] })
  return () => recolour.disconnect()
}

/** The last lines on screen and above, without the blank ones at the end. */
export function printedLines(terminal: Terminal | null, count: number): string {
  const buffer = terminal?.buffer.active
  if (!buffer) return ''
  const lines: string[] = []
  for (let i = Math.max(0, buffer.length - count); i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
  while (lines.length && !lines.at(-1)!.trim()) lines.pop()
  return lines.join('\n').trim()
}

/**
 * What `terra` asks, signed with this terminal's token: anything else printed in that form (a file
 * shown, a program's output) is ignored, and nothing it asks is ever sent by itself.
 */
export function listenForTerra(terminal: Terminal, token: () => string, onAsk: (ask: { folder: string; text: string }) => void): { dispose: () => void } {
  return terminal.parser.registerOscHandler(TERMINAL_ASK_OSC, (data) => {
    const ask = parseTerminalAsk(data, token())
    if (ask) onAsk(ask)
    return true
  })
}

/**
 * Plain pipes (Windows) have no terminal to show what's typed or let it be changed, so the page does,
 * a line at a time: Enter sends the line. Shells that print each line they read again (cmd) have the
 * page's copy taken back first, so it shows once. Returns what to do with each key.
 */
export function pipeLineEditor(terminal: Terminal, send: (data: string) => void, shellEchoes: boolean): (data: string) => void {
  let line = ''
  return (data) => {
    // Arrow keys and the like: there's nothing here to move through.
    if (data.startsWith('\x1b')) return
    for (const char of data) {
      if (char === '\r' || char === '\n') {
        if (shellEchoes) terminal.write('\b \b'.repeat([...line].length))
        else terminal.write('\r\n')
        send(`${line}\r`)
        line = ''
      } else if (char === '\x7f' || char === '\b') {
        if (line) {
          line = [...line].slice(0, -1).join('')
          terminal.write('\b \b')
        }
      } else if (char === '\x03') {
        // Pipes can't pass on Ctrl C as an interrupt: the line typed so far is dropped, and nothing is
        // sent, as the shell would take the character for the first letter of the next command.
        line = ''
        terminal.write('^C\r\n')
      } else if (char >= ' ' || char === '\t') {
        line += char
        terminal.write(char)
      }
    }
  }
}

/** The most rows one wrapped line is read across for links, so a huge minified blob stays quick. */
const MAX_WRAPPED_ROWS = 64

/**
 * Web addresses the terminal prints become links: Ctrl+click (⌘ on a Mac) opens one in a new tab,
 * never anything else, as a link printed by a program could point anywhere (1.1.7). A long address
 * that wrapped onto the next row is one link, and links after wide characters land on their cells.
 */
export function addWebLinks(terminal: Terminal, open: (url: string) => void): { dispose: () => void } {
  return terminal.registerLinkProvider({
    provideLinks: (y, callback) => {
      const buffer = terminal.buffer.active
      let first = y - 1
      while (first > 0 && y - 1 - first < MAX_WRAPPED_ROWS && buffer.getLine(first)?.isWrapped) first--
      const rows: TerminalCell[][] = []
      for (let at = first; rows.length < MAX_WRAPPED_ROWS * 2; at++) {
        const line = buffer.getLine(at)
        if (!line || (at > first && !line.isWrapped)) break
        const cells: TerminalCell[] = []
        for (let x = 0; x < line.length; x++) {
          const cell = line.getCell(x)
          if (cell) cells.push({ chars: cell.getChars(), width: cell.getWidth() })
        }
        rows.push(cells)
      }
      const found = terminalWebLinksInCells(rows)
        .map((link) => ({ ...link, start: { x: link.start.x, y: link.start.y + first }, end: { x: link.end.x, y: link.end.y + first } }))
        .filter((link) => link.start.y <= y && link.end.y >= y)
      callback(
        found.length === 0
          ? undefined
          : found.map((link) => ({
              range: { start: link.start, end: link.end },
              text: link.url,
              decorations: { pointerCursor: true, underline: true },
              activate: (event: MouseEvent) => {
                if (event.ctrlKey || event.metaKey) open(link.url)
              }
            }))
      )
    }
  })
}
