import { describe, expect, it, vi } from 'vitest'

/** The page with the keys, as Electron would report it, and the system's own popup. */
const system = vi.hoisted(() => ({ focused: null as unknown, focusedWindow: null as unknown, nativePopup: (() => undefined) as (...args: unknown[]) => unknown }))

vi.mock('electron', () => {
  class Menu {
    popup(...args: unknown[]) {
      return system.nativePopup(...args)
    }
  }
  return {
    BaseWindow: { getFocusedWindow: () => system.focusedWindow },
    Menu,
    WebContentsView: class {},
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    webContents: { getFocusedWebContents: () => system.focused, fromFrame: (frame: { contents?: unknown }) => frame.contents }
  }
})

const { acceleratorLabel, menuFromKeys, menuLabel, menuRows, named, setMenuHost, useThemedMenus } = await import('./themedMenus')
const { Menu } = await import('electron')

type Fake = Record<string, unknown>
const item = (fields: Fake): Fake => ({ type: 'normal', label: '', enabled: true, visible: true, checked: false, sublabel: '', ...fields })

describe('menus drawn by scTerra', () => {
  it('writes keys as the rest of scTerra shows them', () => {
    expect(acceleratorLabel('CmdOrCtrl+Shift+T')).toBe('Ctrl+Shift+T')
    expect(acceleratorLabel('CommandOrControl+Plus')).toBe('Ctrl++')
    expect(acceleratorLabel('Alt+Left')).toBe('Alt+Left')
    expect(acceleratorLabel('F11')).toBe('F11')
    expect(acceleratorLabel('CmdOrCtrl+delete')).toBe('Ctrl+Delete')
    // Electron's own for Redo has them the other way round from every other key in the menus.
    expect(acceleratorLabel('Shift+CommandOrControl+Z')).toBe('Ctrl+Shift+Z')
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

describe('Menu.popup, drawn by scTerra', () => {
  /** A page that can take the keys, noting when it does. */
  const page = (name: string) => {
    const contents = { name, isDestroyed: () => false, focus: vi.fn(() => (system.focused = contents)) }
    return contents
  }
  /** The window's overlay as the patched popup sees it: it takes the keys while a menu is open. */
  function makeHost() {
    const overlay = page('overlay')
    let pick: ((id: number | null) => void) | null = null
    const host = {
      opened: [] as { x: number; y: number; rows: unknown[] }[],
      get menuOpen() {
        return pick !== null
      },
      openMenu(menu: { x: number; y: number; rows: unknown[] }, onPick: (id: number | null) => void) {
        host.closeMenu()
        host.opened.push(menu)
        pick = onPick
        overlay.focus()
      },
      closeMenu(id: number | null = null) {
        const done = pick
        pick = null
        done?.(id)
      },
      pick: (id: number | null) => host.closeMenu(id)
    }
    return host
  }
  const window = { isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) }
  const platform = process.platform
  Object.defineProperty(process, 'platform', { value: 'linux' })
  let themed = true
  system.nativePopup = vi.fn()
  useThemedMenus(() => themed)
  Object.defineProperty(process, 'platform', { value: platform })

  const build = (items: Fake[]) => Object.assign(Object.create(Menu.prototype), { items }) as Electron.Menu

  it('runs the row picked on the page that had the keys, then says the menu has closed', () => {
    const host = makeHost()
    setMenuHost(window as never, host)
    const tab = page('tab')
    system.focused = tab
    const click = vi.fn()
    const callback = vi.fn()
    build([item({ label: 'Copy', click })]).popup({ ...named('This page'), window: window as never, x: 5, y: 6, callback })
    expect(host.opened[0]).toMatchObject({ x: 5, y: 6, name: 'This page', rows: [{ id: 0, label: 'Copy' }] })
    expect(system.focused).not.toBe(tab)
    host.pick(0)
    expect(tab.focus).toHaveBeenCalled()
    expect(click).toHaveBeenCalledWith(expect.anything(), window, tab)
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('a page’s own menu works on that page, even when its window has lost the keys', () => {
    const host = makeHost()
    setMenuHost(window as never, host)
    const tab = page('tab')
    system.focused = null
    const click = vi.fn()
    const frame = { contents: tab, isDestroyed: () => false }
    build([item({ label: 'Copy', click })]).popup({ window: window as never, frame: frame as never, x: 5, y: 6 })
    host.pick(0)
    expect(tab.focus).toHaveBeenCalled()
    expect(click).toHaveBeenCalledWith(expect.anything(), window, tab)
    // A frame that has gone falls back to what has the keys.
    const other = page('other')
    system.focused = other
    build([item({ label: 'Paste', click })]).popup({ window: window as never, frame: { contents: tab, isDestroyed: () => true } as never })
    host.pick(0)
    expect(click).toHaveBeenLastCalledWith(expect.anything(), window, other)
  })

  it('closed with nothing picked, or on a row that’s off, runs nothing but still says it has closed', () => {
    const host = makeHost()
    setMenuHost(window as never, host)
    system.focused = page('tab')
    const click = vi.fn()
    const callback = vi.fn()
    build([item({ label: 'Paste', enabled: false, click })]).popup({ window: window as never, callback })
    host.pick(0)
    build([item({ label: 'Paste', click })]).popup({ window: window as never, callback })
    host.pick(null)
    expect(click).not.toHaveBeenCalled()
    expect(callback).toHaveBeenCalledTimes(2)
  })

  it('opened while another is up, acts on the page that had the keys before either, not on the overlay', () => {
    const host = makeHost()
    setMenuHost(window as never, host)
    const tab = page('tab')
    system.focused = tab
    const first = vi.fn()
    const second = vi.fn()
    build([item({ label: 'Copy', click: first })]).popup({ window: window as never, x: 1, y: 1 })
    build([item({ label: 'Paste', click: second })]).popup({ window: window as never, x: 2, y: 2 })
    host.pick(0)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith(expect.anything(), window, tab)
    expect(system.focused).toBe(tab)
  })

  it('asked for from the keyboard, opens by what had the focus, wherever the pointer is (1.3.0)', () => {
    const host = makeHost()
    const other = { ...window }
    setMenuHost(other as never, host)
    menuFromKeys(other as never, { x: 40, y: 90 })
    build([item({ label: 'Close' })]).popup({ window: other as never })
    expect(host.opened[0]).toMatchObject({ x: 40, y: 90 })
    host.pick(null)
  })

  it('leaves it to the system with the flag on, or in a window with no overlay', () => {
    const host = makeHost()
    setMenuHost(window as never, host)
    themed = false
    build([item({ label: 'Copy' })]).popup({ window: window as never })
    themed = true
    build([item({ label: 'Copy' })]).popup({ window: { isDestroyed: () => false } as never })
    expect(system.nativePopup).toHaveBeenCalledTimes(2)
    expect(host.opened).toHaveLength(0)
  })
})
