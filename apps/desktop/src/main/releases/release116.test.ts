import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '@scbrowser/shared'
import { HOSTED_APPS_NOTE } from '../ai/chatTools'
import { readCapabilities } from '../ai/hostedFeatures'

describe('1.1.6', () => {
  it('lets scTerra AI’s server say it takes tools and pictures, and gives an older one neither', () => {
    expect(readCapabilities({ data: [{ id: 'scterra-chat', capabilities: { tools: true, vision: true } }] })).toEqual({ tools: true, vision: true })
    expect(readCapabilities({ data: [{ id: 'scterra-chat' }] })).toEqual({ tools: false, vision: false })
    // No longer "yet": whether it can depends on the server, not the app.
    expect(HOSTED_APPS_NOTE).toContain('right now')
  })

  const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.6')

  it('has What’s New after 1.1.7, with tools, pictures and the hourly check', () => {
    expect(WHATS_NEW[at - 1]!.version).toBe('1.1.7')
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['scTerra AI can now use tools', 'desktop apps', 'Terra Code', 'cloud runs', 'photos', 'once an hour', 'no tools, as before']) expect(all).toContain(said)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.5')
  })

  it('lists the assistant’s new modes, panel and fixes', () => {
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['Plan only', 'put back one of them', 'Ask about this', 'read aloud', 'as a document', 'tokens', '↑ in the empty box', 'until scTerra restarted', 'its own reason']) expect(all).toContain(said)
  })

  it('lists the limits, the bonus, VPN failover, Windows admin rights, apps with nothing to install and the screen fix', () => {
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['three times', 'default browser', 'scSpace Discord', '1 January 2027', 'within about 5 seconds', 'Remember admin rights now works on Windows', 'no longer needs xdotool', 'bigger than the screen']) expect(all).toContain(said)
  })
})
