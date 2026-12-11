import {
  changeKeyboardMapping,
  clientMessage,
  fakeInput,
  getGeometry,
  getInputFocus,
  getKeyboardMapping,
  getModifierMapping,
  getProperty,
  getWindowAttributes,
  internAtom,
  keyboardMap,
  keysDown,
  modifierKeycodes,
  openDisplay,
  parseAtom,
  parseChildren,
  parseExtension,
  parseFocus,
  parseGeometry,
  parseMapState,
  parsePointer,
  parseProperty,
  parseTranslate,
  propertyNumbers,
  queryExtension,
  queryKeymap,
  queryPointer,
  queryTree,
  raiseWindow,
  setInputFocus,
  translateCoordinates,
  type XConnection
} from './x11Client'

/**
 * What the X11 driver does on the display, through scTerra's own X client: nothing to install
 * (it once needed xdotool and xprop). Pointer and keyboard go through XTEST, as xdotool's did;
 * windows are brought forward through the window manager (EWMH), or with none, by raising them
 * and giving them the keyboard.
 */
export interface X11Desk {
  /** Every shown window that has a name, in the display's own order (bottom first), as xdotool's search gave them. */
  windowIds(signal?: AbortSignal): Promise<number[]>
  describe(id: number): Promise<DeskWindow | null>
  /** The window manager's active window (0 for none). Throws when there's no window manager that says. */
  activeWindow(): Promise<number>
  /** The window with X's keyboard focus, or 0. */
  inputFocus(): Promise<number>
  /** Through the window manager. Throws if it can't, or the window isn't active in time. */
  activate(id: number, timeout: number): Promise<void>
  /** Without one: raised, and given the keyboard. Throws if it doesn't take it in time. */
  raiseAndFocus(id: number, timeout: number): Promise<void>
  click(x: number, y: number, button: 1 | 3 | 4 | 5, times: number, delay: number, signal?: AbortSignal): Promise<void>
  type(text: string, delay: number, signal?: AbortSignal): Promise<void>
  key(keysyms: number[], signal?: AbortSignal): Promise<void>
  screenSize(): Promise<{ width: number; height: number } | null>
  /** Null when it can be used; otherwise why not. */
  ready(): Promise<string | null>
}

export interface DeskWindow {
  title: string
  /** From _NET_WM_PID, which the app itself sets: only for when the server can't say. 0 if not set. */
  claimedPid: number
  x: number
  y: number
  width: number
  height: number
  wmClass: string
}

/** Keysyms the drivers' key names stand for (X11's keysymdef.h). */
export const KEYSYMS: Record<string, number> = {
  enter: 0xff0d, tab: 0xff09, escape: 0xff1b, backspace: 0xff08, delete: 0xffff, space: 0x20, up: 0xff52, down: 0xff54, left: 0xff51, right: 0xff53,
  home: 0xff50, end: 0xff57, pageup: 0xff55, pagedown: 0xff56, plus: 0x2b, minus: 0x2d, ctrl: 0xffe3, shift: 0xffe1, alt: 0xffe9
}
const SHIFT_L = 0xffe1
const CAPS_LOCK = 0xffe5
const LOCK_MASK = 2
/** Bits 13 and 14 of the keyboard's state are the layout in use (XKB's group): 0 is the first. */
const groupOf = (mask: number) => (mask >> 13) & 3
/** Return, Tab, arrows, modifiers and the like are the same keys in every layout. */
const sameInEveryLayout = (keysym: number) => keysym >= 0xfe00 && keysym <= 0xffff
/** No keysym: a keycode with nothing on it is free to borrow. */
const NO_SYMBOL = 0
/** Time for apps to take in a borrowed key's new meaning before it's pressed. */
const REMAP_SETTLE_MS = 40
const POINTER_TRIES = 30

/** The keysym for a character: Latin-1 is its own number, anything else X's Unicode range. */
export function keysymFor(char: string): number {
  if (char === '\n' || char === '\r') return KEYSYMS.enter!
  if (char === '\t') return KEYSYMS.tab!
  const code = char.codePointAt(0) ?? 0
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) ? code : (0x01000000 | code) >>> 0
}

