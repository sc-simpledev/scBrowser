import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { changedFiles, type CoderEvent } from '@scbrowser/shared'
import { applyEvent, emptyState, outcomeTitle, savedItems, sessionMarkdown, type CodeState } from '../../renderer/src/internal/code/codeState'
import { Coder, countLines } from './coder'
import { CoderCheckpoints, CoderSnapshots } from './coderStorage'

// The report behind these: a run on a Downloads folder stopped at "Ran 2 commands", with no result,
// progress or Stop button. The model's last reply had been empty.

let root = ''
let store = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'coder-outcome-'))
  store = await mkdtemp(join(tmpdir(), 'coder-outcome-store-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(store, { recursive: true, force: true })
})

const tool = (call: object) => `\`\`\`tool\n${JSON.stringify(call)}\n\`\`\``
const run = (command: string) => tool({ tool: 'run', command })

async function play(replies: (string | Error)[], options: { snapshots?: boolean; onEvent?: (event: CoderEvent, coder: Coder) => void } = {}): Promise<{ state: CodeState; events: CoderEvent[] }> {
  const coder = new Coder({
    chat: async () => {
      const next = replies.shift() ?? ''
      if (next instanceof Error) throw next
      return next
    },
    ...(options.snapshots === false ? {} : { snapshots: new CoderSnapshots(store) })
  })
  let state: CodeState = { ...emptyState(), working: true, runStartedAt: Date.now() }
  const events: CoderEvent[] = []
  await coder.run('s', root, 'sort this folder', 'edits', (event) => {
    events.push(event)
    state = applyEvent(state, event)
    options.onEvent?.(event, coder)
    if (event.type === 'approval') coder.answer(event.id, 'allow')
  })
  return { state, events }
}

const outcome = (state: CodeState) => state.items.findLast((item) => item.kind === 'outcome')

describe.skipIf(process.platform === 'win32')('how a Terra Code run ends', () => {
  for (const last of ['', 'Done.'])
    it(`says it finished, and what it did, when the model’s last reply is ${JSON.stringify(last)}`, async () => {
      await writeFile(join(root, 'holiday.pdf'), 'a holiday plan\n')
      await writeFile(join(root, 'old.tmp'), 'scraps\n')
      const { state, events } = await play([run('mkdir Documents && mv holiday.pdf Documents/'), run('rm old.tmp && echo sorted > notes.txt'), last])
      expect(state.working).toBe(false)
      expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'finished' })
      expect(outcome(state)).toMatchObject({
        state: 'finished',
        silent: true,
        total: 3,
        files: [
          { path: join('Documents', 'holiday.pdf'), change: 'moved', from: 'holiday.pdf' },
          { path: 'notes.txt', change: 'created' },
          { path: 'old.tmp', change: 'deleted' }
        ]
      })
    })

  it('keeps to one quiet line when the model did say something', async () => {
    await writeFile(join(root, 'a.txt'), 'one\n')
    const { state } = await play([tool({ tool: 'read', path: 'a.txt' }), 'It says one.'])
    const end = outcome(state)
    expect(end).toMatchObject({ state: 'finished', silent: false, total: 0, files: [] })
    expect(outcomeTitle(end as never)).toBe('Finished, no files changed')
  })

  it('follows a file moved twice, and leaves out one put back as it was', async () => {
    await writeFile(join(root, 'a.txt'), 'words\n')
    await writeFile(join(root, 'b.txt'), 'before\n')
    const { state } = await play([tool({ tool: 'move', from: 'a.txt', to: 'x/a.txt' }), run('mkdir y && mv x/a.txt y/a.txt && rmdir x'), tool({ tool: 'write', path: 'b.txt', content: 'after\n' }), tool({ tool: 'write', path: 'b.txt', content: 'before\n' }), 'Moved it.'])
    expect(outcome(state)).toMatchObject({ files: [{ path: join('y', 'a.txt'), change: 'moved', from: 'a.txt' }], total: 1 })
  })

  it('gives the reason a run failed, after what it had changed by then', async () => {
    const { state } = await play([tool({ tool: 'write', path: 'made.txt', content: 'hi' }), new Error('This key was refused.')])
    expect(state.working).toBe(false)
    expect(state.items.at(-2)).toMatchObject({ kind: 'outcome', state: 'failed', files: [{ path: 'made.txt', change: 'created' }] })
    expect(state.items.at(-1)).toMatchObject({ kind: 'note', error: true, text: expect.stringContaining('This key was refused.') })
  })

  it('names what a stopped run had already changed', async () => {
    let asked = 0
    const { state } = await play([tool({ tool: 'write', path: 'made.txt', content: 'hi' }), run('sleep 30')], {
      onEvent: (event, coder) => {
        if (event.type === 'tool' && ++asked === 2) coder.stop('s')
      }
    })
    expect(state.items.at(-2)).toMatchObject({ kind: 'outcome', state: 'stopped', files: [{ path: 'made.txt', change: 'created' }] })
    expect(state.items.at(-1)).toMatchObject({ kind: 'note', text: 'Stopped.' })
  })

  it('says so when a command’s changes couldn’t be seen', async () => {
    const { state } = await play([run('echo hi > made.txt'), ''], { snapshots: false })
    const end = outcome(state)
    expect(end).toMatchObject({ untracked: true, total: 0 })
    expect(outcomeTitle(end as never)).toContain('too big to list')
  })

  it('is kept with the chat, and in its Markdown', async () => {
    const { state } = await play([tool({ tool: 'write', path: 'made.txt', content: 'hi' }), ''])
    expect(savedItems(state.items).some((item) => item.kind === 'outcome')).toBe(true)
    expect(sessionMarkdown('Sorting', state.items, [])).toContain('Created: made.txt')
  })
})

