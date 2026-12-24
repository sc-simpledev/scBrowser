import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoderEvent } from '@scbrowser/shared'
import { Coder } from './coder'
import { claudeSettings, formatterFor } from './coderProject'
import { CoderCheckpoints, CoderSnapshots } from './coderStorage'
import { primeLoginPath } from './coderTools'

/** These steps use POSIX shell commands; on Windows Terra Code's commands go through cmd.exe. */
const posixOnly = process.platform === 'win32'

let root = ''
let home = ''
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'coder-122-')))
  home = await realpath(await mkdtemp(join(tmpdir(), 'coder-122-home-')))
  await writeFile(join(root, 'a.txt'), 'hello\n')
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(home, { recursive: true, force: true })
})

const tool = (call: object) => `Working.\n\`\`\`tool\n${JSON.stringify(call)}\n\`\`\``

function scripted(replies: string[], extra: Partial<ConstructorParameters<typeof Coder>[0]> = {}) {
  const seen: string[][] = []
  const coder = new Coder({
    home,
    chat: async (messages) => {
      seen.push(messages.map((message) => message.content))
      return replies.shift() ?? 'Done.'
    },
    ...extra
  })
  return { coder, seen }
}

type Approval = Extract<CoderEvent, { type: 'approval' }>
/** What a run showed, answering each question once `before` has had its say. */
const answering = (coder: Coder, answer: 'allow' | 'deny' = 'allow', before: (event: Approval) => Promise<unknown> = async () => undefined) => {
  const events: CoderEvent[] = []
  const emit = (event: CoderEvent) => {
    events.push(event)
    if (event.type === 'approval') void before(event).then(() => coder.answer(event.id, answer))
  }
  return { events, emit, asked: () => events.filter((event): event is Approval => event.type === 'approval').map((event) => event.summary) }
}

describe('a file the person changes while Terra Code waits for their yes', () => {
  for (const [name, call] of [
    ['an edit', { tool: 'edit', path: 'a.txt', find: 'hello', replace: 'goodbye' }],
    ['a rewrite', { tool: 'write', path: 'a.txt', content: 'goodbye\n' }],
    ['a patch', { tool: 'patch', files: [{ path: 'a.txt', edits: [{ find: 'hello', replace: 'goodbye' }] }] }],
    ['a deletion', { tool: 'delete', path: 'a.txt' }]
  ] as const) {
    it(`keeps their words from ${name}`, async () => {
      const { coder, seen } = scripted([tool({ tool: 'read', path: 'a.txt' }), tool(call), 'Done.'])
      const { emit } = answering(coder, 'allow', () => writeFile(join(root, 'a.txt'), 'hello\nand my own line\n'))
      await coder.run('s', root, 'change it', 'ask', emit)
      expect(await readFile(join(root, 'a.txt'), 'utf8')).toBe('hello\nand my own line\n')
      expect(seen[2]!.at(-1)).toContain('changed while the person was being asked')
      expect(await coder.changes('s')).toEqual([])
    })
  }

  it('never writes a new file over one made meanwhile', async () => {
    const { coder } = scripted([tool({ tool: 'write', path: 'new.txt', content: 'the model’s' }), 'Done.'])
    await coder.run('s', root, 'make it', 'ask', answering(coder, 'allow', () => writeFile(join(root, 'new.txt'), 'mine')).emit)
    expect(await readFile(join(root, 'new.txt'), 'utf8')).toBe('mine')
  })
})

describe.skipIf(posixOnly)('a project’s hooks, allowed for one session', () => {
  const hooks = (command: string) => writeFile(join(root, '.terra', 'hooks.json'), JSON.stringify({ beforePrompt: [command] }))

  it('are asked about again once they change, and the changed ones never run before', async () => {
    await mkdir(join(root, '.terra'))
    await hooks('echo first >> ran.log')
    const { coder } = scripted([])
    const first = answering(coder)
    await coder.run('s', root, 'one', 'edits', first.emit)
    await coder.run('s', root, 'two', 'edits', first.emit)
    // Once for this session is enough while they stay the same.
    expect(first.asked()).toEqual(["Run this project's hooks?"])
    await hooks('echo changed >> ran.log')
    const second = answering(coder, 'deny')
    await coder.run('s', root, 'three', 'edits', second.emit)
    expect(second.asked()).toEqual(["Run this project's hooks?"])
    expect(await readFile(join(root, 'ran.log'), 'utf8')).toBe('first\nfirst\n')
  })
})

describe('a long session whose summary can’t be had', () => {
  it('carries on with the task, rather than ending on it', async () => {
    const summaries: string[] = []
    const { coder } = scripted([], {
      chat: async (_messages, system) => {
        if (!system.includes('summarise a coding session')) return 'All done.'
        summaries.push(system)
        throw new Error('scTerra AI had a problem. Try again in a moment.')
      }
    })
    const resume = Array.from({ length: 30 }, (_, index) => ({ role: index % 2 ? ('assistant' as const) : ('user' as const), content: 'x'.repeat(10_000) }))
    const { events, emit } = answering(coder)
    await coder.run('s', root, 'finish it', 'ask', emit, resume)
    expect(summaries).toHaveLength(1)
    expect(events.filter((event) => event.type === 'error')).toEqual([])
    expect(events).toContainEqual(expect.objectContaining({ type: 'text', text: 'All done.' }))
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'finished' })
  })
})