/** A combination such as ctrl+shift+z as keysyms, modifiers first; null if a part isn't a key. */
export function comboKeysyms(combo: string): number[] | null {
  const keysyms = combo.split('+').map((part) => KEYSYMS[part] ?? ([...part].length === 1 ? keysymFor(part.toLowerCase()) : undefined))
  return keysyms.every((keysym) => keysym !== undefined) ? (keysyms as number[]) : null
}

/** Where a keysym is on the keyboard: a keycode, and whether Shift gives it. Plain keys first. */
export function findKey(keys: Map<number, number[]>, keysym: number): { keycode: number; shift: boolean } | null {
  for (const level of [0, 1]) for (const [keycode, list] of keys) if (list[level] === keysym) return { keycode, shift: level === 1 }
  return null
}

/** A keycode with nothing on it, to lend a character that has no key of its own. The last, as xdotool takes. */
export function spareKeycode(keys: Map<number, number[]>): number | null {
  let spare: number | null = null
  for (const [keycode, list] of keys) if (list.every((keysym) => keysym === NO_SYMBOL)) spare = keycode
  return spare
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Stopped.'))
    const timer = setTimeout(() => (signal?.removeEventListener('abort', stop), resolve()), ms)
    const stop = () => (clearTimeout(timer), reject(new Error('Stopped.')))
    signal?.addEventListener('abort', stop, { once: true })
  })

const NO_DISPLAY = "scTerra couldn't connect to the X display to use apps."
const NO_XTEST = "This desktop's X server doesn't let programs send keys and clicks (it has no XTEST), so scTerra can't use apps here."

export class XlibDesk implements X11Desk {
  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  /** One connection for one step, closed once everything it sent has been taken in. */
  private async session<T>(work: (x: XConnection) => Promise<T>): Promise<T> {
    const x = await openDisplay(this.env)
    if (!x) throw new Error(NO_DISPLAY)
    try {
      const result = await work(x)
      await x.ask(getInputFocus())
      return result
    } finally {
      x.close()
    }
  }

  private async atom(x: XConnection, name: string): Promise<number> {
    return parseAtom(await x.ask(internAtom(name, true)))
  }

  /** A property's 32-bit numbers. _NET_SUPPORTED alone runs to a hundred or more. */
  private async numbers(x: XConnection, window: number, property: number): Promise<number[]> {
    if (!property) return []
    return propertyNumbers(parseProperty(await x.ask(getProperty(window, property, 1024))))
  }

  async windowIds(signal?: AbortSignal): Promise<number[]> {
    return this.session(async (x) => {
      const [netName, utf8] = await Promise.all([this.atom(x, '_NET_WM_NAME'), this.atom(x, 'UTF8_STRING')])
      const found: number[] = []
      // Only shown windows' children can be shown, so the walk goes down those alone.
      let level = [x.screen.root]
      for (let depth = 0; depth < 8 && level.length && found.length < 200; depth++) {
        if (signal?.aborted) throw new Error('Stopped.')
        const children = (await Promise.all(level.map((window) => x.ask(queryTree(window)).then(parseChildren, () => [])))).flat()
        const shown = await Promise.all(children.map((window) => x.ask(getWindowAttributes(window)).then((reply) => parseMapState(reply) === 2, () => false)))
        level = children.filter((_, index) => shown[index])
        const names = await Promise.all(level.map((window) => this.title(x, window, netName, utf8).catch(() => '')))
        found.push(...level.filter((_, index) => names[index]))
      }
      return found.slice(0, 200)
    })
  }

  /** _NET_WM_NAME in UTF-8, else WM_NAME as the app gave it. */
  private async title(x: XConnection, window: number, netName: number, utf8: number): Promise<string> {
    if (netName) {
      const named = parseProperty(await x.ask(getProperty(window, netName, 256)))
      if (named.type && named.value.length) return named.value.toString('utf8')
    }
    const plain = parseProperty(await x.ask(getProperty(window, 39, 256)))
    return plain.type ? plain.value.toString(plain.type === utf8 ? 'utf8' : 'latin1') : ''
  }

