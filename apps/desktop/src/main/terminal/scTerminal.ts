import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { runsThroughHelper, TERMINAL_ASK_MAX, TERMINAL_ASK_OSC, type TerminalSudo } from '@scbrowser/shared'
import { HELPER_PATH } from '../system/adminRights'
import { commandEnv } from '../ai/coderTools'
import type { TerminalLaunch } from '../ai/coderTerminal'

/**
 * scTerminal's own commands, put first on the PATH of its shells (and Terra Code's terminal drawer):
 * `sudo`, which does what Settings › scTerminal says, and `terra`, which asks Terra Code.
 */

/** What the sudo wrapper reads each time, so a change in Settings applies at once: system, off or helper. */
export const sudoMode = (level: TerminalSudo): 'system' | 'off' | 'helper' => (runsThroughHelper(level) ? 'helper' : level)

/**
 * The sudo wrapper. "helper" runs the command through scTerra's admin helper, which asks (or not) as
 * root's own file says; anything it can't do that way (another user, sudo's own options) goes to the
 * computer's sudo as before. Only scTerminal's shells find it: other terminals still have the real one.
 */
export const SUDO_WRAPPER = `#!/bin/bash
# scTerminal's sudo. Settings › scTerminal in scTerra says what it does; the real one is $real.
real=/usr/bin/sudo
[ -x "$real" ] || real=$(PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin command -v sudo) || { echo "sudo: this computer has no sudo." >&2; exit 1; }
mode=$(cat "\${SCTERRA_TERMINAL_DIR:-/nonexistent}/sudo-mode" 2>/dev/null)
case "$mode" in
  off) echo "sudo is turned off in scTerminal (scTerra › Settings › scTerminal)." >&2; exit 1 ;;
  helper) ;;
  *) exec "$real" "$@" ;;
esac
helper=${HELPER_PATH}
given=("$@")
shell=
while [ $# -gt 0 ]; do
  case "$1" in
    --) shift; break ;;
    -E|-H|-n|-S|-P|--preserve-env|--set-home|--non-interactive|--stdin|--preserve-groups) shift ;;
    -s|--shell) shell=plain; shift ;;
    -i|--login) shell=login; shift ;;
    -u|--user) case "\${2:-}" in root|0|'#0') shift 2 ;; *) exec "$real" "\${given[@]}" ;; esac ;;
    -uroot|-u0|--user=root|--user=0) shift ;;
    -*) exec "$real" "\${given[@]}" ;;
    *) break ;;
  esac
done
level=$("$real" -n "$helper" terminal-level 2>/dev/null)
case "$level" in
  allow|ask|password) ;;
  *) echo "scTerminal: scTerra's admin rights don't cover sudo here any more, so this is your computer's sudo." >&2; exec "$real" "\${given[@]}" ;;
esac
if [ -n "$shell" ]; then
  if [ $# -eq 0 ]; then
    if [ "$shell" = login ]; then set -- /bin/bash -l; else set -- /bin/bash; fi
  else
    set -- /bin/bash -c "$*"
  fi
fi
[ $# -gt 0 ] || { echo "usage: sudo command [arguments]" >&2; exit 1; }
exec "$real" -n "$helper" run "$PWD" "$@"
`

/**
 * \`terra\`: opens Terra Code in this folder, with a question in its box if one's given (and whatever
 * was piped in). It prints an escape sequence that scTerminal's page reads, signed with a token only
 * this terminal's shells were given, so text a file or program merely prints can't pass for it. The
 * question is put in the box, never sent: the person reads it and presses Enter.
 */
export const TERRA_COMMAND = `#!/bin/bash
# Asks Terra Code from scTerminal: terra on its own opens it here; terra why does this fail? puts that in its box.
# Piped in, as in npm test 2>&1 | terra what broke?, what came through goes with it.
[ -n "\${SCTERRA_TERMINAL_TOKEN:-}" ] || { echo "terra works in scTerminal (sc://terminal) and Terra Code's terminal." >&2; exit 1; }
text="$*"
if [ ! -t 0 ]; then
  piped=$(head -c ${TERMINAL_ASK_MAX})
  [ -n "$piped" ] && text=$(printf '%s\\n\\n\`\`\`\\n%s\\n\`\`\`' "$text" "$piped")
fi
payload=$(printf '%s\\n%s\\n%s' "$SCTERRA_TERMINAL_TOKEN" "$PWD" "$text" | base64 | tr -d '\\n')
printf '\\033]${TERMINAL_ASK_OSC};%s\\007' "$payload" 2>/dev/null >/dev/tty || printf '\\033]${TERMINAL_ASK_OSC};%s\\007' "$payload"
echo "Opening Terra Code in $PWD"
`

