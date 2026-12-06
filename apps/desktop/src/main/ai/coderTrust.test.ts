import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { KeyValueRepo } from '../storage/kv'
import { KvCoderTrust } from './coderTrust'

const memoryKv = () => {
  const values = new Map<string, unknown>()
  return { get: (key: string) => structuredClone(values.get(key)), set: (key: string, value: unknown) => values.set(key, structuredClone(value)), delete: (key: string) => values.delete(key) } as unknown as KeyValueRepo
}

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'coder-trust-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('KvCoderTrust', () => {
  it.skipIf(process.platform === 'win32')('treats a linked folder and its real path as one project', async () => {
    const real = await realpath(dir)
    const linked = join(tmpdir(), `coder-trust-link-${Date.now()}`)
    await symlink(real, linked)
    try {
      const trust = new KvCoderTrust(memoryKv())
      // Settings name the folder as it was picked; a run uses its real path.
      trust.setRules(linked, { allow: [], deny: ['rm*'] })
      expect(trust.rules(real).deny).toEqual(['rm*'])
      trust.trust(real, 'hooks', 'abc')
      expect(trust.trusted(linked, 'hooks')).toBe('abc')
    } finally {
      await rm(linked, { force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('still applies rules saved earlier under a linked name, and moves them on saving', async () => {
    const real = await realpath(dir)
    const linked = join(tmpdir(), `coder-trust-old-${Date.now()}`)
    await symlink(real, linked)
    try {
      const kv = memoryKv()
      kv.set('coder:rules', { [linked]: { allow: [], deny: ['git push*'] } })
      const trust = new KvCoderTrust(kv)
      expect(trust.rules(real).deny).toEqual(['git push*'])
      trust.setRules(real, { allow: ['npm test*'], deny: ['git push*'] })
      expect(kv.get('coder:rules')).toEqual({ [real]: { allow: ['npm test*'], deny: ['git push*'] } })
    } finally {
      await rm(linked, { force: true })
    }
  })

  it('keeps a missing folder under its own name', () => {
    const trust = new KvCoderTrust(memoryKv())
    trust.setRules('/no/such/folder', { allow: ['ls*'], deny: [] })
    expect(trust.rules('/no/such/folder').allow).toEqual(['ls*'])
    trust.setRules('/no/such/folder', { allow: [], deny: [] })
    expect(trust.rules('/no/such/folder').allow).toEqual([])
  })
})
