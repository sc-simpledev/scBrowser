import { BaseWindow, Menu, screen, WebContentsView, webContents as allContents, type MenuItem, type PopupOptions, type View, type WebContents } from 'electron'
import type { MenuRow, PageRect } from '@scbrowser/shared'

/** What draws a window's menus: its overlay. */
export interface MenuHost {
  openMenu(menu: { x: number; y: number; rows: MenuRow[]; name?: string }, onPick: (id: number | null) => void): void
  /** Closes the menu showing, if any, as if nothing were picked. */
  closeMenu(): void
  /** One of its menus is showing, and has the keys. */
  readonly menuOpen: boolean
}

const hosts = new WeakMap<BaseWindow, MenuHost>()

export function setMenuHost(window: BaseWindow, host: MenuHost | null): void {
  if (host) hosts.set(window, host)
  else hosts.delete(window)
}

/**
 * Whether one of scTerra's own menus is open in `window`. It takes focus from the page it was
 * opened on (the system's menus don't), so a view that closes when it loses focus, such as an
 * extension's popup, should stay while it's up.
 */
export function menuOpenIn(window: BaseWindow): boolean {
  return hosts.get(window)?.menuOpen ?? false
}

/** A menu's name, for a screen reader, to go among what `popup` is given: Electron's own menus have none, and pass it by. */
export const named = (name: string): PopupOptions => ({ scbName: name }) as PopupOptions
const nameOf = (options: PopupOptions) => (options as { scbName?: string }).scbName

/** The order keys are written in, whichever way round Electron gives them: "Shift+Ctrl+Z" reads as another key than "Ctrl+Shift+Z". */
const HELD = ['Ctrl', 'Alt', 'Shift', 'Super']

/** Writes a key the way the rest of scTerra shows them: "CmdOrCtrl+Shift+T" becomes "Ctrl+Shift+T". */
export function acceleratorLabel(accelerator: string): string {
  return accelerator
    .split('+')
    .filter(Boolean)
    .map((part) => {
      if (/^(CommandOrControl|CmdOrCtrl|Control|Ctrl|Command|Cmd)$/i.test(part)) return 'Ctrl'
      if (/^(Alt|Option|AltGr)$/i.test(part)) return 'Alt'
      if (/^(Super|Meta)$/i.test(part)) return 'Super'
      if (/^Plus$/i.test(part)) return '+'
      if (/^(Delete|Backspace|Escape|Enter|Return|Tab|Space|Home|End|PageUp|PageDown|Insert)$/i.test(part)) return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
      return part.length === 1 ? part.toUpperCase() : part
    })
    // What isn't held (the key itself) keeps its place at the end.
    .toSorted((a, b) => (HELD.indexOf(a) + 1 || HELD.length + 1) - (HELD.indexOf(b) + 1 || HELD.length + 1))
    .join('+')
}

/** A name of the person's or a site's (a tab, group, bookmark, VPN server…) as a menu row shows it: on Windows and Linux a lone ampersand would mark a shortcut key and vanish, so "Q&A" read "QA". */
export const literal = (text: string) => (process.platform === 'darwin' ? text : text.replaceAll('&', '&&'))

/** On Windows and Linux "&" marks the key that picks a row and "&&" is an ampersand. */
export const menuLabel = (label: string) => label.replace(/&&|&/g, (match) => (match === '&&' ? '&' : ''))

/** A system menu written out as rows for the overlay, with what each row's id stands for. */
export function menuRows(menu: Menu): { rows: MenuRow[]; items: Map<number, MenuItem> } {
  const items = new Map<number, MenuItem>()
  const write = (list: MenuItem[]): MenuRow[] => {
    const rows: MenuRow[] = []
    for (const item of list) {
      if (!item.visible) continue
      const id = items.size
      items.set(id, item)
      if (item.type === 'separator') {
        // Never two together, nor one at either end.
        if (rows.length > 0 && rows.at(-1)!.kind !== 'separator') rows.push({ id, kind: 'separator', label: '', enabled: false })
        continue
      }
      const submenu = item.type === 'submenu' || item.submenu ? item.submenu : undefined
      const accelerator = item.accelerator ?? (item as MenuItem & { getDefaultRoleAccelerator?: () => string | undefined }).getDefaultRoleAccelerator?.()
      const icon = item.icon && typeof item.icon !== 'string' && !item.icon.isEmpty() ? item.icon.resize({ width: 16, height: 16 }).toDataURL() : undefined
      rows.push({
        id,
        kind: submenu ? 'submenu' : item.type === 'checkbox' ? 'checkbox' : item.type === 'radio' ? 'radio' : 'item',
        label: menuLabel(item.label),
        enabled: item.enabled,
        ...(item.type === 'checkbox' || item.type === 'radio' ? { checked: item.checked } : {}),
        ...(accelerator && !submenu ? { accelerator: acceleratorLabel(String(accelerator)) } : {}),
        ...(icon ? { icon } : {}),
        // Not one of Electron's: it keeps what it doesn't know of a row as it was given.
        ...((item as MenuItem & Pick<MenuRow, 'place'>).place ? { place: (item as MenuItem & Pick<MenuRow, 'place'>).place } : {}),
        ...(item.sublabel ? { hint: item.sublabel } : {}),
        ...(submenu ? { rows: write(submenu.items) } : {})
      })
    }
    if (rows.at(-1)?.kind === 'separator') rows.pop()
    return rows
  }
  return { rows: write(menu.items), items }
}