  async describe(id: number): Promise<DeskWindow | null> {
    return this.session(async (x) => {
      const [netName, utf8, netPid] = await Promise.all([this.atom(x, '_NET_WM_NAME'), this.atom(x, 'UTF8_STRING'), this.atom(x, '_NET_WM_PID')])
      const geometry = parseGeometry(await x.ask(getGeometry(id)))
      const [origin, title, pids, wmClass] = await Promise.all([
        x.ask(translateCoordinates(id, geometry.root)).then(parseTranslate),
        this.title(x, id, netName, utf8),
        this.numbers(x, id, netPid).catch(() => []),
        x.ask(getProperty(id, 67, 64)).then((reply) => parseProperty(reply).value.toString('latin1'), () => '')
      ])
      return { title: title.replace(/\0+$/, ''), claimedPid: pids[0] ?? 0, x: origin.x, y: origin.y, width: geometry.width, height: geometry.height, wmClass: wmClass.split('\0').filter(Boolean).join(' ') }
    }).catch(() => null)
  }

  async activeWindow(): Promise<number> {
    return this.session(async (x) => {
      const property = await this.atom(x, '_NET_ACTIVE_WINDOW')
      const reply = property ? parseProperty(await x.ask(getProperty(x.screen.root, property, 1))) : null
      if (!reply?.type) throw new Error('No window manager says which window is active.')
      return propertyNumbers(reply)[0] ?? 0
    })
  }

  async inputFocus(): Promise<number> {
    return this.session(async (x) => {
      const focus = parseFocus(await x.ask(getInputFocus()))
      return focus > 1 ? focus : 0
    })
  }

  async activate(id: number, timeout: number): Promise<void> {
    await this.session(async (x) => {
      const [active, supported, windowDesktop, currentDesktop] = await Promise.all(['_NET_ACTIVE_WINDOW', '_NET_SUPPORTED', '_NET_WM_DESKTOP', '_NET_CURRENT_DESKTOP'].map((name) => this.atom(x, name)))
      if (!active || !(await this.numbers(x, x.screen.root, supported!)).includes(active)) throw new Error('The window manager can’t bring windows forward.')
      // A window on another workspace: that workspace first, as xdotool did.
      const [desktop] = await this.numbers(x, id, windowDesktop!).catch(() => [])
      const [current] = await this.numbers(x, x.screen.root, currentDesktop!).catch(() => [])
      if (desktop !== undefined && current !== undefined && desktop !== current && desktop !== 0xffffffff) x.send(clientMessage(x.screen.root, x.screen.root, currentDesktop!, [desktop, 0]))
      // Source 2: a pager, which window managers do as asked, as for a person's own click on a task bar.
      x.send(clientMessage(x.screen.root, id, active, [2, 0, 0, 0, 0]))
      const until = Date.now() + timeout
      while ((propertyNumbers(parseProperty(await x.ask(getProperty(x.screen.root, active, 1))))[0] ?? 0) !== id) {
        if (Date.now() > until) throw new Error('The window didn’t come forward.')
        await sleep(30)
      }
    })
  }

  async raiseAndFocus(id: number, timeout: number): Promise<void> {
    await this.session(async (x) => {
      x.send(raiseWindow(id))
      x.send(setInputFocus(id))
      const until = Date.now() + timeout
      while (parseFocus(await x.ask(getInputFocus())) !== id) {
        if (Date.now() > until) throw new Error('The window didn’t take the keyboard.')
        await sleep(30)
        x.send(setInputFocus(id))
      }
    })
  }

  private async xtest(x: XConnection): Promise<number> {
    const opcode = parseExtension(await x.ask(queryExtension('XTEST')))
    if (opcode === null) throw new Error(NO_XTEST)
    return opcode
  }

  /** Moves the pointer and waits until the server has it there. */
  private async moveTo(x: XConnection, opcode: number, left: number, top: number): Promise<void> {
    x.send(fakeInput(opcode, 6, 0, x.screen.root, left, top))
    for (let attempt = 0; attempt < POINTER_TRIES; attempt++) {
      const at = parsePointer(await x.ask(queryPointer(x.screen.root)))
      if (at.x === left && at.y === top) return
      await sleep(10)
    }
  }

  async click(left: number, top: number, button: 1 | 3 | 4 | 5, times: number, delay: number, signal?: AbortSignal): Promise<void> {
    await this.session(async (x) => {
      const opcode = await this.xtest(x)
      await this.moveTo(x, opcode, Math.round(left), Math.round(top))
      for (let time = 0; time < times; time++) {
        if (time > 0) await sleep(delay, signal)
        x.send(fakeInput(opcode, 4, button))
        x.send(fakeInput(opcode, 5, button))
        await x.ask(getInputFocus())
      }
    })
  }

