import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import { isSafeCommand, type TerminalEvent } from '@scbrowser/shared'
import { Coder, type ChatOptions } from './coder'
import { CoderLsp, sameUri } from './coderLsp'
import { runStatusLine } from './coderStatusLine'
import { CoderTerminals } from './coderTerminal'
import { findProgram, openToRead, runCommand, shellCommand, startable, type Launch } from './coderTools'
import { MemoryCoderTrust } from './coderTrust'

/** Terra Code where commands go to cmd.exe. Most of it runs anywhere, with Windows' rules written out here; the last part on Windows itself. */

const real = process.platform
const onWindows = real === 'win32'
/** Windows has one variable by the names Path and PATH: putting back a stubbed one of each would leave neither. */
const realPath = process.env.PATH
const pretend = (platform: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: platform })

let root = ''
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'coder-win-')))
  pretend('win32')
})
afterEach(async () => {
  pretend(real)
  vi.unstubAllEnvs()
  process.env.PATH = realPath
  // Windows won't remove a folder a program is still ending in.
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
})

/** One argument as Node (libuv) writes it on Windows, unless told to leave the line alone. */
const nodeQuoted = (arg: string) => (arg && !/[\s"]/.test(arg) ? arg : `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`)
/** cmd's reading of a line: ^ takes the next letter as it is, outside quotes. Throws at an operator, where another command would begin. */
const cmdReads = (line: string) => {
  let out = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!
    if (char === '^' && !quoted) out += line[++i] ?? ''
    else if (/[&|<>]/.test(char) && !quoted) throw new Error(`cmd would start something else at ${line.slice(i)}`)
    else {
      if (char === '"') quoted = !quoted
      out += char
    }
  }
  return out
}
/** A program's arguments from its command line, as Microsoft's C runtime splits them. */
const programReads = (line: string) => {
  const args: string[] = []
  let arg: string | null = null
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const slashes = /^\\*/.exec(line.slice(i))![0].length
    const char = line[i + slashes]
    if (slashes) {
      // Backslashes only mean something before a quote: two are one, and one left over makes the quote a letter.
      arg = (arg ?? '') + '\\'.repeat(char === '"' ? Math.floor(slashes / 2) : slashes)
      i += slashes - 1
      if (char === '"' && slashes % 2) {
        arg += '"'
        i++
      }
    } else if (char === '"') {
      quoted = !quoted
      arg ??= ''
    } else if (/\s/.test(char!) && !quoted) {
      if (arg !== null) args.push(arg)
      arg = null
    } else arg = (arg ?? '') + char
  }
  return arg === null ? args : [...args, arg]
}
/** What cmd is left with after /d /s /c, which takes the first and last quotes off and no more. */
const handed = ({ args, windowsVerbatimArguments }: Launch) => {
  const line = windowsVerbatimArguments ? args.join(' ') : args.map(nodeQuoted).join(' ')
  return line.replace(/^\/d \/s \/c /, '').replace(/^"/, '').replace(/"$/, '')
}

describe('commands on Windows', () => {
  it('reach cmd just as they were written, quotes and all', () => {
    for (const command of ['npm test', 'git commit -m "Fix the build"', 'node -e "console.log(1)"', '"C:\\My Project\\node_modules\\.bin\\prettier.cmd" --write "C:\\My Project\\a.ts"'])
      expect(handed(shellCommand(root, command))).toBe(command)
    expect(programReads(cmdReads(handed(shellCommand(root, 'git commit -m "Fix the build"'))))).toEqual(['git', 'commit', '-m', 'Fix the build'])
  })

  it('run every line they have, as cmd stops after the first', () => {
    expect(handed(shellCommand(root, 'npm run build\r\n\r\nnpm test\n'))).toBe('npm run build & npm test')
    expect(handed(shellCommand(root, 'npm run ^\nbuild'))).toBe('npm run build')
    expect(() => shellCommand(root, 'git commit -m "One\n\nTwo"')).toThrow(/line break inside quotes/)
  })

  it('that can’t be run say so, rather than doing half', async () => {
    const result = await runCommand(root, 'git commit -m "One\n\nTwo"', new AbortController().signal)
    expect(result).toMatchObject({ ok: false, code: null })
    expect(result.output).toContain('line break inside quotes')
  })
})

