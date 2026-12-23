import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ Menu: {}, MenuItem: class {}, clipboard: {}, nativeImage: {}, shell: {}, app: { getPath: () => '' } }))

describe('menus without greyed rows', async () => {
  const { together, withoutGreyed } = await import('./menus')
  it('leaves out rows that are off, and the separators that would be left stranded', () => {
    const rows = withoutGreyed([
      { label: 'Sleep tab', enabled: false },
      { type: 'separator' },
      { label: 'New tab' },
      { type: 'separator' },
      { label: 'Close other tabs', enabled: false },
      { type: 'separator' },
      { label: 'Close' },
      { type: 'separator' },
      { label: 'Snooze tab', enabled: false, submenu: [] }
    ])
    expect(rows.map((row) => row.label ?? '—')).toEqual(['New tab', '—', 'Close'])
  })

  it('keeps a submenu’s greyed rows', () => {
    const rows = withoutGreyed([{ label: 'Notifications', submenu: [{ label: 'None yet', enabled: false }] }])
    expect((rows[0]!.submenu as { enabled?: boolean }[])[0]!.enabled).toBe(false)
  })

  it('puts related rows under one, shows a single row by itself, and leaves an empty group out', () => {
    const off = { label: 'Archive tab', enabled: false }
    const [group] = together('Put away', [{ label: 'Sleep tab' }, off, { type: 'separator' }, { label: 'Snooze tab' }])
    expect(group!.label).toBe('Put away')
    expect((group!.submenu as { label?: string }[]).map((row) => row.label ?? '—')).toEqual(['Sleep tab', '—', 'Snooze tab'])
    expect(together('Put away', [{ label: 'Sleep tab' }, { type: 'separator' }, off]).map((row) => row.label)).toEqual(['Sleep tab'])
    expect(together('Put away', [off])).toEqual([])
  })
})
