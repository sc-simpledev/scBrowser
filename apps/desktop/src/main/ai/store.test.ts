import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { migrate } from '../storage/database'
import { KeyValueRepo } from '../storage/kv'

vi.mock('electron', () => ({ safeStorage: { getSelectedStorageBackend: () => 'gnome_libsecret', setUsePlainTextEncryption: () => undefined } }))
const { AiStore } = await import('./store')

async function setup() {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  const kv = new KeyValueRepo(db)
  const store = new AiStore(kv)
  const base = { name: '', protocol: 'openai' as const, models: ['big', 'small'] }
  const a = await store.save({ ...base, id: null, baseUrl: 'https://a.example/v1' })
  const b = await store.save({ ...base, id: null, baseUrl: 'https://b.example/v1' })
  return { kv, store, a, b }
}

describe('AiStore roles', () => {
  it('clears a role when no model is chosen, rather than saving one with no model', async () => {
    const { store, a } = await setup()
    store.setRole('chat', { providerId: a, model: 'big' })
    store.setRole('fast', { providerId: a, model: 'small' })
    store.setRole('fast', { providerId: a, model: '' })
    expect(store.roles()).toEqual({ chat: { providerId: a, model: 'big' } })
    store.setRole('chat', { providerId: a, model: '' })
    expect(store.roles()).toEqual({})
    expect(store.status().ready).toBe(false)
  })

  it("leaves another provider's role alone", async () => {
    const { store, a, b } = await setup()
    store.setRole('chat', { providerId: a, model: 'big' })
    store.setRole('chat', { providerId: b, model: '' })
    expect(store.roles().chat).toEqual({ providerId: a, model: 'big' })
  })

  it('ignores a role saved with no model by an older build', async () => {
    const { kv, store, a } = await setup()
    kv.set('ai:roles', { chat: { providerId: a, model: 'big' }, fast: { providerId: a, model: '' } })
    expect(store.roles()).toEqual({ chat: { providerId: a, model: 'big' } })
  })
})
