import { describe, expect, it, vi } from 'vitest'
import { fitTools, HostedFeatures, readCapabilities } from './hostedFeatures'

const answer = (capabilities?: object) => ({ object: 'list', data: [{ id: 'scterra-chat', object: 'model', ...(capabilities ? { capabilities } : {}) }] })

describe('readCapabilities', () => {
  it('reads what the server says it can do', () => {
    expect(readCapabilities(answer({ tools: true, vision: true }))).toEqual({ tools: true, vision: true })
    expect(readCapabilities(answer({ tools: true, vision: false }))).toEqual({ tools: true, vision: false })
  })

  it('gives a server from 1.1.5 or earlier, which says nothing, neither', () => {
    expect(readCapabilities(answer())).toEqual({ tools: false, vision: false })
  })

  it('takes nothing but true as yes, whatever comes back', () => {
    for (const body of [null, 'text', {}, { data: [] }, { data: 'x' }, answer({ tools: 'true', vision: 1 })]) {
      expect(readCapabilities(body)).toEqual({ tools: false, vision: false })
    }
  })
})

describe('fitTools', () => {
  const own = Array.from({ length: 25 }, (_, index) => ({ name: `own_${index}` }))
  const mcp = Array.from({ length: 40 }, (_, index) => ({ name: `mcp__files__${index}` }))

  it('leaves MCP servers’ tools off, from the end, where the server says how many it takes or is one that took 32', () => {
    expect(fitTools([...own, ...mcp, { name: 'github' }], { tools: true, vision: false }).map((tool) => tool.name)).toEqual([...own, ...mcp.slice(0, 6), { name: 'github' }].map((tool) => tool.name))
    expect(fitTools([...own, ...mcp], { tools: true, vision: false, maxTools: 50 })).toHaveLength(50)
    expect(readCapabilities(answer({ tools: true, vision: true, maxTools: 128 }))).toEqual({ tools: true, vision: true, maxTools: 128 })
    expect(readCapabilities(answer({ tools: true, vision: true, maxTools: 'all' }))).toEqual({ tools: true, vision: true })
  })

  it('leaves everything on when it fits', () => {
    expect(fitTools([...own, ...mcp], { tools: true, vision: false, maxTools: 128 })).toEqual([...own, ...mcp])
    expect(fitTools(own, null)).toBe(own)
  })
})

describe('HostedFeatures', () => {
  const setup = (bodies: Array<object | Error>) => {
    let time = 0
    const urls: string[] = []
    const changed = vi.fn()
    const fetchJson = vi.fn(async (url: string) => {
      urls.push(url)
      const next = bodies.shift() ?? new Error('no more answers')
      if (next instanceof Error) throw next
      return next
    })
    const features = new HostedFeatures(fetchJson, changed, () => time)
    return { features, urls, changed, fetchJson, later: (ms: number) => (time += ms) }
  }

  it('asks the server once, then answers from what it said for an hour', async () => {
    const { features, urls, changed, later } = setup([answer({ tools: true, vision: true }), answer({ tools: true, vision: false })])
    expect(features.current('https://ai.example/v1/')).toBeNull()
    expect(await features.fresh('https://ai.example/v1/')).toEqual({ tools: true, vision: true })
    expect(urls).toEqual(['https://ai.example/v1/models'])
    expect(changed).toHaveBeenCalledTimes(1)
    later(59 * 60_000)
    expect(features.current('https://ai.example/v1/')).toEqual({ tools: true, vision: true })
    expect(urls).toHaveLength(1)
    // Over an hour on, the old answer stands while a new check runs, and the change is told.
    later(2 * 60_000)
    expect(await features.fresh('https://ai.example/v1/')).toEqual({ tools: true, vision: true })
    await vi.waitFor(() => expect(features.current('https://ai.example/v1/')).toEqual({ tools: true, vision: false }))
    expect(urls).toHaveLength(2)
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('keeps what it knew when the server can’t be reached, and tries again a minute on', async () => {
    const { features, urls, changed, later } = setup([answer({ tools: true, vision: true }), new Error('offline'), answer({ tools: true, vision: true })])
    await features.fresh('https://ai.example/v1')
    later(61 * 60_000)
    expect(await features.fresh('https://ai.example/v1')).toEqual({ tools: true, vision: true })
    await vi.waitFor(() => expect(urls).toHaveLength(2))
    await Promise.resolve()
    later(30_000)
    features.current('https://ai.example/v1')
    expect(urls).toHaveLength(2)
    later(31_000)
    features.current('https://ai.example/v1')
    await vi.waitFor(() => expect(urls).toHaveLength(3))
    // The same answer again isn't a change.
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('goes without, rather than guess, when the first check fails', async () => {
    const { features } = setup([new Error('offline')])
    expect(await features.fresh('https://ai.example/v1')).toBeNull()
  })

  it('waits at most a few seconds for the first answer', async () => {
    vi.useFakeTimers()
    try {
      const features = new HostedFeatures(() => new Promise(() => undefined))
      const waiting = features.fresh('https://ai.example/v1')
      await vi.advanceTimersByTimeAsync(5_000)
      expect(await waiting).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks only once while a check is running', async () => {
    const { features, fetchJson } = setup([answer({ tools: true, vision: false })])
    features.current('https://ai.example/v1')
    features.current('https://ai.example/v1')
    expect(await features.fresh('https://ai.example/v1')).toEqual({ tools: true, vision: false })
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })

  it('forgets what another address said', async () => {
    const { features, urls } = setup([answer({ tools: true, vision: true }), answer()])
    await features.fresh('https://one.example/v1')
    expect(await features.fresh('https://two.example/v1')).toEqual({ tools: false, vision: false })
    expect(urls).toEqual(['https://one.example/v1/models', 'https://two.example/v1/models'])
  })
})