describe('batch files on Windows', () => {
  // The shim's own line is `node cli.js %*`, which cmd reads again with the arguments put in it.
  const throughShim = (args: string[]) => {
    const launch = startable('C:\\Program Files (x86)\\nodejs\\tool.cmd', args)
    expect(launch.windowsVerbatimArguments).toBe(true)
    const line = cmdReads(handed(launch))
    const program = 'C:\\Program Files (x86)\\nodejs\\tool.cmd'
    expect(line.startsWith(program)).toBe(true)
    return programReads(cmdReads(line.slice(program.length)))
  }

  it('are started by cmd, as Node won’t start them, with every argument whole', () => {
    for (const args of [
      ['--stdio'],
      ['-g', 'C:\\Me & You\\src\\a b.ts:12'],
      ['exec', '--workspace-folder', 'C:\\x\\', 'sh', '-lc', 'echo "a & b" | grep -c "%PATH%" > out.txt'],
      ['a^b', '100%', '(x)', 'say "hi\\"', 'C:\\ends in\\', '']
    ]) expect(throughShim(args)).toEqual(args)
    expect(() => startable('C:\\x\\tool.cmd', ['one\ntwo'])).toThrow(/more than one line/)
  })

  it('and nothing else is changed', () => {
    expect(startable('C:\\Go\\bin\\gopls.exe', ['a b'])).toEqual({ file: 'C:\\Go\\bin\\gopls.exe', args: ['a b'] })
    pretend('linux')
    expect(startable('/x/tool.cmd', ['a b'])).toEqual({ file: '/x/tool.cmd', args: ['a b'] })
  })
})

describe('programs on Windows', () => {
  const env = () => {
    const names = Object.keys(process.env).filter((name) => name.toUpperCase() === 'PATH')
    for (const name of names) vi.stubEnv(name, undefined)
    // Explorer gives programs a Path, not a PATH.
    vi.stubEnv('Path', `C:\\nowhere;${root}`)
  }

  it('are found on PATH, which Windows calls Path', () => {
    writeFileSync(join(root, 'code.cmd'), '')
    env()
    expect(findProgram('code')).toBe(join(root, 'code.cmd'))
    expect(findProgram('codium')).toBeNull()
  })

  it('never run a project’s file that was only to be opened', async () => {
    env()
    const opened: string[] = []
    const started: string[][] = []
    const how = { open: async (path: string) => (opened.push(path), ''), start: (file: string, args: string[]) => void started.push([file, ...args]) }
    // Windows’ own app for these is what runs them.
    for (const name of ['index.js', 'build.bat', 'setup.py', 'x.VBS']) await openToRead(join(root, name), 3, how)
    expect(opened).toEqual([])
    expect(started).toEqual(['index.js', 'build.bat', 'setup.py', 'x.VBS'].map((name) => ['notepad.exe', join(root, name)]))
    await openToRead(join(root, 'notes.md'), null, how)
    expect(opened).toEqual([join(root, 'notes.md')])

    started.length = 0
    writeFileSync(join(root, 'code.cmd'), '')
    await openToRead(join(root, 'index.js'), 3, how)
    expect(started).toEqual([[join(root, 'code.cmd'), '-g', `${join(root, 'index.js')}:3`]])
  })
})

