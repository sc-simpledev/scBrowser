import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyEdit, applyEdits, clip, commandEnv, globFiles, inside, lineDiff, listFiles, MAX_SEARCH_FILES, projectFiles, readLines, runCommand, searchFiles, startDetached, ToolError } from './coderTools'
import { CoderJobs } from './coderJobs'

let root = ''
let outside = ''

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'coder-'))
  outside = await mkdtemp(join(tmpdir(), 'coder-out-'))
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'node_modules'))
  await writeFile(join(root, 'src', 'a.ts'), 'export const a = 1\nexport const b = 2\n')
  await writeFile(join(root, 'node_modules', 'x.js'), 'export const a = 1\n')
  await writeFile(join(outside, 'secret.txt'), 'secret')
  await symlink(outside, join(root, 'escape'), 'junction')
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(outside, { recursive: true, force: true })
})

describe('coder tools', () => {
  it('keeps paths inside the project, through links too', async () => {
    await expect(inside(root, '../x')).rejects.toBeInstanceOf(ToolError)
    await expect(inside(root, '/etc/passwd')).rejects.toBeInstanceOf(ToolError)
    await expect(inside(root, 'escape/secret.txt')).rejects.toBeInstanceOf(ToolError)
    await expect(inside(root, 'escape/new/file.txt')).rejects.toBeInstanceOf(ToolError)
    expect(await inside(root, 'src/new/b.ts')).toBe(join(await realpath(root), 'src', 'new', 'b.ts'))
  })

  it.skipIf(process.platform === 'win32')('refuses a link to something missing, which a write would follow outside', async () => {
    await symlink(join(outside, 'not-yet.txt'), join(root, 'dangling.txt'))
    await symlink(join(outside, 'no-folder'), join(root, 'dangling-dir'))
    await expect(inside(root, 'dangling.txt')).rejects.toBeInstanceOf(ToolError)
    await expect(inside(root, 'dangling-dir/file.txt')).rejects.toBeInstanceOf(ToolError)
  })

  it('lists, reads and searches, skipping dependency folders', async () => {
    const list = await listFiles(root, '.')
    expect(list).toContain('src/')
    expect(list).toContain('node_modules/ (skipped)')
    expect(await readLines(root, 'src/a.ts', 2, 1)).toContain('    2  export const b = 2')
    const hits = await searchFiles(root, '.', 'const a')
    expect(hits).toBe('src/a.ts:1: export const a = 1')
  })

  it('edits one exact place, forgiving indentation', () => {
    expect(applyEdit('a\nb\nc', 'b', 'B')).toBe('a\nB\nc')
    expect(applyEdit('  if (x) {\n    y()\n  }', 'if (x) {\n  y()\n}', 'if (x) {\n  z()\n}')).toBe('if (x) {\n  z()\n}')
    expect(() => applyEdit('a a', 'a', 'b')).toThrow(/more than one/)
    expect(() => applyEdit('a', 'zzz', 'b')).toThrow(/not found/)
  })

  it('shows only the changed lines with a little around them', () => {
    expect(lineDiff('1\n2\n3\n4\n5\n6\n7\n8', '1\n2\n3\n4\nfive\n6\n7\n8')).toBe('@@ line 2 @@\n  2\n  3\n  4\n- 5\n+ five\n  6\n  7\n  8')
    // The empty piece after a file's last newline isn't shown as a line.
    expect(lineDiff('hello\nworld\n', 'hello\nthere\n')).toBe('@@ line 1 @@\n  hello\n- world\n+ there')
  })

  it('keeps the end of long output', () => {
    const out = clip('a'.repeat(100) + 'END', 20)
    expect(out.endsWith('END')).toBe(true)
  })

  it("drops an AppImage's own libraries from commands", () => {
    const env = commandEnv({ APPDIR: '/tmp/.mount_x', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib:/opt/lib', PATH: '/tmp/.mount_x/bin:/usr/bin', ELECTRON_RUN_AS_NODE: '1', HOME: '/home/a' })
    expect(env).toEqual({ LD_LIBRARY_PATH: '/opt/lib', PATH: '/usr/bin', HOME: '/home/a' })
  })

  it.skipIf(process.platform === 'win32')('runs a command in the project folder and reports failure', async () => {
    const ok = await runCommand(root, 'cat src/a.ts', new AbortController().signal)
    expect(ok.ok).toBe(true)
    expect(ok.output).toContain('export const a = 1')
    const bad = await runCommand(root, 'exit 3', new AbortController().signal)
    expect(bad).toMatchObject({ ok: false })
    expect(bad.output).toContain('exit code 3')
    const slow = await runCommand(root, 'sleep 5', new AbortController().signal, 300)
    expect(slow.output).toContain('stopped after')
    expect(await readFile(join(root, 'src', 'a.ts'), 'utf8')).toContain('const b')
  })

  it.skipIf(process.platform === 'win32')("doesn't start a command that was stopped before it began", async () => {
    const stopped = new AbortController()
    stopped.abort()
    const result = await runCommand(root, 'echo ran > stopped.txt', stopped.signal)
    expect(result).toMatchObject({ ok: false, code: null })
    expect(result.output).toContain('stopped')
    await expect(readFile(join(root, 'stopped.txt'), 'utf8')).rejects.toThrow()
  })
})

describe('starting an editor on its own (debug pass)', () => {
  it('falls back, rather than throwing, when the program is refused before it starts or can’t be found', async () => {
    // Windows refuses a .cmd such as VS Code's code.cmd before it starts; a name Node refuses outright stands in for it here.
    const refused: string[] = []
    expect(() => startDetached('code\0.cmd', ['-g', 'a.ts'], () => refused.push('fallback'))).not.toThrow()
    expect(refused).toEqual(['fallback'])
    const missing = await new Promise<string>((resolve) => startDetached(join(root, 'no-such-editor'), ['-g', 'a.ts'], () => resolve('fallback')))
    expect(missing).toBe('fallback')
  })

  it('keeps a file’s Windows line endings through an edit, however many lines it has', () => {
    expect(applyEdits('a\r\nb\r\nc\r\n', [{ find: 'a\nb', replace: 'a\nB\nD' }])).toBe('a\r\nB\r\nD\r\nc\r\n')
    expect(applyEdits('a\r\nb\r\nc\r\n', [{ find: 'b', replace: 'B\r\nD' }, { find: 'c', replace: 'c\nd' }])).toBe('a\r\nB\r\nD\r\nc\r\nd\r\n')
    // One that already mixes them is left as it is.
    expect(applyEdits('a\r\nb\nc\n', [{ find: 'b', replace: 'B\nD' }])).toBe('a\r\nB\nD\nc\n')
  })

  it.skipIf(process.platform === 'win32')('reads letters that arrive in two pieces', async () => {
    const halves = "printf 'caf\\303'; sleep 0.2; printf '\\251\\n'"
    expect((await runCommand(root, halves, new AbortController().signal)).output).toContain('café')
    const jobs = new CoderJobs()
    const job = jobs.start('s', root, halves)
    await expect.poll(() => jobs.list('s')[0]!.running).toBe(false)
    expect(await jobs.output('s', job.id, 0, new AbortController().signal)).toContain('café')
  })
})

describe.skipIf(process.platform === 'win32')('a command that leaves a program running on its own', () => {
  it('is over once it’s stopped or out of time, though that program still holds its output', async () => {
    const root = await mkdtemp(join(tmpdir(), 'coder-daemon-'))
    // In a group of its own, as a daemon is, so stopping the command doesn't reach it.
    const daemon = `"${process.execPath}" -e "require('child_process').spawn('sleep', ['8'], { detached: true, stdio: 'inherit' }).unref()"; echo started; sleep 8`
    const began = Date.now()
    const timed = await runCommand(root, daemon, new AbortController().signal, 700)
    expect(timed.output).toContain('started')
    expect(timed.output).toContain('(stopped after 1 seconds)')
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 700)
    expect((await runCommand(root, daemon, stop.signal)).output).toContain('(stopped)')
    expect(Date.now() - began).toBeLessThan(7000)
    await rm(root, { recursive: true, force: true })
  }, 30_000)
})

it('looks through a big project, and says so when it couldn’t look at all of it', async () => {
  const big = await mkdtemp(join(tmpdir(), 'coder-big-'))
  await mkdir(join(big, 'a'))
  await mkdir(join(big, 'z'))
  const write = (from: number, to: number) => Promise.all(Array.from({ length: to - from }, (_, index) => writeFile(join(big, 'a', `${from + index}.txt`), 'x')))
  await write(0, 5000)
  await writeFile(join(big, 'z', 'last.txt'), 'the needle\n')
  expect(await searchFiles(big, '.', 'needle')).toBe('z/last.txt:1: the needle')
  expect(await globFiles(big, '**/last.txt')).toBe('z/last.txt')
  expect(await projectFiles(big)).toHaveLength(5001)
  for (let at = 5000; at < MAX_SEARCH_FILES + 10; at += 5000) await write(at, at + 5000)
  expect(await searchFiles(big, '.', 'needle')).toContain('some weren\'t looked at')
  expect(await searchFiles(big, 'z', 'needle')).toBe('z/last.txt:1: the needle')
  expect(await globFiles(big, '**/last.txt')).toContain('some weren\'t looked at')
  await rm(big, { recursive: true, force: true })
}, 60_000)
