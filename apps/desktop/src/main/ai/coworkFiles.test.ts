import { chmodSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync, existsSync, utimesSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isCoworkOutputs, type CoworkFolder, type CoworkOutputs } from '@scbrowser/shared'
import { CoworkFiles, systemFolder } from './coworkFiles'
import { docxText, xlsxText } from './officeFiles'
import { reportDocx } from '../reports/reportDocx'
import { reportPptx } from '../reports/reportPptx'

let base: string
let work: string
let profile: string
let bin: string
let files: CoworkFiles
let folder: CoworkFolder
const store = new Map<string, unknown>()

beforeEach(async () => {
  // The real path: Windows' temp folder has a short name (RUNNER~1) that realpath writes out in full.
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'cowork-')))
  work = join(base, 'Work')
  profile = join(base, 'profile')
  bin = join(base, 'bin')
  for (const dir of [work, profile, bin]) mkdirSync(dir)
  store.clear()
  files = new CoworkFiles({
    home: join(profile, 'cowork'),
    refused: [profile],
    store: { get: (key) => store.get(key), set: (key, value) => store.set(key, value) },
    readPdf: async () => null,
    picture: async () => 'data:image/jpeg;base64,AAAA',
    // The system's bin, standing in: moved aside where it can be looked at.
    trash: async (path) => renameSync(path, join(bin, `${Date.now()}-${basename(path)}`)),
    docx: reportDocx,
    pptx: (report) => reportPptx(report)
  })
  folder = await files.grant(work)
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('handing a folder over', () => {
  it('refuses system folders and scTerra’s own, and folders holding it', async () => {
    const system = process.platform === 'win32' ? ['C:\\', 'C:\\Windows'] : ['/', '/etc']
    for (const path of system) await expect(files.grant(path)).rejects.toThrow(/system/)
    await expect(files.grant(profile)).rejects.toThrow(/scTerra’s own/)
    await expect(files.grant(base)).rejects.toThrow(/holds scTerra’s own files/)
    await expect(files.grant(join(base, 'missing'))).rejects.toThrow(/isn’t there/)
  })

  it('takes a Mac’s temp folders as the person’s, and the rest of /private as the system’s', () => {
    for (const path of ['/', '/etc', '/private', '/private/etc', '/private/var', '/private/var/folders', '/private/var/folders/zz', '/usr/local', '/Library', '/System/Volumes']) expect(systemFolder(path, 'darwin')).toBe(true)
    for (const path of ['/private/tmp', '/private/tmp/work', '/private/var/folders/zz/abc123/T/cowork-1/Work', '/Users/sam/Documents', '/tmp/work', '/home/sam/Downloads']) expect(systemFolder(path, 'darwin')).toBe(false)
    expect(systemFolder('C:\\Windows\\System32', 'win32')).toBe(true)
    expect(systemFolder('C:\\Users\\sam\\Documents', 'win32')).toBe(false)
  })

  it('remembers recent folders and each chat’s, and only grants recent ones again', async () => {
    expect((await files.recent()).map((one) => one.path)).toEqual([work])
    await expect(files.grantRecent('/home')).rejects.toThrow(/picked before/)
    expect((await files.grantRecent(work)).id).toBe(folder.id)
    files.rememberForChat('chat-1', folder.id)
    expect((await files.forChat('chat-1'))?.path).toBe(work)
    files.rememberForChat('chat-1', null)
    expect(await files.forChat('chat-1')).toBeNull()
    expect(files.folder('not-an-id')).toBeNull()
    // Taken off the list, a folder can't be granted from it any more, only picked again (1.1.6).
    files.forgetRecent(work)
    expect(await files.recent()).toEqual([])
    await expect(files.grantRecent(work)).rejects.toThrow(/picked before/)
  })
})

