import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { TerminalEvent } from '@scbrowser/shared'
import { commandEnv, findProgram, killTree, windowsCommand } from './coderTools'
import { shellFolder } from '../terminal/scTerminal'

/**
 * A real terminal (a pseudo-terminal, so prompts, colours, Ctrl C and full-screen programs work)
 * without a native module: Python's own `pty`, which Linux and Macs have. It copies between the
 * terminal and its pipes, and takes "columns rows" lines on fd 3 to resize it. Anything after the
 * size is what the shell is started with (`-i` if nothing).
 */
export const PTY_HELPER = String.raw`
import os, pty, sys, select, struct, fcntl, termios, signal
shell, cols, rows = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
args = sys.argv[4:] or ['-i']
pid, fd = pty.fork()
if pid == 0:
    os.execvp(shell, [shell] + args)
def size(c, r):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
def out(data):
    while data:
        data = data[os.write(1, data):]
size(cols, rows)
# What's typed waits here until the shell takes it. Written all at once, a long paste stopped the
# terminal for good: this waited for the shell to read, and the shell for this to take its output.
os.set_blocking(fd, False)
watch, pending, typed = [fd, 0, 3], b'', b''
while True:
    try:
        ready, room = select.select(watch, [fd] if typed else [], [])[:2]
    except InterruptedError:
        continue
    if fd in ready:
        try:
            data = os.read(fd, 65536)
        except BlockingIOError:
            data = None
        except OSError:
            data = b''
        if data == b'':
            break
        out(data or b'')
    if fd in room:
        try:
            typed = typed[os.write(fd, typed[:4096]):]
        except BlockingIOError:
            pass
        except OSError:
            break
    if 0 in ready:
        data = os.read(0, 65536)
        if not data:
            os.kill(pid, signal.SIGHUP)
            break
        typed += data
    if 3 in ready:
        data = os.read(3, 256)
        if not data:
            watch.remove(3)
        pending += data
        while b'\n' in pending:
            line, pending = pending.split(b'\n', 1)
            try:
                c, r = (int(part) for part in line.split())
                size(c, r)
                os.kill(pid, signal.SIGWINCH)
            except (ValueError, OSError):
                pass
try:
    status = os.waitpid(pid, 0)[1]
    sys.exit(os.waitstatus_to_exitcode(status))
except ChildProcessError:
    sys.exit(0)
`

/** The longest paste a terminal takes at once. A longer one is a file to copy instead. */
export const MAX_TERMINAL_PASTE = 5_000_000

/** How the terminal is run here: a real one through Python, `script` without resizing, or plain pipes on Windows. */
export type TerminalKind = 'pty' | 'script' | 'pipes'

interface Session {
  child: ChildProcess
  owner: WebContents
  kind: TerminalKind
  folder: string
}

/** How a terminal starts beyond its folder and size: what's added to its environment, and the shell's arguments. */
export interface TerminalLaunch {
  env?: Record<string, string>
  /** For the shell found ($SHELL); `-i` when not given. */
  args?: (shell: string) => string[]
  /** Windows: cmd.exe for scTerminal, PowerShell for Terra Code's drawer. */
  windowsShell?: 'cmd' | 'powershell'
}