describe('commands that only look, on Windows', () => {
  const windows = { USERPROFILE: 'C:\\Users\\me', GITHUB_TOKEN: 'secret', Path: 'C:\\bin' }

  it('ask when cmd would lead them outside the project, or into the environment', () => {
    for (const command of [
      'git log -1 --format=%GITHUB_TOKEN%',
      'git log -1 --format=%h%github_token%',
      'git diff --no-index NUL "%USERPROFILE%\\.ssh\\id_rsa"',
      'git diff --no-index NUL %PATH:~0,3%Users\\me\\.ssh\\id_rsa',
      'git diff --no-index NUL %CD:~0,3%Users',
      'git diff --no-index NUL \\Users\\me\\.ssh\\id_rsa',
      'git diff --no-index NUL C^:\\Users\\me\\.ssh\\id_rsa',
      'git diff --no-index NUL .^.\\other',
      'git diff --no-index NUL D:notes.txt',
      'git diff --out^put=a.ts'
    ]) expect(isSafeCommand(command, windows), command).toBe(false)
    for (const command of ['git log --format=%H', 'git log --format="%h %an %s"', 'git log --format=%h%x09%an%n%s', 'git show HEAD^', 'git diff src\\a.ts', 'node --version']) expect(isSafeCommand(command, windows), command).toBe(true)
  })

  it('and anywhere, quotes don’t hide an option that writes', () => {
    for (const command of ['git diff "--output=a.ts"', "git diff '--output=a.ts'", 'git diff --"output"=a.ts', 'git diff --out\\put=a.ts', 'tree "-o" a.ts']) expect(isSafeCommand(command), command).toBe(false)
    expect(isSafeCommand('git diff "src/a file.ts"')).toBe(true)
  })
})

it('takes a language server’s address for a file as the file’s, however it’s escaped', () => {
  expect(sameUri('file:///c%3A/app/%28shop%29/page.ts')).toBe(sameUri('file:///C:/app/(shop)/page.ts'))
  expect(sameUri('file:///home/me/%5Bid%5D.ts')).toBe(sameUri('file:///home/me/[id].ts'))
  expect(sameUri('file:///C:/a.ts')).not.toBe(sameUri('file:///D:/a.ts'))
  expect(sameUri('file:///100%')).toBe('file:///100%')
})

it('hears a language server’s problems when it writes the file’s address its own way, from npm’s .cmd on Windows', async () => {
  pretend(real)
  const bin = join(root, 'node_modules', '.bin')
  mkdirSync(bin, { recursive: true })
  mkdirSync(join(root, 'app', '(shop)'), { recursive: true })
  writeFileSync(join(root, 'app', '(shop)', 'page.ts'), 'const a: string = 1\n')
  // As typescript-language-server does it, through VS Code's address library.
  const server = `#!/usr/bin/env node
let buffer = Buffer.alloc(0)
const send = (message) => { const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message })); process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n'); process.stdout.write(body) }
const theirs = (uri) => uri.replace(/\\(/g, '%28').replace(/\\)/g, '%29').replace(/^file:\\/\\/\\/([A-Z]):/, (_, drive) => 'file:///' + drive.toLowerCase() + '%3A')
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk])
  for (;;) {
    const end = buffer.indexOf('\\r\\n\\r\\n'); if (end === -1) return
    const length = Number(/Content-Length: (\\d+)/.exec(buffer.subarray(0, end).toString())[1]); if (buffer.length < end + 4 + length) return
    const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString()); buffer = buffer.subarray(end + 4 + length)
    if (message.method === 'initialize') send({ id: message.id, result: { capabilities: {} } })
    if (message.method === 'textDocument/didOpen') send({ method: 'textDocument/publishDiagnostics', params: { uri: theirs(message.params.textDocument.uri), diagnostics: [{ range: { start: { line: 0, character: 6 } }, severity: 1, message: 'Not a string.' }] } })
  }
})
`
  writeFileSync(join(bin, onWindows ? 'server.js' : 'typescript-language-server'), server)
  if (onWindows) writeFileSync(join(bin, 'typescript-language-server.cmd'), '@node "%~dp0server.js" %*\r\n')
  else chmodSync(join(bin, 'typescript-language-server'), 0o755)
  const lsp = new CoderLsp()
  try {
    expect(await lsp.problems(root, 'app/(shop)/page.ts')).toBe(`${join('app', '(shop)', 'page.ts')}:1:7: Not a string.`)
  } finally {
    lsp.dispose()
  }
}, 20_000)