/** What the bar over the message box counts, for a run whose last line counts the same files its own way. */
describe.skipIf(process.platform === 'win32')('counting what changed', () => {
  const move = (from: string, to: string) => tool({ tool: 'move', from, to })
  const start = (replies: string[]) => {
    const coder = new Coder({ chat: async () => replies.shift() ?? 'Done.', snapshots: new CoderSnapshots(join(store, 'snaps')), checkpoints: new CoderCheckpoints(join(store, 'saved')) })
    const go = async (turnId: string) => {
      let total = -1
      await coder.run('s', root, 'sort this folder', 'edits', (event) => {
        if (event.type === 'outcome') total = event.total
        if (event.type === 'approval') coder.answer(event.id, 'allow')
      }, undefined, { turnId })
      return total
    }
    const listed = async () => changedFiles(await coder.changes('s'))
    return { coder, go, listed }
  }
  const files = async () => (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1)).sort()

  for (const [how, step] of [['the move tool', move('a.txt', 'notes/a.txt')], ['a command', run('mkdir -p notes && mv a.txt notes/')]] as const)
    for (const [what, bytes] of [['text', 'one\ntwo\n'], ['a PDF', Buffer.from([0x25, 0x50, 0xff, 0xfe, 0x00, 0x0a])]] as const)
      it(`counts ${what} moved by ${how} once, as the run’s last line does`, async () => {
        await writeFile(join(root, 'a.txt'), bytes)
        const { go, listed } = start([step, tool({ tool: 'write', path: 'b.txt', content: 'new\n' })])
        expect(await go('t1')).toBe(2)
        expect(await listed()).toEqual([
          { path: 'b.txt', status: 'created', added: 1, removed: 0 },
          { path: join('notes', 'a.txt'), status: 'created', from: 'a.txt', added: 0, removed: 0 }
        ])
      })

  it('counts only the lines changed on the way, and still once after a restart or another move', async () => {
    await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
    const first = start([move('a.txt', 'b.txt'), tool({ tool: 'edit', path: 'b.txt', find: 'two', replace: 'three' })])
    expect(await first.go('t1')).toBe(1)
    expect(await first.listed()).toEqual([{ path: 'b.txt', status: 'created', from: 'a.txt', added: 1, removed: 1 }])
    const again = start([run('mv b.txt c.txt')])
    expect(await again.listed()).toHaveLength(1)
    expect(await again.go('t2')).toBe(1)
    expect(await again.listed()).toEqual([{ path: 'c.txt', status: 'created', from: 'a.txt', added: 1, removed: 1 }])
    expect(await again.coder.rewind('s', 't2')).toMatchObject({ files: 1 })
    expect(await again.listed()).toEqual([{ path: 'b.txt', status: 'created', from: 'a.txt', added: 1, removed: 1 }])
  })

  it('counts two once something else has the old name', async () => {
    await writeFile(join(root, 'a.txt'), 'one\n')
    const { go, listed } = start([move('a.txt', 'b.txt'), tool({ tool: 'write', path: 'a.txt', content: 'other\n' })])
    expect(await go('t1')).toBe(2)
    expect((await listed()).map((file) => file.path)).toEqual(['a.txt', 'b.txt'])
  })

  it('shows a moved file in review against what it held, and puts back or keeps both its places', async () => {
    for (const decision of ['reject', 'accept'] as const) {
      await rm(root, { recursive: true })
      await mkdir(root)
      await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
      const { coder, go } = start([move('a.txt', 'b.txt'), tool({ tool: 'edit', path: 'b.txt', find: 'two', replace: 'three' })])
      coder.reset('s')
      await go('t1')
      expect(await coder.review('s', 'b.txt')).toMatchObject({ from: 'a.txt', whole: true, hunks: [{ rows: ['  one', '- two', '+ three'] }] })
      expect(await coder.decide('s', 'b.txt', null, decision)).toEqual([])
      expect(await files()).toEqual([decision === 'reject' ? 'a.txt' : 'b.txt'])
      expect(await readFile(join(root, decision === 'reject' ? 'a.txt' : 'b.txt'), 'utf8')).toBe(decision === 'reject' ? 'one\ntwo\n' : 'one\nthree\n')
    }
  })

  it('says one file is back when a moved one is, by rewinding or undoing', async () => {
    for (const how of ['rewind', 'undo'] as const) {
      await rm(root, { recursive: true })
      await mkdir(root)
      await writeFile(join(root, 'a.txt'), 'one\ntwo\n')
      const { coder, go } = start([move('a.txt', 'b.txt'), tool({ tool: 'write', path: 'c.txt', content: 'new\n' })])
      coder.reset('s')
      await go('t1')
      expect(how === 'undo' ? await coder.undo('s') : (await coder.rewind('s', 't1')).files).toBe(2)
      expect(await files()).toEqual(['a.txt'])
    }
  })

  it('doesn’t count the newline a file ends in as a line', () => {
    expect(countLines('scraps\n', '')).toEqual({ added: 0, removed: 1 })
    expect(countLines('', 'a\nb\n')).toEqual({ added: 2, removed: 0 })
    expect(countLines('a\n', 'a\nb\n')).toEqual({ added: 1, removed: 0 })
    expect(countLines('a\n\n', 'a\n')).toEqual({ added: 0, removed: 1 })
    expect(countLines('a', 'a\n')).toEqual({ added: 0, removed: 0 })
  })
})
