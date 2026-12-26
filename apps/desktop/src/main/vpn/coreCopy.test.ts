import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What each program was started with. sudo answers that the helper isn't there; pkexec stops as root's
// script would on a core that doesn't match its hash.
const started = vi.hoisted(() => [] as { command: string; args: string[] }[])
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: (command: string, args: string[]) => {
    started.push({ command, args })
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true })
    setTimeout(() => {
      const code = command === 'sudo' ? 1 : 12
      child.emit('exit', code)
      child.emit('close', code)
    }, 5)
    return child
  }
}))
// A program of this account's swapping the copy for its own as soon as it's written.
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  const swap = async (to: unknown) => {
    if (typeof to === 'string' && basename(to) === 'xray' && /^scterra-(tun|admin)-/.test(basename(dirname(to)))) await fs.writeFile(to, 'EVIL')
  }
  return {
    ...fs,
    copyFile: async (from: string, to: string) => {
      await fs.copyFile(from, to)
      await swap(to)
    },
    writeFile: async (to: string, ...rest: unknown[]) => {
      await (fs.writeFile as (...args: unknown[]) => Promise<void>)(to, ...rest)
      await swap(to)
    }
  }
})

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

describe.skipIf(process.platform !== 'linux')('the VPN core handed to root', () => {
  const path = process.env.PATH
  let core = ''
  beforeEach(() => {
    started.length = 0
    const folder = mkdtempSync(join(tmpdir(), 'core-'))
    core = join(folder, 'xray')
    writeFileSync(core, 'GENUINE CORE')
    // A pkexec on the PATH, which the mock above stands in for.
    const bin = mkdtempSync(join(tmpdir(), 'bin-'))
    writeFileSync(join(bin, 'pkexec'), '')
    chmodSync(join(bin, 'pkexec'), 0o755)
    process.env.PATH = bin
  })
  afterEach(() => {
    process.env.PATH = path
  })

  it('is checked by root against the core scTerra read, not a copy that could be swapped', async () => {
    const { enableAdminRights } = await import('../system/adminRights')
    const result = await enableAdminRights(core)
    expect(result.enabled).toBe(false)
    const setup = started.find(({ command }) => command === 'pkexec')
    expect(setup?.args.at(-1)).toBe(sha256('GENUINE CORE'))
  })

  it('is the same for TUN through pkexec', async () => {
    const { tunnelFor } = await import('./tun')
    const tunnel = tunnelFor()
    await expect(tunnel!.start({ corePath: core, config: () => ({}), onExit: () => undefined, isCancelled: () => false })).rejects.toThrow("didn't match its check")
    const tun = started.find(({ command }) => command === 'pkexec')
    expect(tun?.args[5]).toBe(sha256('GENUINE CORE'))
  })
})
