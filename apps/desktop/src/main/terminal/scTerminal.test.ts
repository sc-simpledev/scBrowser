import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseTerminalAsk, TERMINAL_ASK_OSC } from '@scbrowser/shared'
import { HELPER_DIR, HELPER_PATH, HELPER_SCRIPT, HELPER_VERSION, helperArgs, REMOVE_SCRIPT, SETUP_SCRIPT } from '../system/adminRights'
import { BASH_RC, shellArgs, shellFolder, sudoMode, SUDO_WRAPPER, terminalEnv, TERRA_COMMAND, writeTerminalFiles } from './scTerminal'

/** A script written to a file, so it can be sourced or run with stdin left alone. */
function scriptFile(script: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'sc-script-')), 'script.sh')
  writeFileSync(file, script)
  return file
}
/** terra with its tty write taken out, as tests have no terminal: what it prints goes to stdout. */
const terraHere = () => scriptFile(TERRA_COMMAND.replace(' 2>/dev/null >/dev/tty || printf', ' && false || printf'))

const bash = (script: string, args: string[] = [], env: Record<string, string> = {}, input = '', cwd?: string) =>
  spawnSync('bash', ['-c', script, 'test', ...args], { env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env }, input, encoding: 'utf8', cwd })

/** A new temp folder by its real path: on a Mac /var and /tmp lead into /private, and a shell started there says so. */
const tempFolder = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)))

/** The wrapper with a stand-in for the computer's sudo, which says how it was called (and answers the helper's level). */
function wrapper(level: string) {
  const folder = tempFolder('sc-sudo-')
  const fake = join(folder, 'real-sudo')
  writeFileSync(fake, `#!/bin/bash\nif [ "$2" = ${HELPER_PATH} ] && [ "$3" = terminal-level ]; then echo ${level}; exit 0; fi\necho "REAL $*"\n`)
  chmodSync(fake, 0o755)
  const script = join(folder, 'sudo')
  writeFileSync(script, SUDO_WRAPPER.replace('real=/usr/bin/sudo', `real=${fake}`))
  chmodSync(script, 0o755)
  const run = (mode: string, ...args: string[]) => {
    writeFileSync(join(folder, 'sudo-mode'), `${mode}\n`)
    return spawnSync(script, args, { env: { PATH: '/usr/bin:/bin', SCTERRA_TERMINAL_DIR: folder }, encoding: 'utf8', cwd: folder })
  }
  return { folder, run }
}