const clampSize = (value: number, max: number) => Math.max(2, Math.min(max, Math.round(value) || 2))
/** One word for sh, whatever it holds. */
const shellQuote = (word: string) => `'${word.replace(/'/g, `'\\''`)}'`

/** Terminals opened from Terra Code, each in the project folder, ended with the page that opened them. */
export class CoderTerminals {
  private readonly sessions = new Map<string, Session>()

  start(owner: WebContents, cwd: string, cols: number, rows: number, launch: TerminalLaunch = {}): { id: string; kind: TerminalKind; shell: string } {
    const id = randomUUID()
    const env = { ...commandEnv(), TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'scTerra', ...launch.env }
    const c = clampSize(cols, 500)
    const r = clampSize(rows, 200)
    let child: ChildProcess
    let kind: TerminalKind
    let shell: string
    if (process.platform === 'win32') {
      kind = 'pipes'
      if (launch.windowsShell === 'cmd') {
        shell = process.env.ComSpec || 'cmd.exe'
        // UTF-8, so names and output in any language come through as they are.
        child = spawn(shell, ['/K', 'chcp 65001 >nul'], { cwd, env, windowsHide: true })
      } else {
        shell = findProgram('pwsh') ?? 'powershell.exe'
        // In UTF-8 too: over pipes PowerShell reads and writes in the console's code page, which cmd sets first.
        const { file, args, windowsVerbatimArguments } = windowsCommand(`chcp 65001 >nul & "${shell}" -NoLogo`)
        child = spawn(file, args, { cwd, env, windowsHide: true, windowsVerbatimArguments })
      }
    } else {
      shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
      const shellArgs = launch.args?.(shell) ?? ['-i']
      const python = findProgram('python3')
      if (python) {
        kind = 'pty'
        child = spawn(python, ['-c', PTY_HELPER, shell, String(c), String(r), ...shellArgs], { cwd, env, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
      } else {
        kind = 'script'
        const args = process.platform === 'darwin' ? ['-q', '/dev/null', shell, ...shellArgs] : ['-qfc', `stty cols ${c} rows ${r}; exec ${[shell, ...shellArgs].map(shellQuote).join(' ')}`, '/dev/null']
        child = spawn('script', args, { cwd, env })
      }
    }
    const session: Session = { child, owner, kind, folder: cwd }
    this.sessions.set(id, session)
    const send = (event: TerminalEvent) => {
      if (!owner.isDestroyed()) owner.send('coder:terminal', event)
    }
    const data = (chunk: string) => send({ id, type: 'data', data: chunk })
    // Decoded as streams, as a letter of more than one byte can arrive in two pieces.
    child.stdout?.setEncoding('utf8').on('data', data)
    child.stderr?.setEncoding('utf8').on('data', data)
    // Typing just as the shell exits writes to a closed pipe (EPIPE), which unheard would crash the app.
    child.stdin?.on('error', () => undefined)
    const control = child.stdio[3] as NodeJS.WritableStream | null | undefined
    control?.on('error', () => undefined)
    // A terminal never outlives the page that opened it.
    const end = () => this.stop(id)
    owner.once('destroyed', end)
    owner.once('did-navigate', end)
    let ended = false
    const finish = (code: number | null) => {
      if (ended) return
      ended = true
      this.sessions.delete(id)
      // Many terminals opened and closed on one page mustn't pile up listeners on it.
      owner.removeListener('destroyed', end)
      owner.removeListener('did-navigate', end)
      send({ id, type: 'exit', code })
    }
    child.on('error', (error) => {
      send({ id, type: 'data', data: `\r\nCouldn't start the terminal: ${error.message}\r\n` })
      // One that never started has no exit to report, so the page would wait on it for good.
      if (child.pid === undefined) finish(null)
    })
    child.on('exit', (code) => finish(code))
    return { id, kind, shell }
  }

  /** The folder the shell is in now, where the system says (Linux), else the one it started in. */
  async folder(owner: WebContents, id: string): Promise<string | null> {
    const session = this.sessions.get(id)
    if (session?.owner !== owner) return null
    const pid = session.child.pid
    return (pid !== undefined && session.kind !== 'pipes' ? await shellFolder(pid) : null) ?? session.folder
  }

  write(owner: WebContents, id: string, data: string): void {
    const session = this.sessions.get(id)
    if (session?.owner !== owner) return
    // Plain pipes have no terminal to turn Enter's carriage return into a new line.
    session.child.stdin?.write(session.kind === 'pipes' ? data.replace(/\r/g, '\r\n') : data)
  }

  resize(owner: WebContents, id: string, cols: number, rows: number): void {
    const session = this.sessions.get(id)
    if (session?.owner !== owner || session.kind !== 'pty') return
    const control = session.child.stdio[3] as NodeJS.WritableStream | null
    control?.write(`${clampSize(cols, 500)} ${clampSize(rows, 200)}\n`)
  }

  /** Ends a terminal: only the page that opened it may, when `owner` is given. */
  stop(id: string, owner?: WebContents): void {
    const session = this.sessions.get(id)
    if (!session || (owner && session.owner !== owner)) return
    this.sessions.delete(id)
    session.child.stdin?.end()
    // Windows has no hangup to pass on, so whatever the shell started there is ended with it.
    if (session.kind === 'pipes') killTree(session.child)
    else session.child.kill('SIGHUP')
  }

  stopAll(): void {
    for (const id of [...this.sessions.keys()]) this.stop(id)
  }
}
