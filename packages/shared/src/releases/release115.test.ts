import { describe, expect, it } from 'vitest'
import { APPS_CONTROLS, MAX_APP_ACTIONS, MAX_APPS_PER_REPLY } from '../apps'
import { INTERNAL_PAGES } from '../library'
import { SHORTCUTS } from '../shortcuts'
import { DEFAULT_SETTINGS } from '../settings'
import { TERMINAL_SUDO_LEVELS, terminalUrl } from '../terminal'
import { WHATS_NEW } from '../updates'

describe('1.1.5', () => {
  it('serves scTerminal at sc://terminal, with its own shortcut, and leaves sudo as the computer’s own until asked', () => {
    expect(INTERNAL_PAGES).toContain('terminal')
    expect(terminalUrl()).toBe('sc://terminal/')
    expect(SHORTCUTS.find((shortcut) => shortcut.id === 'terminal')?.keys).toEqual(['Ctrl+Shift+`'])
    expect(DEFAULT_SETTINGS.terminalSudo).toBe('system')
    expect(TERMINAL_SUDO_LEVELS).toEqual(['system', 'ask', 'password', 'allow', 'off'])
  })

  it('lets one reply use several apps for a long task, and says risky apps ask first', () => {
    expect(MAX_APPS_PER_REPLY).toBeGreaterThan(1)
    expect(MAX_APP_ACTIONS).toBeGreaterThanOrEqual(500)
    expect(APPS_CONTROLS).toContain('ask with a warning first')
    expect(APPS_CONTROLS).toContain('Esc')
  })

  it('has What’s New after 1.1.6, with scTerminal, its sudo, risky apps, Esc and the fixes', () => {
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.5')
    expect(WHATS_NEW[at - 1]!.version).toBe('1.1.6')
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['scTerminal', 'sc:terminal', 'Ctrl+Shift+`', 'terra', 'Nothing is sent', 'Remember admin rights', 'turn sudo off', 'risky apps', 'password managers', 'several apps', 'Esc stops', 'trackers', 'Retry', 'master password', 'same name', 'Terra Code chat', 'VPN', 'Search suggestions', '64 MB']) expect(all).toContain(said)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.4')
  })
})
