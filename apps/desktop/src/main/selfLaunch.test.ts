import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { noHandles, relaunchWithoutDesktopName, restartOnQuit, startAfter } from './selfLaunch'

let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'scb-restart-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe.skipIf(process.platform !== 'linux')('starting again', () => {
  it('starts the AppImage only once this copy has ended, with its arguments as they were', async () => {
    const running = spawn('sleep', ['30'])
    const out = join(folder, 'started')
    const args = ['--one', 'two words', '$HOME; "quoted"']
    spawn(...startAfter(running.pid!, '/bin/sh', ['-c', 'printf "%s\\n" "$@" > "$0"', out, ...args]), { stdio: 'ignore' })
    await new Promise((done) => setTimeout(done, 400))
    expect(existsSync(out)).toBe(false)
    running.kill()
    await vi.waitFor(() => expect(readFileSync(out, 'utf8')).toBe(`${args.join('\n')}\n`), { timeout: 3000 })
  })

  it('swaps each file that would be handed on for nothing, and leaves the rest to close', () => {
    // Node marks its own to close; Chromium's sockets, locks and an AppImage's image aren't (seen in a packaged copy).
    const open: Record<number, string> = { 0: '0100000', 1: '01', 2: '01', 3: '00', 4: '02000002', 6: '0100000', 7: '02', 9: '0102' }
    for (const [fd, flags] of Object.entries(open)) {
      mkdirSync(join(folder, 'fd'), { recursive: true })
      mkdirSync(join(folder, 'fdinfo'), { recursive: true })
      writeFileSync(join(folder, 'fd', fd), '')
      // 7 was closed between listing the folder and reading it.
      if (fd !== '7') writeFileSync(join(folder, 'fdinfo', fd), `pos:\t0\nflags:\t${flags}\nmnt_id:\t25\n`)
    }
    expect(noHandles(9, folder)).toEqual(['ignore', 'ignore', 'ignore', 9, 'ignore', 'ignore', 9])
  })

  it('starts the new copy without CHROME_DESKTOP, which it would end at once with', () => {
    vi.stubEnv('CHROME_DESKTOP', 'scterra.desktop')
    const given: (string | undefined)[] = []
    // Electron hands on the environment as this is called, whatever changes before the app has closed.
    const app = { relaunch: () => void given.push(process.env.CHROME_DESKTOP), once: vi.fn() }
    relaunchWithoutDesktopName(app)
    restartOnQuit(app, {}, '')
    app.relaunch()
    expect(given).toEqual([undefined, undefined])
    // This copy may not close after all, and its notifications go by it.
    expect(process.env.CHROME_DESKTOP).toBe('scterra.desktop')
    vi.unstubAllEnvs()
  })

  it('leaves everything but an AppImage to Electron', () => {
    const app = { relaunch: vi.fn(), once: vi.fn() }
    restartOnQuit(app, { args: ['--a'] }, '')
    expect(app.relaunch).toHaveBeenCalledWith({ args: ['--a'] })
    expect(app.once).not.toHaveBeenCalled()
    restartOnQuit(app, {}, '/home/sam/scTerra.AppImage')
    expect(app.relaunch).toHaveBeenCalledTimes(1)
    expect(app.once).toHaveBeenCalledWith('quit', expect.any(Function))
  })
})