describe('a folder added with /add-dir', () => {
  it('has its changes undone after a restart too', async () => {
    const shared = join(home, 'shared')
    await mkdir(shared)
    await writeFile(join(shared, 'lib.txt'), 'before\n')
    const deps = { extraDirs: () => [shared], checkpoints: new CoderCheckpoints(join(home, 'checkpoints')) }
    const { coder } = scripted([tool({ tool: 'write', path: join(shared, 'lib.txt'), content: 'after\n' }), 'Done.'], deps)
    await coder.run('s', root, 'change the library', 'edits', answering(coder).emit)
    expect(await readFile(join(shared, 'lib.txt'), 'utf8')).toBe('after\n')
    const { coder: reopened } = scripted([], deps)
    expect(await reopened.changes('s')).toHaveLength(1)
    expect(await reopened.undo('s')).toBe(1)
    expect(await readFile(join(shared, 'lib.txt'), 'utf8')).toBe('before\n')
  })
})

describe.skipIf(posixOnly)('a formatter in a folder only the login shell knows', () => {
  afterEach(() => (vi.unstubAllEnvs(), primeLoginPath(async () => '')))

  it('is found when scTerra was started from the desktop, as the project’s other tools are', async () => {
    const bin = join(home, '.local', 'bin')
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, 'ruff'), '#!/bin/sh\n')
    await chmod(join(bin, 'ruff'), 0o755)
    await writeFile(join(root, 'pyproject.toml'), '[tool.ruff]\nline-length = 100\n')
    // What the desktop starts an app with, whatever this machine has.
    vi.stubEnv('PATH', join(root, 'none'))
    await primeLoginPath(async () => `welcome\n__SCTERRA_PATH__/usr/bin:${bin}\n`)
    expect(await formatterFor(root, join(root, 'app.py'))).toMatchObject({ name: 'Ruff', command: `'${join(bin, 'ruff')}' format '${join(root, 'app.py')}'` })
  })
})

it('runs no command at all in a project whose Claude Code settings deny Bash', async () => {
  await mkdir(join(root, '.claude'))
  await writeFile(join(root, '.claude', 'settings.json'), JSON.stringify({ permissions: { deny: ['Bash'], allow: ['Bash'] } }))
  const { coder, seen } = scripted([tool({ tool: 'run', command: 'echo ran > ran.txt' }), 'Done.'])
  const { emit, asked } = answering(coder)
  await coder.run('s', root, 'go', 'auto', emit)
  expect(existsSync(join(root, 'ran.txt'))).toBe(false)
  expect(asked()).toEqual([])
  expect(seen[1]!.at(-1)).toMatch(/rule/i)
  // Every command allowed is never offered.
  expect((await claudeSettings(root)).allow).toEqual([])
})

describe.skipIf(posixOnly)('undoing what a command moved or deleted', () => {
  const snapshots = () => new CoderSnapshots(join(home, 'snapshots'))

  it('never deletes a file the command moved out of a folder no copy is kept of', async () => {
    await mkdir(join(root, 'dist'))
    await writeFile(join(root, 'dist', 'report.txt'), 'the only one\n')
    // As a file made well before the command was run is.
    await new Promise((done) => setTimeout(done, 60))
    const { coder } = scripted([tool({ tool: 'run', command: 'mv dist/report.txt report.txt && echo made > made.txt' }), 'Done.'], { snapshots: snapshots() })
    await coder.run('s', root, 'move it', 'auto', answering(coder).emit)
    expect((await coder.changes('s')).map((file) => file.path)).toEqual(['made.txt'])
    await coder.undo('s')
    expect(await readFile(join(root, 'report.txt'), 'utf8')).toBe('the only one\n')
    expect(existsSync(join(root, 'made.txt'))).toBe(false)
  })

  it('puts a deleted script back as one that still runs, after a restart too', async () => {
    const executable = async (name: string) => ((await stat(join(root, name))).mode & 0o111) !== 0
    for (const name of ['one.sh', 'two.sh', 'three.sh']) {
      await writeFile(join(root, name), `#!/bin/sh\necho ${name}\n`)
      await chmod(join(root, name), 0o755)
    }
    const deps = { snapshots: snapshots(), checkpoints: new CoderCheckpoints(join(home, 'checkpoints')) }
    const { coder } = scripted([tool({ tool: 'delete', path: 'one.sh' }), tool({ tool: 'run', command: 'rm two.sh' }), tool({ tool: 'delete', path: 'three.sh' }), 'Done.'], deps)
    const { emit, events } = answering(coder)
    await coder.run('s', root, 'tidy up', 'auto', emit)
    expect(existsSync(join(root, 'two.sh'))).toBe(false)
    const steps = events.flatMap((event) => (event.type === 'tool' ? [event.id] : []))
    await coder.undoStep('s', steps[2]!)
    expect(await executable('three.sh')).toBe(true)
    await scripted([], deps).coder.undo('s')
    expect([await executable('one.sh'), await executable('two.sh')]).toEqual([true, true])
  })
})

it('gives a rewound message’s pictures back with its words', async () => {
  const { coder } = scripted(['A dot.'])
  const { events, emit } = answering(coder)
  await coder.run('s', root, 'What is this?', 'ask', emit, undefined, { images: ['data:image/png;base64,AAAA'], turnId: 't1' })
  expect(events.some((event) => event.type === 'error')).toBe(false)
  expect(await coder.rewind('s', 't1')).toEqual({ task: 'What is this?', files: 0, images: ['data:image/png;base64,AAAA'] })
})
