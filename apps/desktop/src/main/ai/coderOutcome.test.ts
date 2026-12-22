import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CoderEvent } from '@scbrowser/shared'
import { applyEvent, emptyState, outcomeTitle, savedItems, sessionMarkdown, type CodeState } from '../../renderer/src/internal/code/codeState'
import { Coder } from './coder'
import { CoderSnapshots } from './coderStorage'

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
