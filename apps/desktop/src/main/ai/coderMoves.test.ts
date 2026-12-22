import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Coder } from './coder'
import { CoderCheckpoints, CoderSnapshots } from './coderStorage'

// A PDF or picture moved by Terra Code came back damaged when undone, and the good copy was deleted:
// it had been remembered as text. Bigger files moved by a command were lost outright.

let root = ''
let store = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'coder-moves-'))
  store = await mkdtemp(join(tmpdir(), 'coder-moves-store-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(store, { recursive: true, force: true })
})

/** Bytes that aren't UTF-8, as a PDF's or a photo's are, with no zero byte near the start. */
const PDF = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0xff, 0xfe, 0x80, 0x81, 0x0a, 0x00, 0xc3, 0x28])
const tool = (call: object) => `\`\`\`tool\n${JSON.stringify(call)}\n\`\`\``
const run = (command: string) => tool({ tool: 'run', command })
const move = (from: string, to: string) => tool({ tool: 'move', from, to })

function start(replies: string[], snapshots = new CoderSnapshots(join(store, 'snaps'))) {
  const coder = new Coder({ chat: async () => replies.shift() ?? 'All sorted now.', snapshots, checkpoints: new CoderCheckpoints(join(store, 'saved')) })
  const go = (turnId: string) => coder.run('s', root, 'sort this folder', 'edits', (event) => event.type === 'approval' && coder.answer(event.id, 'allow'), undefined, { turnId })
  return { coder, go }
}
const files = async () => (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1).replaceAll('\\', '/')).sort()
const same = async (name: string, bytes = PDF) => (await readFile(join(root, name))).equals(bytes)

