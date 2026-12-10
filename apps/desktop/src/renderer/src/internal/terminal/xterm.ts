import type { Terminal } from '@xterm/xterm'
import { parseTerminalAsk, TERMINAL_ASK_OSC } from '@scbrowser/shared'

/** The page's colours, so a terminal suits light and dark like everything else. */
export function themeColours() {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim()
  return {
    background: token('--sc-bg'),
    foreground: token('--sc-text'),
    cursor: token('--sc-text'),
    cursorAccent: token('--sc-bg'),
    selectionBackground: token('--sc-accent-soft') || 'rgba(64, 160, 160, 0.25)'
  }
}

export const monoFont = () => getComputedStyle(document.documentElement).getPropertyValue('--sc-font-mono').trim() || 'monospace'

/** Recolours the terminal when the page switches between light and dark. Returns how to stop. */
export function followTheme(terminal: Terminal): () => void {
  const recolour = new MutationObserver(() => (terminal.options.theme = themeColours()))
  recolour.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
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
        // Pipes can't pass on Ctrl C as an interrupt: the line typed so far is dropped.
        line = ''
        terminal.write('^C\r\n')
        send('\x03')
      } else if (char >= ' ' || char === '\t') {
        line += char
        terminal.write(char)
      }
    }
  }
}