describe.skipIf(onWindows)('with a stand-in for cmd', () => {
  beforeEach(() => {
    // Takes the outer quotes off as cmd /s does, and lets sh run what's left, without the printf cmd has none of.
    const cmd = join(root, 'cmd')
    writeFileSync(cmd, '#!/bin/sh\nline=${4#\\"}\nexec sh -c "printf() { return 1; }; ${line%\\"}"\n')
    chmodSync(cmd, 0o755)
    vi.stubEnv('ComSpec', cmd)
  })

  it('gives Claude Code’s hooks their JSON, which printf did elsewhere', async () => {
    const project = join(root, 'project')
    mkdirSync(join(project, '.claude'), { recursive: true })
    writeFileSync(join(project, '.claude', 'settings.json'), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'cat > got.json; echo "{}"' }] }] } }))
    const systems: string[] = []
    const chat = async (_messages: unknown, system: string, _signal: AbortSignal, _options?: ChatOptions) => (systems.push(system), 'All done.')
    const coder = new Coder({ chat, search: async () => '', home: join(root, 'home'), trust: new MemoryCoderTrust(), autoCheck: () => false } as unknown as ConstructorParameters<typeof Coder>[0])
    try {
      await coder.run('s', project, 'Say hello', 'ask', (event) => event.type === 'approval' && coder.answer(event.id, 'allow'))
    } finally {
      coder.dispose()
    }
    const got = spawnSync('cat', [join(project, 'got.json')], { encoding: 'utf8' }).stdout
    expect(JSON.parse(got)).toMatchObject({ hook_event_name: 'UserPromptSubmit', prompt: 'Say hello', cwd: project })
    // And the model writes for the shell there is.
    expect(systems[0]).toContain('cmd.exe')
  })

  it('starts Terra Code’s PowerShell in UTF-8, and shows a letter that comes in two pieces whole', async () => {
    writeFileSync(join(root, 'cmd'), '#!/bin/sh\necho "$4"\nprintf "\\360\\237"\nsleep 0.2\nprintf "\\230\\200\\n"\n')
    vi.stubEnv('PATH', `${process.env.PATH};`)
    let shown = ''
    const ended = new Promise<string>((resolve) => {
      const send = (_channel: string, event: TerminalEvent) => {
        if (event.type === 'data') shown += event.data
        // What it printed last can come a moment after its end.
        else setTimeout(() => resolve(shown), 50)
      }
      new CoderTerminals().start({ send, isDestroyed: () => false, once: () => undefined, removeListener: () => undefined } as unknown as WebContents, root, 80, 24, { windowsShell: 'powershell' })
    })
    expect(await ended).toBe('"chcp 65001 >nul & "powershell.exe" -NoLogo"\n😀\n')
  })

  it('runs the status line’s command whole', async () => {
    expect(await runStatusLine('cat > /dev/null; echo "one  two"', root, '{}')).toBe('one  two')
  })
})

describe.runIf(onWindows)('on Windows itself', () => {
  const signal = new AbortController().signal

  it('runs commands with quotes, and every line', async () => {
    expect((await runCommand(root, 'node -e "console.log(process.argv.length, \'a  b\')"', signal)).output).toBe('1 a  b\n(exit code 0)')
    expect((await runCommand(root, 'echo one\necho two', signal)).output.split(/\s*\r?\n/)).toEqual(['one', 'two', '(exit code 0)'])
  })

  it('starts a batch file with every argument whole', () => {
    const folder = join(root, 'My tools & more')
    mkdirSync(folder)
    writeFileSync(join(folder, 'args.js'), 'console.log(JSON.stringify(process.argv.slice(2)))')
    writeFileSync(join(folder, 'args.cmd'), '@node "%~dp0args.js" %*\r\n')
    const args = ['--stdio', 'C:\\Me & You\\a b.ts:12', 'echo "a & b" | findstr "%PATH%"', '100%', 'C:\\ends in\\', '(x) ^y']
    const launch = startable(join(folder, 'args.cmd'), args)
    const { stdout } = spawnSync(launch.file, launch.args, { encoding: 'utf8', windowsVerbatimArguments: launch.windowsVerbatimArguments })
    expect(JSON.parse(stdout)).toEqual(args)
  })

  it('finds a program that is always there', () => {
    expect(findProgram('cmd')?.toLowerCase()).toMatch(/cmd\.exe$/)
  })
})