describe('paths', () => {
  it('can’t reach outside the folder, by .. or by a link', async () => {
    writeFileSync(join(base, 'secret.txt'), 'top secret')
    await expect(files.read(folder, '../secret.txt', 0)).rejects.toThrow(/inside the folder/)
    symlinkSync(base, join(work, 'escape'))
    await expect(files.read(folder, 'escape/secret.txt', 0)).rejects.toThrow(/out of the folder/)
    await expect(files.write(folder, 'escape/new.txt', 'x', 'r1')).rejects.toThrow(/out of the folder/)
    expect(existsSync(join(base, 'new.txt'))).toBe(false)
    // An absolute path inside the folder is taken as the path inside it.
    writeFileSync(join(work, 'a.txt'), 'hello')
    expect((await files.read(folder, join(work, 'a.txt'), 0)).text).toContain('hello')
  })

  it('keeps away from key folders and programs', async () => {
    mkdirSync(join(work, '.ssh'))
    writeFileSync(join(work, '.ssh', 'id_ed25519'), 'key')
    await expect(files.read(folder, '.ssh/id_ed25519', 0)).rejects.toThrow(/keys or passwords/)
    await expect(files.write(folder, 'run.sh', 'rm -rf ~', 'r1')).rejects.toThrow(/Programs and scripts/)
    writeFileSync(join(work, 'notes.txt'), 'x')
    await expect(files.move(folder, 'notes.txt', 'notes.desktop', 'r1')).rejects.toThrow(/program or script/)
  })

  it('keeps away from a key folder reached through a link inside the folder too', async () => {
    mkdirSync(join(work, '.ssh'))
    writeFileSync(join(work, '.ssh', 'id_ed25519'), 'key')
    symlinkSync(join(work, '.ssh'), join(work, 'keys'))
    await expect(files.read(folder, 'keys/id_ed25519', 0)).rejects.toThrow(/keys or passwords/)
    await expect(files.write(folder, 'keys/config', 'Host *', 'r1')).rejects.toThrow(/keys or passwords/)
  })

  it('won’t use an undo id that could name another folder', async () => {
    await expect(files.write(folder, 'a.txt', 'x', '../../escape')).rejects.toThrow(/can’t change files/)
    expect(existsSync(join(work, 'a.txt'))).toBe(false)
  })
})

describe('reading', () => {
  it('lists, reads text in parts and says what it can’t read', async () => {
    mkdirSync(join(work, 'Receipts'))
    writeFileSync(join(work, 'Receipts', 'march.txt'), 'Coles 20')
    mkdirSync(join(work, 'node_modules'))
    const listing = await files.list(folder, undefined, 2)
    expect(listing).toContain('Receipts/')
    expect(listing).toContain('Receipts/march.txt')
    expect(listing).not.toContain('node_modules')
    writeFileSync(join(work, 'long.txt'), 'a'.repeat(70_000))
    const first = await files.read(folder, 'long.txt', undefined)
    expect(first.text).toContain('Read on with from: 60000')
    const rest = await files.read(folder, 'long.txt', 60_000)
    expect(rest.text).not.toContain('Read on')
    writeFileSync(join(work, 'blob.bin'), Buffer.from([0, 1, 2, 0]))
    expect((await files.read(folder, 'blob.bin', 0)).text).toContain("isn't text")
    writeFileSync(join(work, 'sheet.csv'), Buffer.from('Café,£4', 'latin1'))
    expect((await files.read(folder, 'sheet.csv', 0)).text).toContain('Café,£4')
    writeFileSync(join(work, 'photo.png'), 'png')
    expect((await files.read(folder, 'photo.png', 0)).images).toEqual(['data:image/jpeg;base64,AAAA'])
  })
})

it('dates files by the person’s own day, not the one in Greenwich', async () => {
  const zone = process.env.TZ
  try {
    process.env.TZ = 'Australia/Sydney'
    writeFileSync(join(work, 'today.txt'), 'x')
    const breakfast = new Date(2026, 11, 22, 8)
    utimesSync(join(work, 'today.txt'), breakfast, breakfast)
    expect(await files.list(folder, undefined, 1)).toContain('today.txt (1 B, 2026-12-22)')
  } finally {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }
})

