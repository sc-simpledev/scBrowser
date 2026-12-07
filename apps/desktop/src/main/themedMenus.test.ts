import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BaseWindow: class {}, Menu: class {}, WebContentsView: class {}, screen: {}, webContents: {} }))

const { acceleratorLabel, menuLabel, menuRows } = await import('./themedMenus')

type Fake = Record<string, unknown>
const item = (fields: Fake): Fake => ({ type: 'normal', label: '', enabled: true, visible: true, checked: false, sublabel: '', ...fields })

describe('menus drawn by scTerra', () => {
  it('writes keys as the rest of scTerra shows them', () => {
    expect(acceleratorLabel('CmdOrCtrl+Shift+T')).toBe('Ctrl+Shift+T')
    expect(acceleratorLabel('CommandOrControl+Plus')).toBe('Ctrl++')
    expect(acceleratorLabel('Alt+Left')).toBe('Alt+Left')
    expect(acceleratorLabel('F11')).toBe('F11')
    expect(acceleratorLabel('CmdOrCtrl+delete')).toBe('Ctrl+Delete')
  })

  it('reads ampersands as Windows and Linux menus do', () => {
    expect(menuLabel('&File')).toBe('File')
    expect(menuLabel('“Salt && pepper”')).toBe('“Salt & pepper”')
  })

  it('keeps what a menu shows, with each row known by an id, and no stray separators', () => {
    const run = vi.fn()
    const menu = {
      items: [
        item({ type: 'separator' }),
        item({ label: 'Copy', role: 'copy', getDefaultRoleAccelerator: () => 'CommandOrControl+C' }),
        item({ label: 'Hidden', visible: false }),
        item({ type: 'separator' }),
        item({ type: 'separator' }),
        item({ label: 'Spelling', type: 'checkbox', checked: true }),
        item({ label: 'Off', enabled: false }),
        item({ label: 'More', type: 'submenu', submenu: { items: [item({ label: 'Inner', click: run })] } }),
        item({ type: 'separator' })
      ]
    }
    const { rows, items } = menuRows(menu as never)
    expect(rows.map((row) => `${row.kind}:${row.label}`)).toEqual(['item:Copy', 'separator:', 'checkbox:Spelling', 'item:Off', 'submenu:More'])
    expect(rows[0]!.accelerator).toBe('Ctrl+C')
    expect(rows[2]!.checked).toBe(true)
    expect(rows[3]!.enabled).toBe(false)
    const inner = rows[4]!.rows![0]!
    expect(inner.label).toBe('Inner')
    expect((items.get(inner.id) as unknown as Fake).click).toBe(run)
  })
})