describe.skipIf(process.platform === 'win32')('scTerminal’s sudo', () => {
  it('is valid bash, and says which way sudo goes for each setting', () => {
    for (const script of [SUDO_WRAPPER, TERRA_COMMAND, BASH_RC]) expect(bash(`bash -n <<'EOF'\n${script}\nEOF`).status).toBe(0)
    expect(sudoMode('system')).toBe('system')
    expect(sudoMode('off')).toBe('off')
    expect(sudoMode('ask')).toBe('helper')
    expect(sudoMode('password')).toBe('helper')
    expect(sudoMode('allow')).toBe('helper')
  })

  it('hands sudo to the computer’s own, refuses it when off, and runs it through the helper in the folder it was typed in', () => {
    const { folder, run } = wrapper('allow')
    expect(run('system', 'apt', 'update').stdout).toBe('REAL apt update\n')
    const off = run('off', 'apt', 'update')
    expect(off.status).toBe(1)
    expect(off.stderr).toMatch(/turned off in scTerminal/)
    expect(run('helper', 'apt', 'install', 'a b').stdout).toBe(`REAL -n ${HELPER_PATH} run ${folder} apt install a b\n`)
    // sudo's own options it understands are dropped; a root shell is a shell.
    expect(run('helper', '-E', '-H', 'ls').stdout).toBe(`REAL -n ${HELPER_PATH} run ${folder} ls\n`)
    expect(run('helper', '-u', 'root', 'ls').stdout).toBe(`REAL -n ${HELPER_PATH} run ${folder} ls\n`)
    expect(run('helper', '-i').stdout).toBe(`REAL -n ${HELPER_PATH} run ${folder} /bin/bash -l\n`)
    expect(run('helper', '-s').stdout).toBe(`REAL -n ${HELPER_PATH} run ${folder} /bin/bash\n`)
    expect(run('helper', '-s', 'echo', 'hi').stdout).toBe(`REAL -n ${HELPER_PATH} run ${folder} /bin/bash -c echo hi\n`)
  })

  it('leaves to the computer’s sudo what the helper can’t do, or when it no longer says sudo is on', () => {
    const { run } = wrapper('allow')
    // Another account, or one of sudo's own options, goes to the real one untouched.
    expect(run('helper', '-u', 'alice', 'ls').stdout).toBe('REAL -u alice ls\n')
    expect(run('helper', '-k').stdout).toBe('REAL -k\n')
    expect(run('helper', '-l').stdout).toBe('REAL -l\n')
    // Remember admin rights turned off since: the system's sudo, said so.
    const gone = wrapper('off').run('helper', 'apt', 'update')
    expect(gone.stdout).toBe('REAL apt update\n')
    expect(gone.stderr).toMatch(/your computer's sudo/)
  })

  it('puts scTerminal’s commands first, even after the person’s own settings add folders ahead of them', () => {
    const home = mkdtempSync(join(tmpdir(), 'sc-home-'))
    writeFileSync(join(home, '.bashrc'), 'PATH="/first:$PATH"\nMARK=read\n')
    const out = bash(`. ${scriptFile(BASH_RC)}\necho "$MARK $PATH"`, [], { HOME: home, SCTERRA_TERMINAL_DIR: '/data/terminal', PATH: '/data/terminal/bin:/usr/bin:/bin' })
    // Some systems' bash adds folders of its own; scTerminal's still come first, once.
    const [mark, path = ''] = out.stdout.trim().split(' ')
    expect(mark).toBe('read')
    expect(path.startsWith('/data/terminal/bin:/first:')).toBe(true)
    expect(path.split(':').filter((folder) => folder === '/data/terminal/bin')).toHaveLength(1)
    expect(shellArgs('/bin/bash', '/rc')).toEqual(['--rcfile', '/rc', '-i'])
    expect(shellArgs('/usr/bin/zsh', '/rc')).toEqual(['-i'])
  })

  it('writes its commands into scTerra’s own folder, and the shell gets them first on its PATH', async () => {
    const data = mkdtempSync(join(tmpdir(), 'sc-data-'))
    const files = await writeTerminalFiles(data, 'ask')
    expect(readFileSync(join(files.bin, 'sudo'), 'utf8')).toBe(SUDO_WRAPPER)
    expect(readFileSync(join(files.dir, 'sudo-mode'), 'utf8')).toBe('helper\n')
    expect(terminalEnv(files, 'tok', '/usr/bin')).toEqual({ SCTERRA_TERMINAL_DIR: files.dir, SCTERRA_TERMINAL_TOKEN: 'tok', PATH: `${files.bin}:/usr/bin` })
  })
})

describe.skipIf(process.platform === 'win32')('terra', () => {
  it('signs what it asks with the terminal’s token, which the page checks', () => {
    const folder = tempFolder('sc-terra-')
    const out = spawnSync('bash', [terraHere()], { env: { PATH: process.env.PATH ?? '', SCTERRA_TERMINAL_TOKEN: 'secret' }, encoding: 'utf8', cwd: folder, stdio: ['ignore', 'pipe', 'pipe'] })
    const sent = new RegExp(`\\x1b\\]${TERMINAL_ASK_OSC};([A-Za-z0-9+/=]+)\\x07`).exec(out.stdout)?.[1]
    expect(sent).toBeTruthy()
    expect(parseTerminalAsk(sent!, 'secret')).toEqual({ folder, text: '' })
    // Anything without the token, or with another terminal's, isn't taken.
    expect(parseTerminalAsk(sent!, 'other')).toBeNull()
    expect(parseTerminalAsk(btoa('\nfolder\ntext'), 'secret')).toBeNull()
    expect(parseTerminalAsk('not base64!', 'secret')).toBeNull()
    expect(bash(TERRA_COMMAND, ['hi']).status).toBe(1)
  })

  it('takes a question, and what was piped in, as text', () => {
    const folder = tempFolder('sc-terra-')
    const write = terraHere()
    const out = spawnSync('bash', ['-c', `printf 'Error: boom\\n' | bash ${write} why did it fail?`], { env: { PATH: process.env.PATH ?? '', SCTERRA_TERMINAL_TOKEN: 't' }, encoding: 'utf8', cwd: folder })
    const sent = /\x1b\]7337;([^\x07]+)\x07/.exec(out.stdout)?.[1]
    expect(parseTerminalAsk(sent!, 't')?.text).toBe('why did it fail?\n\n```\nError: boom\n```')
  })
})