/**
 * bash reads this in place of ~/.bashrc (and still reads /etc/bash.bashrc where it does), then puts
 * scTerminal's commands first again, as the person's own settings may have added folders before them.
 */
export const BASH_RC = `# scTerminal: your own settings, then scTerminal's sudo and terra ahead of everything else.
[ -f ~/.bashrc ] && . ~/.bashrc
__scterra_bin="$SCTERRA_TERMINAL_DIR/bin"
PATH=":$PATH:"
PATH="\${PATH//:$__scterra_bin:/:}"
PATH="$__scterra_bin\${PATH%:}"
unset __scterra_bin
`

export interface TerminalFiles {
  dir: string
  bin: string
  rc: string
}

/** Writes scTerminal's commands into scTerra's own folder (every start, so an update's newer ones take over). */
export async function writeTerminalFiles(userData: string, level: TerminalSudo): Promise<TerminalFiles> {
  const dir = join(userData, 'terminal')
  const bin = join(dir, 'bin')
  await mkdir(bin, { recursive: true, mode: 0o700 })
  const rc = join(dir, 'bashrc')
  await writeSudoMode(dir, level)
  await Promise.all([
    writeFile(join(bin, 'sudo'), SUDO_WRAPPER, { mode: 0o755 }),
    writeFile(join(bin, 'terra'), TERRA_COMMAND, { mode: 0o755 }),
    writeFile(rc, BASH_RC, { mode: 0o644 })
  ])
  return { dir, bin, rc }
}

/** Tells the wrapper how sudo works now. */
export async function writeSudoMode(dir: string, level: TerminalSudo): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(join(dir, 'sudo-mode'), `${sudoMode(level)}\n`, { mode: 0o644 })
}

/** What a shell is started with: bash reads scTerminal's rc file; any other shell gets the PATH alone. */
export function shellArgs(shell: string, rc: string): string[] {
  return basename(shell) === 'bash' ? ['--rcfile', rc, '-i'] : ['-i']
}

/** The shell's environment additions: scTerminal's commands first on the PATH, and the token `terra` signs with. */
export function terminalEnv(files: TerminalFiles, token: string, path = process.env.PATH ?? ''): Record<string, string> {
  return { SCTERRA_TERMINAL_DIR: files.dir, SCTERRA_TERMINAL_TOKEN: token, PATH: `${files.bin}${path ? `:${path}` : ''}` }
}

export const newTerminalToken = () => randomBytes(18).toString('base64url')

/**
 * Everything a terminal needs to start with scTerminal's commands, and the token its `terra` signs
 * with. Windows has neither (cmd.exe or PowerShell as they come), only the shell to use.
 */
export async function prepareTerminal(userData: string, level: TerminalSudo, windowsShell: 'cmd' | 'powershell'): Promise<{ launch: TerminalLaunch; token: string }> {
  const token = newTerminalToken()
  if (process.platform === 'win32') return { launch: { windowsShell }, token: '' }
  try {
    const files = await writeTerminalFiles(userData, level)
    return { launch: { env: terminalEnv(files, token, commandEnv().PATH ?? ''), args: (shell) => shellArgs(shell, files.rc) }, token }
  } catch {
    // scTerra's folder can't be written (full, or read-only): a plain shell is better than none.
    return { launch: {}, token: '' }
  }
}

/**
 * The folder a shell is in now: Linux says in /proc; elsewhere it isn't known. `pid` is the process
 * scTerra started (Python's pty helper, or `script`), whose child is the shell.
 */
export async function shellFolder(pid: number, proc = '/proc'): Promise<string | null> {
  if (process.platform !== 'linux' && proc === '/proc') return null
  const child = await firstChild(pid, proc)
  for (const candidate of child ? [child, pid] : [pid]) {
    try {
      const folder = await readlink(join(proc, String(candidate), 'cwd'))
      if (folder) return folder.replace(/ \(deleted\)$/, '')
    } catch {
      // Gone, or not ours to read.
    }
  }
  return null
}

async function firstChild(pid: number, proc: string): Promise<number | null> {
  try {
    const listed = (await readFile(join(proc, String(pid), 'task', String(pid), 'children'), 'utf8')).trim().split(/\s+/)[0]
    if (listed && /^\d+$/.test(listed)) return Number(listed)
  } catch {
    // Kernels without the children list: the slower look through every process below.
  }
  if (!existsSync(proc)) return null
  const { readdir } = await import('node:fs/promises')
  for (const entry of await readdir(proc).catch(() => [] as string[])) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = await readFile(join(proc, entry, 'stat'), 'utf8')
      // The parent is the second field after the name, which may hold spaces and brackets.
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
      if (parent === pid) return Number(entry)
    } catch {
      // Ended while being read.
    }
  }
  return null
}
