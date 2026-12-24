import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const userData = mkdtempSync(join(tmpdir(), 'scb-kept-'))
vi.mock('electron', () => ({ app: { getPath: () => userData, isPackaged: true } }))
const started = vi.hoisted(() => [] as string[][])
vi.mock('node:child_process', async (real) => ({ ...(await real<typeof import('node:child_process')>()), spawn: (_program: string, args: string[]) => (started.push(args), { unref: () => undefined }) }))
const { readFlags, setFlag } = await import('./flags')
const { openPrivateWindow, sweepPrivate } = await import('./private')

afterEach(() => vi.unstubAllEnvs())

describe('the flags file', () => {
  it('is replaced whole, never written over, so half of one can’t be left', () => {
    setFlag('aurora', true)
    const before = statSync(join(userData, 'flags.json')).ino
    setFlag('new-sidebar', true)
    expect(readFlags()).toEqual(['aurora', 'new-sidebar'])
    if (process.platform !== 'win32') expect(statSync(join(userData, 'flags.json')).ino).not.toBe(before)
    expect(readdirSync(userData)).toEqual(['flags.json'])
    rmSync(userData, { recursive: true, force: true })
  })
})

describe('a private window', () => {
  it('draws as the person set scTerra up, flags and all, as one that needs the graphics card off would stay blank', () => {
    mkdirSync(userData, { recursive: true })
    setFlag('no-gpu', true)
    setFlag('new-sidebar', true)
    openPrivateWindow({} as never, [])
    const folder = started.flat().find((arg) => arg.startsWith('--private='))!.slice('--private='.length)
    expect(JSON.parse(readFileSync(join(folder, 'flags.json'), 'utf8'))).toEqual(['no-gpu', 'new-sidebar'])
    rmSync(folder, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  })
})

describe('folders private windows leave behind', () => {
  it('are cleared even when the window never started, bookmarks and all, but not one that’s starting', () => {
    const temp = mkdtempSync(join(tmpdir(), 'scb-temp-'))
    // What `tmpdir()` reads, on each system.
    for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, temp)
    const folder = (name: string, files: Record<string, string>) => {
      const path = join(temp, `scterra-private-${name}`)
      mkdirSync(path)
      for (const [file, text] of Object.entries(files)) writeFileSync(join(path, file), text)
      return path
    }
    const never = folder('never', { 'seed.json': '{"bookmarks":[]}' })
    const old = new Date(Date.now() - 60 * 60_000)
    utimesSync(never, old, old)
    const starting = folder('starting', { 'seed.json': '{"bookmarks":[]}' })
    const open = folder('open', { 'owner.pid': String(process.pid) })
    const crashed = folder('crashed', { 'owner.pid': '2147483646' })
    sweepPrivate()
    expect([never, starting, open, crashed].map((path) => existsSync(path))).toEqual([false, true, true, false])
    expect(readFileSync(join(starting, 'seed.json'), 'utf8')).toContain('bookmarks')
    rmSync(temp, { recursive: true, force: true })
  })
})
