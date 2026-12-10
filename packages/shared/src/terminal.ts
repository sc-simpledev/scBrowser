/**
 * scTerminal (sc://terminal): a terminal in a tab, with Terra Code beside it. On Linux, sudo in it can
 * run through scTerra's admin helper (Remember admin rights), as root, the way the person chose here.
 */

/** How sudo works in scTerminal. */
export type TerminalSudo = 'system' | 'ask' | 'password' | 'allow' | 'off'

export const TERMINAL_SUDO_LEVELS: readonly TerminalSudo[] = ['system', 'ask', 'password', 'allow', 'off']

/** The levels scTerra's helper runs as root, which need Remember admin rights. Root's own file keeps which one. */
export type TerminalSudoHelper = 'ask' | 'password' | 'allow'

export const isTerminalSudo = (value: unknown): value is TerminalSudo => typeof value === 'string' && (TERMINAL_SUDO_LEVELS as readonly string[]).includes(value)

export const runsThroughHelper = (level: TerminalSudo): level is TerminalSudoHelper => level === 'ask' || level === 'password' || level === 'allow'

/** What each level is called, what it does, and what it costs. */
export const TERMINAL_SUDO_TEXT: Record<TerminalSudo, { label: string; hint: string; risk?: string }> = {
  system: { label: 'Your computer’s sudo', hint: 'As in any terminal: sudo asks for your Linux password, and its own rules apply.' },
  ask: {
    label: 'Ask me each time',
    hint: 'scTerra runs it as root once you answer y in the terminal. No password.',
    risk: 'A program running as you could answer the question itself, so this stops a slip, not a program.'
  },
  password: {
    label: 'Ask for an scTerminal password',
    hint: 'scTerra runs it as root once you type a password of your own, kept apart from your Linux one.',
    risk: 'Anything that learns this password can run commands as root through scTerra.'
  },
  allow: {
    label: 'Don’t ask',
    hint: 'scTerra runs sudo commands as root straight away.',
    risk: 'Any program running as you could run commands as root through scTerra too, with no password: the same as a sudo rule with NOPASSWD.'
  },
  off: { label: 'Off', hint: 'sudo is refused in scTerminal. Other terminals, and sudo by its full path, aren’t changed.' }
}

/** Where scTerminal's sudo stands on this computer. */
export interface TerminalSudoState {
  /** Linux and Macs have a sudo to wrap; only Linux has the helper. */
  supported: boolean
  /** Remember admin rights is on, so the helper's levels can be picked. */
  adminRights: boolean
  /** What's in effect: a helper level only while root's file says so. */
  level: TerminalSudo
  /** Why it isn't supported, or why the last change didn't happen. */
  reason?: string
}

/** A terminal just started: its id, how it runs, where, and the token its `terra` command signs with. */
export interface TerminalStarted {
  id: string
  kind: 'pty' | 'script' | 'pipes'
  folder: string
  shell: string
  token: string
}

/** The escape sequence `terra` prints to ask Terra Code: OSC 7337, scTerra's own number. */
export const TERMINAL_ASK_OSC = 7337

/** The longest question `terra` hands over, so a huge pipe doesn't become a huge draft. */
export const TERMINAL_ASK_MAX = 20_000

/**
 * Reads what `terra` printed: base64 of the terminal's token, the folder and the question, a line
 * each. Anything without the terminal's own token (text some file or program merely printed) is null.
 */
export function parseTerminalAsk(data: string, token: string): { folder: string; text: string } | null {
  if (!token || !/^[A-Za-z0-9+/=\s]{1,40000}$/.test(data)) return null
  let decoded: string
  try {
    const bytes = Uint8Array.from(atob(data.replace(/\s+/g, '')), (char) => char.charCodeAt(0))
    decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
  } catch {
    return null
  }
  const first = decoded.indexOf('\n')
  const second = first < 0 ? -1 : decoded.indexOf('\n', first + 1)
  if (second < 0 || decoded.slice(0, first) !== token) return null
  const folder = decoded.slice(first + 1, second)
  if (!folder || folder.length > 4096) return null
  return { folder, text: decoded.slice(second + 1).trim().slice(0, TERMINAL_ASK_MAX) }
}

/** The text put in Terra Code's box from what a terminal printed. */
export function terminalOutputSeed(printed: string, folder: string): string {
  return `Here's what the terminal printed in ${folder}:\n\`\`\`\n${printed}\n\`\`\`\n`
}

/** The address of scTerminal, opening in a folder if one is given. */
export const terminalUrl = (folder?: string | null) => (folder ? `sc://terminal/?folder=${encodeURIComponent(folder)}` : 'sc://terminal/')