describe('changing, and Undo', () => {
  it('makes Word and Excel files from Markdown and CSV', async () => {
    await files.write(folder, 'Summary.docx', '# Summary\n\nIt went well.\n\n- One\n- Two', 'r1')
    expect(docxText(readFileSync(join(work, 'Summary.docx')))).toContain('It went well.')
    await files.write(folder, 'Sheets/Expenses.xlsx', 'Shop,Amount\nColes,20\nAldi,5.5', 'r1')
    const sheet = xlsxText(readFileSync(join(work, 'Sheets', 'Expenses.xlsx')))
    expect(sheet).toContain('Coles')
    expect(sheet).toContain('5.5')
  })

  it('puts the folder back as it was, newest change first', async () => {
    writeFileSync(join(work, 'keep.md'), 'mine')
    writeFileSync(join(work, 'old.txt'), 'old')
    writeFileSync(join(work, 'bin-me.txt'), 'bye')
    await files.write(folder, 'keep.md', 'replaced', 'r1')
    await files.write(folder, 'Deep/New/made.md', 'new', 'r1')
    await files.makeFolder(folder, 'Archive', 'r1')
    const moved = await files.move(folder, 'old.txt', 'Archive', 'r1')
    expect(moved.message).toContain('Archive/old.txt')
    const removed = await files.remove(folder, 'bin-me.txt', 'r1')
    expect(removed.outputs.files.map((file) => `${file.kind} ${file.path}`)).toEqual(['changed keep.md', 'created Deep/New/made.md', 'folder Archive', 'moved Archive/old.txt', 'deleted bin-me.txt'])
    expect(await files.outputPath('r1', 'Deep/New/made.md')).toBe(join(work, 'Deep', 'New', 'made.md'))
    expect(await files.outputPath('r1', 'keep-not-listed.md')).toBeNull()

    const result = await files.undo('r1')
    expect(result.kept).toEqual([])
    expect(readFileSync(join(work, 'keep.md'), 'utf8')).toBe('mine')
    expect(readFileSync(join(work, 'old.txt'), 'utf8')).toBe('old')
    expect(readFileSync(join(work, 'bin-me.txt'), 'utf8')).toBe('bye')
    // Folders made on the way are gone too.
    expect(existsSync(join(work, 'Deep'))).toBe(false)
    expect(existsSync(join(work, 'Archive'))).toBe(false)
    expect(result.outputs?.undone).toBe(true)
    // Twice does nothing more.
    expect((await files.undo('r1')).undone).toBe(0)
  })

  it('puts back one file on its own, leaving the rest, and Undo of the whole reply after it (1.1.6)', async () => {
    writeFileSync(join(work, 'keep.md'), 'mine')
    writeFileSync(join(work, 'old.txt'), 'old')
    await files.write(folder, 'keep.md', 'replaced', 'r9')
    await files.write(folder, 'made.md', 'new', 'r9')
    await files.move(folder, 'old.txt', 'moved.txt', 'r9')
    const one = await files.undoFile('r9', 'keep.md')
    expect(one).toMatchObject({ undone: 1, kept: [] })
    expect(readFileSync(join(work, 'keep.md'), 'utf8')).toBe('mine')
    expect(readFileSync(join(work, 'made.md'), 'utf8')).toBe('new')
    expect(one.outputs?.files.find((file) => file.path === 'keep.md')?.undone).toBe(true)
    expect(isCoworkOutputs(one.outputs)).toBe(true)
    // A move only goes back with the whole reply.
    expect((await files.undoFile('r9', 'moved.txt')).undone).toBe(0)
    expect(existsSync(join(work, 'moved.txt'))).toBe(true)
    // The file put back isn't taken for one changed since.
    const rest = await files.undo('r9')
    expect(rest.kept).toEqual([])
    expect(existsSync(join(work, 'made.md'))).toBe(false)
    expect(readFileSync(join(work, 'old.txt'), 'utf8')).toBe('old')
    expect(readFileSync(join(work, 'keep.md'), 'utf8')).toBe('mine')
  })

  it('leaves a file changed since alone when put back on its own', async () => {
    await files.write(folder, 'draft.md', 'from the assistant', 'r10')
    writeFileSync(join(work, 'draft.md'), 'the person’s own edit')
    const result = await files.undoFile('r10', 'draft.md')
    expect(result.kept).toEqual(['draft.md'])
    expect(readFileSync(join(work, 'draft.md'), 'utf8')).toBe('the person’s own edit')
    expect(result.outputs?.files[0]?.undone).toBeUndefined()
    expect((await files.undoFile('r10', '../outside.md')).outputs).toBeNull()
  })

  it('leaves a file the person changed since, and names it', async () => {
    await files.write(folder, 'draft.md', 'from the assistant', 'r2')
    writeFileSync(join(work, 'draft.md'), 'the person’s own edit')
    const result = await files.undo('r2')
    expect(result.kept).toEqual(['draft.md'])
    expect(readFileSync(join(work, 'draft.md'), 'utf8')).toBe('the person’s own edit')
  })

  it.skipIf(process.platform === 'win32')('keeps a private file private when it replaces it, and never makes one a program', async () => {
    writeFileSync(join(work, 'diary.md'), 'mine', { mode: 0o600 })
    chmodSync(join(work, 'diary.md'), 0o600)
    await files.write(folder, 'diary.md', 'replaced', 'r5')
    expect(statSync(join(work, 'diary.md')).mode & 0o777).toBe(0o600)
    writeFileSync(join(work, 'tool'), '#!/bin/sh\necho hi\n')
    chmodSync(join(work, 'tool'), 0o755)
    await files.write(folder, 'tool', 'echo changed', 'r5')
    expect(statSync(join(work, 'tool')).mode & 0o111).toBe(0)
    await files.write(folder, 'fresh.md', 'new', 'r5')
    expect(statSync(join(work, 'fresh.md')).mode & 0o066).toBe(0o044 & ~process.umask())
  })

  it('names a deleted file it can’t bring back, once its copy has gone', async () => {
    writeFileSync(join(work, 'gone.txt'), 'bye')
    await files.remove(folder, 'gone.txt', 'r6')
    rmSync(join(profile, 'cowork', 'r6', 'copies'), { recursive: true, force: true })
    const result = await files.undo('r6')
    expect(result.undone).toBe(0)
    expect(result.kept).toEqual(['gone.txt (in the bin)'])
  })

  it('never overwrites with a move, and only deletes empty folders', async () => {
    writeFileSync(join(work, 'a.txt'), 'a')
    writeFileSync(join(work, 'b.txt'), 'b')
    await expect(files.move(folder, 'a.txt', 'b.txt', 'r3')).rejects.toThrow(/already at/)
    mkdirSync(join(work, 'Full'))
    writeFileSync(join(work, 'Full', 'x.txt'), 'x')
    await expect(files.remove(folder, 'Full', 'r3')).rejects.toThrow(/isn’t empty/)
    await expect(files.remove(folder, '', 'r3')).rejects.toThrow(/can’t be deleted/)
  })

  it('lists at most what a saved chat takes, and still undoes every change', async () => {
    let outputs = null as CoworkOutputs | null
    for (let index = 0; index < 505; index++) outputs = (await files.makeFolder(folder, `Box ${index}`, 'r7')).outputs
    expect(outputs!.files).toHaveLength(500)
    expect(isCoworkOutputs(outputs)).toBe(true)
    expect((await files.undo('r7')).undone).toBe(505)
    expect(existsSync(join(work, 'Box 504'))).toBe(false)
  })

  it('reads an undo record back after a restart', async () => {
    await files.write(folder, 'later.md', 'x', 'r4')
    const again = new CoworkFiles({ ...(files as unknown as { deps: ConstructorParameters<typeof CoworkFiles>[0] }).deps })
    expect((await again.undo('r4')).undone).toBe(1)
    expect(existsSync(join(work, 'later.md'))).toBe(false)
  })
})

describe('prune', () => {
  it('clears copies after a week and records after three months', async () => {
    writeFileSync(join(work, 'x.txt'), 'x')
    await files.write(folder, 'x.txt', 'y', 'week')
    await files.write(folder, 'z.txt', 'z', 'old')
    const home = join(profile, 'cowork')
    const days = (count: number) => new Date(Date.now() - count * 86_400_000)
    utimesSync(join(home, 'week'), days(8), days(8))
    utimesSync(join(home, 'old'), days(91), days(91))
    await files.prune()
    expect(existsSync(join(home, 'week', 'journal.json'))).toBe(true)
    expect(existsSync(join(home, 'week', 'copies'))).toBe(false)
    expect(existsSync(join(home, 'old'))).toBe(false)
  })
})
