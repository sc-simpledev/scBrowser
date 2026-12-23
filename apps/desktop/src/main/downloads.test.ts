import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DownloadInfo } from '@scbrowser/shared'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, shell: { openPath: async () => '', showItemInFolder: () => undefined } }))
const { DownloadManager } = await import('./downloads')

/** A download as Chromium hands it over, which the test can finish as it likes. */
function fakeItem(url: string, filename: string, redirectedFrom: string[] = []) {
  const handlers: Record<string, (event: unknown, state: string) => void> = {}
  const item = {
    savedTo: '',
    asked: false,
    getURL: () => url,
    getURLChain: () => [...redirectedFrom, url],
    getFilename: () => filename,
    setSavePath: (path: string) => (item.savedTo = path),
    setSaveDialogOptions: () => (item.asked = true),
    getSavePath: () => item.savedTo,
    getReceivedBytes: () => 10,
    getTotalBytes: () => 100,
    isPaused: () => false,
    resumable: false,
    resumed: 0,
    cancelled: 0,
    canResume: () => item.resumable,
    resume: () => void item.resumed++,
    // Chromium says it's done at once.
    cancel: () => {
      item.cancelled++
      handlers.done?.({}, 'cancelled')
    },
    on: (event: string, handler: (event: unknown, state: string) => void) => (handlers[event] = handler),
    once: (event: string, handler: (event: unknown, state: string) => void) => (handlers[event] = handler),
    update: (state: string) => handlers.updated?.({}, state),
    finish: (state: string) => handlers.done?.({}, state)
  }
  return item
}

function setup(settings: { downloadDir: string; askWhereToSave: boolean }) {
  const rows = new Map<string, DownloadInfo>()
  const repo = { save: (info: DownloadInfo) => rows.set(info.id, { ...info }), list: () => [...rows.values()], find: (id: string) => rows.get(id), remove: (id: string) => rows.delete(id), clearFinished: () => undefined, clearFinishedSince: () => undefined }
  let willDownload: (event: unknown, item: unknown, contents: unknown) => void = () => undefined
  const fetched: string[] = []
  const session = { on: (_event: string, handler: typeof willDownload) => (willDownload = handler), downloadURL: (url: string) => fetched.push(url) }
  const progress: { active: number; fraction: number | null }[] = []
  const manager = new DownloadManager(repo as never, { get: () => ({ ...settings, downloadRules: [] }) } as never, (now) => progress.push(now))
  manager.attach(session as never)
  return { manager, progress, rows, fetched, settings, start: (item: ReturnType<typeof fakeItem>) => willDownload({}, item, null) }
}

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })))

describe('trying a failed download again', () => {
  it('fetches its address again into the same folder, without asking, in place of the failed row', () => {
    const first = mkdtempSync(join(tmpdir(), 'scb-dl-'))
    const elsewhere = mkdtempSync(join(tmpdir(), 'scb-dl-'))
    dirs.push(first, elsewhere)
    const { manager, rows, fetched, settings, start } = setup({ downloadDir: first, askWhereToSave: false })
    const failed = fakeItem('https://files.example/report.pdf', 'report.pdf')
    start(failed)
    failed.finish('interrupted')
    const [row] = [...rows.values()]
    expect(row).toMatchObject({ state: 'interrupted', path: join(first, 'report.pdf') })

    // Asking where to save, and a different default folder since, don't move the second try.
    Object.assign(settings, { downloadDir: elsewhere, askWhereToSave: true })
    manager.act(row!.id, 'retry')
    expect(fetched).toEqual(['https://files.example/report.pdf'])
    const retried = fakeItem('https://files.example/report.pdf', 'report.pdf')
    start(retried)
    expect(retried.asked).toBe(false)
    expect(retried.savedTo).toBe(join(first, 'report.pdf'))
    expect(rows.has(row!.id)).toBe(false)
    expect([...rows.values()]).toMatchObject([{ state: 'progressing', url: 'https://files.example/report.pdf' }])
  })

  it('fetches once however fast Try again is pressed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-dl-'))
    dirs.push(dir)
    const { manager, rows, fetched, start } = setup({ downloadDir: dir, askWhereToSave: false })
    const failed = fakeItem('https://files.example/report.pdf', 'report.pdf')
    start(failed)
    failed.finish('interrupted')
    const [row] = [...rows.values()]
    // The second press lands before Chromium hands the first try over, while the failed row is still there.
    manager.act(row!.id, 'retry')
    manager.act(row!.id, 'retry')
    expect(fetched).toEqual(['https://files.example/report.pdf'])
    start(fakeItem('https://files.example/report.pdf', 'report.pdf'))
    expect([...rows.values()]).toHaveLength(1)
  })

  it('takes the failed row’s place when the address redirects this time', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-dl-'))
    dirs.push(dir)
    const { manager, rows, start } = setup({ downloadDir: dir, askWhereToSave: false })
    const failed = fakeItem('https://files.example/report.pdf', 'report.pdf')
    start(failed)
    failed.finish('interrupted')
    const [row] = [...rows.values()]
    manager.act(row!.id, 'retry')
    // Chromium gives the item the address it ended up at, after the redirect.
    start(fakeItem('https://cdn.example/x/report.pdf', 'report.pdf', ['https://files.example/report.pdf']))
    expect(rows.has(row!.id)).toBe(false)
    expect([...rows.values()]).toHaveLength(1)
  })

  it('is only for stopped downloads with a web address', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-dl-'))
    dirs.push(dir)
    const { manager, rows, fetched, start } = setup({ downloadDir: dir, askWhereToSave: false })
    const done = fakeItem('https://files.example/a.zip', 'a.zip')
    start(done)
    done.finish('completed')
    const local = fakeItem('blob:https://files.example/1234', 'b.bin')
    start(local)
    local.finish('cancelled')
    for (const row of rows.values()) manager.act(row.id, 'retry')
    expect(fetched).toEqual([])
  })
})

describe('a download that breaks off part way, which Chromium could still carry on', () => {
  const brokenOff = (resumable: boolean) => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-dl-'))
    dirs.push(dir)
    const all = setup({ downloadDir: dir, askWhereToSave: false })
    const item = fakeItem('https://files.example/big.iso', 'big.iso')
    item.resumable = resumable
    all.start(item)
    item.update('interrupted')
    const [row] = all.manager.list()
    expect(row!.state).toBe('interrupted')
    return { ...all, item, id: row!.id }
  }

  it('isn’t counted as in progress any more', () => {
    const { progress } = brokenOff(true)
    expect(progress.at(-1)).toEqual({ active: 0, fraction: null })
  })

  it('carries on from where it was with Try again, or is fetched afresh when it can’t', () => {
    const going = brokenOff(true)
    going.manager.act(going.id, 'retry')
    expect([going.item.resumed, going.fetched]).toEqual([1, []])
    going.item.update('progressing')
    expect(going.progress.at(-1)!.active).toBe(1)

    const stuck = brokenOff(false)
    stuck.manager.act(stuck.id, 'retry')
    expect([stuck.item.cancelled, stuck.fetched]).toEqual([1, ['https://files.example/big.iso']])
    stuck.start(fakeItem('https://files.example/big.iso', 'big.iso'))
    expect(stuck.manager.list().map((one) => one.state)).toEqual(['progressing'])
  })

  it('leaves the list with Remove, and doesn’t come back', () => {
    const { manager, item, id, rows } = brokenOff(true)
    manager.act(id, 'remove')
    expect([item.cancelled, manager.list()]).toEqual([1, []])
    item.update('interrupted')
    expect(rows.size).toBe(0)
  })
})
