import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('1.2.3', () => {
  const { items } = WHATS_NEW.find((notes) => notes.version === '1.2.3')!

  it('leads with what was asked for, which is all Settings shows until the rest is opened', () => {
    const [chatSites, blocking, topbar, typing, privateVpn] = items
    expect(chatSites).toContain('Claude or ChatGPT in the side panel')
    expect(chatSites).toContain('sends it nothing')
    expect(blocking).toContain('hidden as they’re drawn')
    expect(topbar).toContain('New topbar at sc://flags')
    expect(typing).toContain('Start typing on a new tab')
    expect(privateVpn).toContain('Private windows go through the VPN')
  })

  it('says the rest', () => {
    const all = items.join(' ')
    for (const said of ['QR code', 'Always for this app', 'own model and reply style', 'middle of the screen']) expect(all).toContain(said)
  })
})