/** Where a web page's view sits in its window, found by walking the window's views. */
export function viewOrigin(window: BaseWindow, contents: WebContents): { x: number; y: number } | null {
  const walk = (view: View, x: number, y: number): { x: number; y: number } | null => {
    for (const child of view.children) {
      const bounds = child.getBounds()
      if (child instanceof WebContentsView && child.webContents === contents) return { x: x + bounds.x, y: y + bounds.y }
      const inner = walk(child, x + bounds.x, y + bounds.y)
      if (inner) return inner
    }
    return null
  }
  return walk(window.contentView, 0, 0)
}

interface Spot {
  x: number
  y: number
  at: number
}

const presses = new WeakMap<BaseWindow, Spot>()
/** Apart from the presses, as `justPressed` tells the mouse from the keyboard. */
const fromKeys = new WeakMap<BaseWindow, Spot>()

/**
 * Notes where each mouse press lands in `contents`, which sits at `origin` in the window, so a menu
 * opened by that press goes there. The system's pointer can't say: on Wayland a window doesn't know
 * where it is on screen.
 */
export function trackPresses(window: BaseWindow, contents: WebContents, origin: () => { x: number; y: number }): void {
  contents.on('input-event', (_event, input) => {
    if (input.type !== 'mouseDown') return
    const { x, y } = input as Electron.MouseInputEvent
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    const at = origin()
    presses.set(window, { x: at.x + x, y: at.y + y, at: Date.now() })
  })
}

/** Whether something in the window has only just been opened with the mouse, rather than from the keyboard. */
export function justPressed(window: BaseWindow): boolean {
  const press = presses.get(window)
  return !!press && Date.now() - press.at < 1000
}

/** The next menu is asked for from the keyboard, by what has the focus there. */
export function menuFromKeys(window: BaseWindow, { x, y }: { x: number; y: number }): void {
  fromKeys.set(window, { x, y, at: Date.now() })
}

/** Where a menu goes that wasn't given a place: where it was asked for. Failing that, the pointer, kept inside the window as it can be anywhere. */
function pointer(window: BaseWindow): { x: number; y: number } {
  const [press, keys] = [presses.get(window), fromKeys.get(window)]
  const asked = keys && (!press || keys.at >= press.at) ? keys : press
  if (asked && Date.now() - asked.at < 2000) return { x: asked.x, y: asked.y }
  const cursor = screen.getCursorScreenPoint()
  const area: PageRect = window.getContentBounds()
  return { x: Math.min(Math.max(0, cursor.x - area.x), area.width), y: Math.min(Math.max(0, cursor.y - area.y), area.height) }
}

const NO_KEYS = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, triggeredByAccelerator: false } as unknown as Electron.KeyboardEvent

/**
 * Draws every menu scTerra opens with `Menu.popup` (right-click menus, the tab and More menus) in
 * the window's overlay, in scTerra's own look, rather than the system's. A row runs as the system
 * would run it: its role (Copy, Paste) on what had focus before the menu opened, otherwise its click.
 * The system's menu is still used on a Mac, where scTerra keeps to the system's look; in a window with
 * no overlay; and when `themed` says no (the "Use system menus" flag).
 */
export function useThemedMenus(themed: () => boolean): void {
  if (process.platform === 'darwin') return
  const prototype = Menu.prototype as Menu & { scbNativePopup?: Menu['popup'] }
  if (prototype.scbNativePopup) return
  const native = prototype.popup
  prototype.scbNativePopup = native
  prototype.popup = function (this: Menu, options: PopupOptions = {}) {
    const window = options.window ?? BaseWindow.getFocusedWindow()
    const host = window && !window.isDestroyed() ? hosts.get(window) : undefined
    if (!window || !host || !themed()) return native.call(this, options)
    const { rows, items } = menuRows(this)
    if (rows.length === 0) return options.callback?.()
    const at = options.x !== undefined && options.y !== undefined ? { x: options.x, y: options.y } : pointer(window)
    // One already up goes first, handing the keys back to what had them: with it still open, that
    // would be the overlay, and this menu's Paste would land there.
    if (host.menuOpen) host.closeMenu()
    // What a role such as Paste works on, before the overlay takes focus to read the keys: the page a
    // page's own menu is for, as its window can have lost the keys (to a new window, on a desktop
    // with no window manager), otherwise what has them.
    const frame = options.frame && !options.frame.isDestroyed() ? options.frame : null
    const focused = (frame ? allContents.fromFrame(frame) : undefined) ?? allContents.getFocusedWebContents()
    host.openMenu({ ...at, rows, name: nameOf(options) }, (id) => {
      const item = id === null ? undefined : items.get(id)
      if (focused && !focused.isDestroyed()) focused.focus()
      try {
        if (item && item.enabled && item.type !== 'separator' && item.type !== 'submenu') item.click(NO_KEYS, window as never, (focused && !focused.isDestroyed() ? focused : undefined) as never)
      } finally {
        options.callback?.()
      }
    })
  }
}