describe.skipIf(process.platform !== 'linux')('the folder a shell is in', () => {
  it('reads it from /proc, through the shell under the process scTerra started', async () => {
    const proc = mkdtempSync(join(tmpdir(), 'sc-proc-'))
    mkdirSync(join(proc, '10', 'task', '10'), { recursive: true })
    writeFileSync(join(proc, '10', 'task', '10', 'children'), '11 ')
    mkdirSync(join(proc, '11'))
    spawnSync('ln', ['-s', '/srv/project', join(proc, '11', 'cwd')])
    expect(await shellFolder(10, proc)).toBe('/srv/project')
    // A real one: this test's own process.
    expect(await shellFolder(process.pid)).toBeTruthy()
  })
})

// The helper is only ever installed on Linux (Remember admin rights), and uses getent and setsid, which a Mac lacks.
describe.skipIf(process.platform !== 'linux')('the admin helper, version 2', () => {
  const caller = { SUDO_UID: '1000', SUDO_GID: '1000' }
  const helperIn = (dir: string) => HELPER_SCRIPT.replace(`dir=${HELPER_DIR}`, `dir=${dir}`)

  it('runs nothing as root until scTerminal’s sudo was turned on, and only with root’s file', () => {
    expect(HELPER_VERSION).toBe(2)
    const dir = mkdtempSync(join(tmpdir(), 'sc-helper-'))
    const refused = bash(helperIn(dir), ['run', '/tmp', 'id'], caller)
    expect(refused.status).toBe(40)
    expect(bash(helperIn(dir), ['terminal-level'], caller).stdout).toBe('off\n')
    writeFileSync(join(dir, 'terminal-1000'), 'allow\n')
    const ran = bash(helperIn(dir), ['run', '/tmp', 'sh', '-c', 'pwd; echo "$USER $SUDO_UID"'], caller)
    expect(ran.status).toBe(0)
    expect(ran.stdout).toBe('/tmp\nroot 1000\n')
    expect(bash(helperIn(dir), ['terminal-level'], caller).stdout).toBe('allow\n')
    // Someone else's file doesn't count for this account.
    expect(bash(helperIn(dir), ['run', '/tmp', 'id'], { SUDO_UID: '1001', SUDO_GID: '1001' }).status).toBe(40)
    // No command, nothing run.
    expect(bash(helperIn(dir), ['run', '/tmp'], caller).status).toBe(2)
    expect(bash(helperIn(dir), ['terminal-off'], caller).status).toBe(0)
    expect(bash(helperIn(dir), ['run', '/tmp', 'id'], caller).status).toBe(40)
  })

  it('asks on the terminal when its file says to, and without a terminal runs nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sc-helper-'))
    for (const level of ['ask', `password ${bash("printf %s pw | openssl passwd -6 -stdin").stdout.trim()}`]) {
      writeFileSync(join(dir, 'terminal-1000'), `${level}\n`)
      const result = spawnSync('setsid', ['-w', 'bash', '-c', helperIn(dir), 'test', 'run', '/tmp', 'echo', 'RAN'], { env: { PATH: process.env.PATH ?? '', ...caller }, encoding: 'utf8', input: 'y\npw\n' })
      expect(result.status).toBe(41)
      expect(result.stdout).not.toContain('RAN')
    }
  })

  it('sets the level up as root, hashing the password there, and takes it away with the rest', () => {
    expect(SETUP_SCRIPT).toContain('openssl passwd -6 -stdin')
    expect(SETUP_SCRIPT).toContain(`install -m 600 -o root -g root "$work/terminal" "${HELPER_DIR}/terminal-$caller"`)
    expect(REMOVE_SCRIPT).toContain(`"${HELPER_DIR}/terminal-$caller"`)
    expect(HELPER_SCRIPT).toMatch(/rm -f "\/etc\/sudoers\.d\/scterra-\$caller" "\$terminal"/)
    expect(helperArgs('run', '/home/me', 'ls')).toEqual(['-n', HELPER_PATH, 'run', '/home/me', 'ls'])
    // The level read from stdin: only the three known ones, and a password must come with one.
    const part = SETUP_SCRIPT.slice(SETUP_SCRIPT.indexOf('IFS= read -r terminal'), SETUP_SCRIPT.indexOf('\nesac\n', SETUP_SCRIPT.indexOf('IFS= read -r terminal')) + 5)
    const level = (input: string) => {
      const work = mkdtempSync(join(tmpdir(), 'sc-setup-'))
      const result = bash(`work=${work}\n${part}\ncat "$work/terminal" 2>/dev/null\nexit 0`, [], {}, input)
      return { code: result.status, file: result.stdout }
    }
    expect(level('')).toEqual({ code: 0, file: '' })
    expect(level('allow\n')).toEqual({ code: 0, file: 'allow\n' })
    expect(level('root\n').code).toBe(38)
    expect(level('password\n\n').code).toBe(38)
    const hashed = level('password\nhunter2\n')
    expect(hashed.code).toBe(0)
    expect(hashed.file).toMatch(/^password \$6\$[^$]+\$\S+\n$/)
    expect(hashed.file).not.toContain('hunter2')
  })
})

