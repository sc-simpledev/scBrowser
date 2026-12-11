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

describe('AiStore and scTerra AI’s server (1.1.6)', () => {
  const hostedStore = (capabilities?: object) => {
    process.env.SCTERRA_AI_URL = 'https://ai.example/v1'
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const asked: string[] = []
    const store = new AiStore(new KeyValueRepo(db), async (url) => {
      asked.push(url)
      return { data: [{ id: 'scterra-chat', ...(capabilities ? { capabilities } : {}) }] }
    })
    return { store, asked }
  }

  it('says photos are unknown until the server answers, then what it said, and tells pages', async () => {
    const { store, asked } = hostedStore({ tools: true, vision: true })
    const told = vi.fn()
    store.subscribe(told)
    store.enableHosted()
    told.mockClear()
    expect(store.status().vision).toBeNull()
    await vi.waitFor(() => expect(store.status().vision).toBe(true))
    expect(told).toHaveBeenCalled()
    expect(await store.hostedFeaturesFresh()).toEqual({ tools: true, vision: true })
    expect(asked).toEqual(['https://ai.example/v1/models'])
    delete process.env.SCTERRA_AI_URL
  })

  it('gives an older server, which says nothing, no tools and no photos', async () => {
    const { store } = hostedStore()
    store.enableHosted()
    expect(await store.hostedFeaturesFresh()).toEqual({ tools: false, vision: false })
    expect(store.status().vision).toBe(false)
    delete process.env.SCTERRA_AI_URL
  })

  it('never asks when scTerra AI isn’t set up', async () => {
    const { store, asked } = hostedStore({ tools: true, vision: true })
    expect(store.hostedFeatures()).toBeNull()
    expect(await store.hostedFeaturesFresh()).toBeNull()
    store.status()
    expect(asked).toEqual([])
    delete process.env.SCTERRA_AI_URL
  })
})

describe('the default-browser bonus on scTerra AI’s requests (1.1.6)', () => {
  it('goes only to scTerra AI, and is never saved with a key', async () => {
    const { store, a } = await setup()
    store.hostedHeaders = () => ({ 'x-scterra-boost': 'default' })
    expect((await store.secret('scterra')).headers).toEqual({ 'x-scterra-boost': 'default' })
    expect((await store.secret(a)).headers).toEqual({})
  })
})
