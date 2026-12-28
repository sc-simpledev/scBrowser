import { describe, expect, it, vi } from 'vitest'
import type { Input } from 'electron'
import type { BrowserActions } from './actions'
import { handleShortcut } from './shortcuts'

const ctrlSlash = { type: 'keyDown', key: '/', code: 'Slash', control: true, alt: false, shift: false, meta: process.platform === 'darwin' } as Input

function actions() {
  const openPage = vi.fn()
  const tabs = { endRecentCycle: vi.fn() }
  return { openPage, value: { tabs, openPage } as unknown as BrowserActions }
}

describe('Ctrl+/ (1.1.7)', () => {
  it('opens the shortcut list from the toolbar and scTerra pages', () => {
    const toolbar = actions()
    expect(handleShortcut(ctrlSlash, toolbar.value, 'file:///app/index.html', true)).toBe(true)
    expect(toolbar.openPage).toHaveBeenCalledWith('settings', 'keyboard')
    const page = actions()
    expect(handleShortcut(ctrlSlash, page.value, 'sc://assistant/')).toBe(true)
    expect(page.openPage).toHaveBeenCalledTimes(1)
  })

  it('is left to a web page, which uses it to comment out code or list its own keys', () => {
    const web = actions()
    expect(handleShortcut(ctrlSlash, web.value, 'https://github.com/org/repo/edit/main/a.ts')).toBe(false)
    expect(web.openPage).not.toHaveBeenCalled()
  })
})

describe('F6 (1.3.0)', () => {
  const f6 = { type: 'keyDown', key: 'F6', code: 'F6', control: false, alt: false, shift: false, meta: false } as Input
  it('goes to a question over the page first, and to the address bar when there’s none', () => {
    const focusOmnibox = vi.fn()
    const press = (asked: boolean) => handleShortcut(f6, { tabs: { endRecentCycle: vi.fn() }, focusOmnibox, focusQuestion: () => asked } as unknown as BrowserActions, 'https://a.example/')
    expect(press(true)).toBe(true)
    expect(focusOmnibox).not.toHaveBeenCalled()
    expect(press(false)).toBe(true)
    expect(focusOmnibox).toHaveBeenCalledTimes(1)
  })
})