describe.skipIf(process.platform === 'win32')('undoing a move of a file that isn’t text', () => {
  for (const [how, step] of [['the move tool', move('plan.pdf', 'Documents/plan.pdf')], ['a command', run('mkdir Documents && mv plan.pdf Documents/')]] as const) {
    it(`puts it back whole after ${how}`, async () => {
      await writeFile(join(root, 'plan.pdf'), PDF)
      const { coder, go } = start([step])
      await go('t1')
      expect(await files()).toEqual(['Documents/plan.pdf'])
      expect(await coder.changes('s')).toEqual([expect.objectContaining({ path: join('Documents', 'plan.pdf'), status: 'created' }), expect.objectContaining({ path: 'plan.pdf', status: 'deleted' })])
      expect(await coder.undo('s')).toBe(1)
      expect(await files()).toEqual(['plan.pdf'])
      expect(await same('plan.pdf')).toBe(true)
      expect(await coder.changes('s')).toEqual([])
    })

    it(`puts it back when only the new copy is undone, or put back in review, after ${how}`, async () => {
      await writeFile(join(root, 'plan.pdf'), PDF)
      const { coder, go } = start([step])
      await go('t1')
      expect(await coder.review('s', 'Documents/plan.pdf')).toMatchObject({ binary: true, status: 'created' })
      expect(await coder.decide('s', 'Documents/plan.pdf', null, 'reject')).toEqual([])
      expect(await files()).toEqual(['plan.pdf'])
      expect(await same('plan.pdf')).toBe(true)
    })

    it(`puts it back on rewinding to before ${how}, and only as far as that message`, async () => {
      await writeFile(join(root, 'plan.pdf'), PDF)
      const { coder, go } = start([step, 'First.', move('Documents/plan.pdf', 'Archive/plan.pdf'), 'Second.'])
      await go('t1')
      await go('t2')
      expect(await files()).toEqual(['Archive/plan.pdf'])
      await coder.rewind('s', 't2')
      expect(await files()).toEqual(['Documents/plan.pdf'])
      await coder.rewind('s', 't1')
      expect(await files()).toEqual(['plan.pdf'])
      expect(await same('plan.pdf')).toBe(true)
    })
  }

  it('still works after a restart, and offers no undo of the step alone from its text', async () => {
    await writeFile(join(root, 'plan.pdf'), PDF)
    const { coder, go } = start([move('plan.pdf', 'Documents/plan.pdf')])
    await go('t1')
    await expect(coder.undoStep('s', 'any')).rejects.toThrow('can’t be undone')
    const again = start([]).coder
    expect(await again.undo('s')).toBe(1)
    expect(await same('plan.pdf')).toBe(true)
  })

  it('never deletes a moved file whose earlier copy couldn’t be kept', async () => {
    // As for one too big to read back out of the snapshot.
    class Forgetful extends CoderSnapshots {
      override async show(): Promise<Buffer | null> {
        return null
      }
    }
    await writeFile(join(root, 'film.mkv'), PDF)
    await writeFile(join(root, 'raw.bin'), PDF)
    const { coder, go } = start([run('mkdir Films && mv film.mkv Films/'), run('mv raw.bin cooked.bin && printf more >> cooked.bin')], new Forgetful(join(store, 'snaps')))
    await go('t1')
    await coder.undo('s')
    expect(await files()).toEqual(['cooked.bin', 'film.mkv'])
    expect(await same('film.mkv')).toBe(true)
    expect(await same('cooked.bin', Buffer.concat([PDF, Buffer.from('more')]))).toBe(true)
  })

  it('leaves a file alone when something else has taken its old place', async () => {
    await writeFile(join(root, 'plan.pdf'), PDF)
    const { coder, go } = start([move('plan.pdf', 'Documents/plan.pdf')])
    await go('t1')
    await writeFile(join(root, 'plan.pdf'), 'a new plan')
    await coder.undo('s')
    expect(await files()).toEqual(['Documents/plan.pdf', 'plan.pdf'])
    expect(await readFile(join(root, 'plan.pdf'), 'utf8')).toBe('a new plan')
  })

  it('goes back through a file changed and then moved', async () => {
    await writeFile(join(root, 'photo.jpg'), PDF)
    const { coder, go } = start([run('printf edited >> photo.jpg'), run('mkdir Pictures && mv photo.jpg Pictures/')])
    await go('t1')
    await coder.undo('s')
    expect(await files()).toEqual(['photo.jpg'])
    expect(await same('photo.jpg')).toBe(true)
  })

  it('goes back through a file moved and then changed, or then deleted', async () => {
    await writeFile(join(root, 'photo.jpg'), PDF)
    await writeFile(join(root, 'scan.pdf'), PDF)
    const { coder, go } = start([run('mkdir Pictures && mv photo.jpg scan.pdf Pictures/'), run('printf edited >> Pictures/photo.jpg && rm Pictures/scan.pdf')])
    await go('t1')
    expect(await files()).toEqual(['Pictures/photo.jpg'])
    await coder.undo('s')
    expect(await files()).toEqual(['photo.jpg', 'scan.pdf'])
    expect(await same('photo.jpg')).toBe(true)
    expect(await same('scan.pdf')).toBe(true)
  })

  it('goes back through a file changed, moved and changed again', async () => {
    await writeFile(join(root, 'photo.jpg'), PDF)
    const { coder, go } = start([run('printf one >> photo.jpg'), run('mkdir Pictures && mv photo.jpg Pictures/'), run('printf two >> Pictures/photo.jpg')])
    await go('t1')
    await coder.undo('s')
    expect(await files()).toEqual(['photo.jpg'])
    expect(await same('photo.jpg')).toBe(true)
  })

  it('goes back when a file moves onto the name of one that was deleted, losing neither', async () => {
    const other = Buffer.concat([PDF, Buffer.from('other')])
    for (const step of [move('b.pdf', 'a.pdf'), run('mv b.pdf a.pdf')]) {
      await writeFile(join(root, 'a.pdf'), PDF)
      await writeFile(join(root, 'b.pdf'), other)
      const { coder } = start([run('rm a.pdf'), step, run('printf x >> a.pdf')])
      const id = JSON.stringify(step)
      await coder.run(id, root, 'x', 'edits', (event) => event.type === 'approval' && coder.answer(event.id, 'allow'))
      await coder.undo(id)
      expect(await files()).toEqual(['a.pdf', 'b.pdf'])
      expect(await same('a.pdf')).toBe(true)
      expect(await same('b.pdf', other)).toBe(true)
      expect(await coder.changes(id)).toEqual([])
    }
  })

  it('goes back when two files swap names over several steps', async () => {
    const other = Buffer.concat([PDF, Buffer.from('other')])
    await writeFile(join(root, 'a.pdf'), PDF)
    await writeFile(join(root, 'b.pdf'), other)
    const { coder, go } = start([run('mv a.pdf t.pdf'), run('mv b.pdf a.pdf'), run('mv t.pdf b.pdf')])
    await go('t1')
    expect(await same('b.pdf')).toBe(true)
    await coder.undo('s')
    expect(await files()).toEqual(['a.pdf', 'b.pdf'])
    expect(await same('a.pdf')).toBe(true)
    expect(await same('b.pdf', other)).toBe(true)
  })

  it('undoes one moved and changed file alone, and keeping it forgets both its places', async () => {
    for (const decision of ['reject', 'accept'] as const) {
      await rm(join(root, 'Pictures'), { recursive: true, force: true })
      await writeFile(join(root, 'photo.jpg'), PDF)
      const { coder } = start([run('mkdir Pictures && mv photo.jpg Pictures/'), run('printf edited >> Pictures/photo.jpg')])
      await coder.run(decision, root, 'x', 'edits', (event) => event.type === 'approval' && coder.answer(event.id, 'allow'))
      expect(await coder.decide(decision, 'Pictures/photo.jpg', null, decision)).toEqual([])
      expect(await files()).toEqual([decision === 'reject' ? 'photo.jpg' : 'Pictures/photo.jpg'])
      if (decision === 'reject') expect(await same('photo.jpg')).toBe(true)
    }
  })

  it('keeps moving text as text, with later edits undone too', async () => {
    await writeFile(join(root, 'a.txt'), 'one\n')
    const { coder, go } = start([move('a.txt', 'notes/a.txt'), tool({ tool: 'edit', path: 'notes/a.txt', find: 'one', replace: 'two' })])
    await go('t1')
    await coder.undo('s')
    expect(await files()).toEqual(['a.txt'])
    expect(await readFile(join(root, 'a.txt'), 'utf8')).toBe('one\n')
  })
})

it('won’t change or delete a text file in another encoding through its words, which would damage it', async () => {
  const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]) // "café" in Latin-1
  await writeFile(join(root, 'menu.txt'), latin)
  await mkdir(join(root, 'x'))
  const { coder, go } = start([tool({ tool: 'edit', path: 'menu.txt', find: 'caf', replace: 'CAF' }), tool({ tool: 'write', path: 'menu.txt', content: 'x' }), tool({ tool: 'delete', path: 'menu.txt' })])
  await go('t1')
  expect((await readFile(join(root, 'menu.txt'))).equals(latin)).toBe(true)
  expect(await coder.changes('s')).toEqual([])
})
