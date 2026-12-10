import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '@scbrowser/shared'
import { HOSTED_APPS_NOTE } from './ai/chatTools'
import { readCapabilities } from './ai/hostedFeatures'

describe('1.1.6', () => {
  it('lets scTerra AI’s server say it takes tools and pictures, and gives an older one neither', () => {
    expect(readCapabilities({ data: [{ id: 'scterra-chat', capabilities: { tools: true, vision: true } }] })).toEqual({ tools: true, vision: true })
    expect(readCapabilities({ data: [{ id: 'scterra-chat' }] })).toEqual({ tools: false, vision: false })
    // No longer "yet": whether it can depends on the server, not the app.
    expect(HOSTED_APPS_NOTE).toContain('right now')
  })

  it('has What’s New first, with tools, pictures and the hourly check', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.1.6')
    const all = WHATS_NEW[0]!.items.join(' ')
    for (const said of ['scTerra AI can now use tools', 'desktop apps', 'Terra Code', 'cloud runs', 'photos', 'once an hour', 'no tools, as before']) expect(all).toContain(said)
    expect(WHATS_NEW[1]!.version).toBe('1.1.5')
  })
})