describe('keys in scTerminal', () => {
  it('gives Ctrl and a key to the shell, and Ctrl Shift and that key to scTerra, as other terminals do', async () => {
    const { isTerminalPage, terminalCombo } = await import('../shortcuts')
    const shortcuts = new Set(['Ctrl+W', 'Ctrl+R', 'Ctrl+L', 'Ctrl+T', 'Ctrl+Shift+T', 'Ctrl+Tab', 'Ctrl+PageDown', 'F5'])
    const has = (combo: string) => shortcuts.has(combo)
    for (const shell of ['Ctrl+W', 'Ctrl+R', 'Ctrl+L', 'Ctrl+D', 'Ctrl+U']) expect(terminalCombo(shell, has, false)).toBeNull()
    expect(terminalCombo('Ctrl+Shift+W', has, false)).toBe('Ctrl+W')
    expect(terminalCombo('Ctrl+Shift+L', has, false)).toBe('Ctrl+L')
    // A Ctrl Shift shortcut of its own stays that one.
    expect(terminalCombo('Ctrl+Shift+T', has, false)).toBe('Ctrl+Shift+T')
    for (const kept of ['Ctrl+Tab', 'Ctrl+PageDown', 'Ctrl+3', 'F5', 'Alt+Left']) expect(terminalCombo(kept, has, false)).toBe(kept)
    // On a Mac scTerra's keys are on ⌘, which no shell uses.
    expect(terminalCombo('Ctrl+W', has, true)).toBe('Ctrl+W')
    expect(isTerminalPage('sc://terminal/?folder=%2Fhome')).toBe(true)
    expect(isTerminalPage('sc://terminals/')).toBe(false)
    expect(isTerminalPage('https://terminal/')).toBe(false)
  })
})