  /**
   * Keys with nothing held down: modifier keys someone holds are let go first and pressed again
   * after, and Caps Lock is turned off and back on, so text comes out as written (xdotool's
   * --clearmodifiers). A character with no key of its own borrows a spare keycode for a moment.
   */
  private async keyboard<T>(x: XConnection, work: (press: (keysym: number, extra?: number[]) => Promise<void>) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const opcode = await this.xtest(x)
    const { minKeycode, maxKeycode } = x.setup
    const { perKey, keys } = keyboardMap(await x.ask(getKeyboardMapping(minKeycode, maxKeycode - minKeycode + 1)), minKeycode)
    const modifiers = modifierKeycodes(await x.ask(getModifierMapping())).flat()
    const held = keysDown(await x.ask(queryKeymap())).filter((keycode) => modifiers.includes(keycode))
    const { mask } = parsePointer(await x.ask(queryPointer(x.screen.root)))
    const capsOn = (mask & LOCK_MASK) !== 0
    // In a second layout (Russian beside English, say), the first layout's keys type that layout's
    // letters, so every character borrows a key that means only itself, as one no key has does.
    const otherLayout = groupOf(mask) !== 0
    const caps = findKey(keys, CAPS_LOCK)?.keycode
    const shift = findKey(keys, SHIFT_L)?.keycode
    const spare = spareKeycode(keys)
    let lent = false
    const tap = (keycode: number) => {
      x.send(fakeInput(opcode, 2, keycode))
      x.send(fakeInput(opcode, 3, keycode))
    }
    for (const keycode of held) x.send(fakeInput(opcode, 3, keycode))
    if (capsOn && caps) tap(caps)
    try {
      return await work(async (keysym, extra = []) => {
        if (signal?.aborted) throw new Error('Stopped.')
        let place = otherLayout && !sameInEveryLayout(keysym) ? null : findKey(keys, keysym)
        if (!place) {
          if (!spare) throw new Error('A character in the text has no key on this keyboard.')
          x.send(changeKeyboardMapping(spare, Array.from({ length: perKey }, () => keysym)))
          await x.ask(getInputFocus())
          lent = true
          await sleep(REMAP_SETTLE_MS)
          place = { keycode: spare, shift: false }
        }
        const down = [...extra, ...(place.shift && shift && !extra.includes(shift) ? [shift] : [])]
        for (const keycode of down) x.send(fakeInput(opcode, 2, keycode))
        tap(place.keycode)
        for (const keycode of down.toReversed()) x.send(fakeInput(opcode, 3, keycode))
        await x.ask(getInputFocus())
      })
    } finally {
      if (lent && spare) x.send(changeKeyboardMapping(spare, Array.from({ length: perKey }, () => NO_SYMBOL)))
      if (capsOn && caps) tap(caps)
      for (const keycode of held) x.send(fakeInput(opcode, 2, keycode))
    }
  }

  async type(text: string, delay: number, signal?: AbortSignal): Promise<void> {
    await this.session((x) =>
      this.keyboard(
        x,
        async (press) => {
          // Windows' line ends are one Enter, not two.
          for (const char of text.replace(/\r\n?/g, '\n')) {
            await press(keysymFor(char))
            await sleep(delay, signal)
          }
        },
        signal
      )
    )
  }

  async key(keysyms: number[], signal?: AbortSignal): Promise<void> {
    await this.session(async (x) => {
      const { minKeycode, maxKeycode } = x.setup
      const { keys } = keyboardMap(await x.ask(getKeyboardMapping(minKeycode, maxKeycode - minKeycode + 1)), minKeycode)
      const modifiers = keysyms.slice(0, -1).map((keysym) => findKey(keys, keysym)?.keycode)
      if (modifiers.some((keycode) => keycode === undefined)) throw new Error('This keyboard has no such key.')
      await this.keyboard(x, (press) => press(keysyms.at(-1)!, modifiers as number[]), signal)
    })
  }

  async screenSize(): Promise<{ width: number; height: number } | null> {
    return this.session(async (x) => ({ width: x.screen.width, height: x.screen.height })).catch(() => null)
  }

  async ready(): Promise<string | null> {
    return this.session(async (x) => {
      await this.xtest(x)
      return null
    }).catch((error: unknown) => (error instanceof Error ? error.message : NO_DISPLAY))
  }
}
