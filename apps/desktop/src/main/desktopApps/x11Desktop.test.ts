import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getKeyboardMapping, keyboardMap, openDisplay, parsePointer, queryPointer, type XConnection } from './x11Client'
import { comboKeysyms, findKey, keysymFor, spareKeycode, XlibDesk } from './x11Desktop'

describe('keys and characters as X names them', () => {
  it('gives Latin-1 its own keysyms and everything else X’s Unicode ones', () => {
    expect(keysymFor('a')).toBe(0x61)
    expect(keysymFor('é')).toBe(0xe9)
    expect(keysymFor('€')).toBe(0x010020ac)
    expect(keysymFor('漢')).toBe(0x01006f22)
    expect(keysymFor('\n')).toBe(0xff0d)
    expect(keysymFor('\t')).toBe(0xff09)
  })

  it('finds plain keys before shifted ones, and a spare keycode to lend', () => {
    const keys = new Map([
      [10, [0x31, 0x21]],
      [38, [0x61, 0x41]],
      [50, [0xffe1, 0]],
      [200, [0, 0]],
      [201, [0, 0]]
    ])
    expect(findKey(keys, 0x61)).toEqual({ keycode: 38, shift: false })
    expect(findKey(keys, 0x41)).toEqual({ keycode: 38, shift: true })
    expect(findKey(keys, 0x21)).toEqual({ keycode: 10, shift: true })
    expect(findKey(keys, 0xe9)).toBeNull()
    expect(spareKeycode(keys)).toBe(201)
    expect(comboKeysyms('ctrl+a')).toEqual([0xffe3, 0x61])
  })
})

// A real X server, where one can be started (GitHub's Linux runners and this project's container have Xvfb).
const hasXvfb = process.platform === 'linux' && spawnSync('which', ['Xvfb']).status === 0

describe.skipIf(!hasXvfb)('scTerra’s own X client on a real X server, with no xdotool', () => {
  const number = 90 + Math.floor(Math.random() * 400)
  const env = { DISPLAY: `:${number}` }
  let server: ChildProcess
  let x: XConnection
  let window = 0
  const events: Buffer[] = []

  const request = (opcode: number, data: number, words: number[], extra = Buffer.alloc(0)) => {
    const out = Buffer.alloc(4 + words.length * 4 + extra.length)
    out[0] = opcode
    out[1] = data
    out.writeUInt16LE(out.length / 4, 2)
    words.forEach((word, index) => out.writeUInt32LE(word >>> 0, 4 + index * 4))
    extra.copy(out, 4 + words.length * 4)
    return out
  }

  beforeAll(async () => {
    server = spawn('Xvfb', [`:${number}`, '-screen', '0', '800x600x24', '-nolisten', 'tcp'], { stdio: 'ignore' })
    for (let tries = 0; tries < 100 && !existsSync(`/tmp/.X11-unix/X${number}`); tries++) await new Promise((resolve) => setTimeout(resolve, 50))
    x = (await openDisplay(env))!
    window = x.setup.idBase | 1
    // A window of our own, 400 by 300 at 50,60, that hears keys and buttons (event mask 1|2|4|8).
    x.send(request(1, 0, [window, x.screen.root, (60 << 16) | 50, (300 << 16) | 400, (1 << 16) | 0, 0, 0x800, 0xf]))
    const title = Buffer.from('Notes - Test', 'latin1')
    const padded = Buffer.concat([title, Buffer.alloc((4 - (title.length % 4)) % 4)])
    // ChangeProperty WM_NAME (39), STRING (31), 8-bit.
    x.send(request(18, 0, [window, 39, 31, 8, title.length], padded))
    x.send(request(8, 0, [window]))
    x.onEvent((event) => events.push(Buffer.from(event)))
    await new Promise((resolve) => setTimeout(resolve, 100))
  })

  afterAll(() => {
    x?.close()
    server?.kill()
  })

  const desk = new XlibDesk(env)

  /** What arrived as KeyPress events, read back through the keyboard's own map. */
  async function typed(): Promise<string> {
    const { keys } = keyboardMap(await x.ask(getKeyboardMapping(x.setup.minKeycode, x.setup.maxKeycode - x.setup.minKeycode + 1)), x.setup.minKeycode)
    return events
      .filter((event) => (event[0]! & 0x7f) === 2)
      .map((event) => {
        const keysym = keys.get(event[1]!)?.[event.readUInt16LE(28) & 1 ? 1 : 0] ?? 0
        return keysym === 0xff0d ? '\n' : keysym >= 0x20 && keysym <= 0xff ? String.fromCharCode(keysym) : keysym ? '' : '?'
      })
      .join('')
  }

  it('finds the window, its name and where it is, and gives it the keyboard', async () => {
    expect(await desk.ready()).toBeNull()
    expect(await desk.windowIds()).toContain(window)
    expect(await desk.describe(window)).toMatchObject({ title: 'Notes - Test', x: 50, y: 60, width: 400, height: 300 })
    // A bare server has no window manager to say which is active, so the keyboard's focus does.
    await expect(desk.activeWindow()).rejects.toThrow()
    await expect(desk.activate(window, 300)).rejects.toThrow()
    await desk.raiseAndFocus(window, 2000)
    expect(await desk.inputFocus()).toBe(window)
    expect(await desk.screenSize()).toEqual({ width: 800, height: 600 })
  })

  it('types text as written, capitals and symbols with Shift, and lends a key to what has none', async () => {
    events.length = 0
    await desk.type('Hi, World! a+b\n', 1)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(await typed()).toBe('Hi, World! a+b\n')
    events.length = 0
    const { keys: before } = keyboardMap(await x.ask(getKeyboardMapping(x.setup.minKeycode, x.setup.maxKeycode - x.setup.minKeycode + 1)), x.setup.minKeycode)
    const spare = spareKeycode(before)
    await desk.type('€', 1)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(events.filter((event) => (event[0]! & 0x7f) === 2).map((event) => event[1])).toEqual([spare])
    // The borrowed key is given back.
    const { keys: after } = keyboardMap(await x.ask(getKeyboardMapping(x.setup.minKeycode, x.setup.maxKeycode - x.setup.minKeycode + 1)), x.setup.minKeycode)
    expect(after.get(spare!)!.every((keysym) => keysym === 0)).toBe(true)
  })

  it('presses combinations with their modifiers held, then lets them go', async () => {
    events.length = 0
    await desk.key(comboKeysyms('ctrl+shift+z')!)
    await new Promise((resolve) => setTimeout(resolve, 100))
    const presses = events.filter((event) => (event[0]! & 0x7f) === 2)
    const last = presses.at(-1)!
    // Control (4) and Shift (1) are down as z goes down.
    expect(last.readUInt16LE(28) & 5).toBe(5)
    expect(presses).toHaveLength(3)
    expect(events.filter((event) => (event[0]! & 0x7f) === 3)).toHaveLength(3)
  })

  const hasSetxkbmap = spawnSync('which', ['setxkbmap']).status === 0

  it.skipIf(!hasSetxkbmap)('in a second layout, types letters through keys that mean only them, and a Windows line end as one Enter', async () => {
    const pointerGroup = async () => (parsePointer(await x.ask(queryPointer(x.screen.root))).mask >> 13) & 3
    expect(spawnSync('setxkbmap', ['-display', env.DISPLAY, '-layout', 'us,ru']).status).toBe(0)
    try {
      // ISO_Next_Group: Russian is now the layout in use.
      await desk.key([0xfe08])
      await vi.waitFor(async () => expect(await pointerGroup()).toBe(1))
      const { keys } = keyboardMap(await x.ask(getKeyboardMapping(x.setup.minKeycode, x.setup.maxKeycode - x.setup.minKeycode + 1)), x.setup.minKeycode)
      const spare = spareKeycode(keys)
      const enter = findKey(keys, 0xff0d)!.keycode
      events.length = 0
      await desk.type('Hi\r\n', 1)
      await new Promise((resolve) => setTimeout(resolve, 100))
      // H and i each on the borrowed key, not on the keys that type Р and ш in this layout; one Enter.
      expect(events.filter((event) => (event[0]! & 0x7f) === 2).map((event) => event[1])).toEqual([spare, spare, enter])
    } finally {
      await desk.key([0xfe08])
      spawnSync('setxkbmap', ['-display', env.DISPLAY, '-layout', 'us'])
    }
  })

  it('clicks where it’s told, and scrolls with the wheel buttons', async () => {
    events.length = 0
    await desk.click(150, 160, 1, 2, 10)
    await desk.click(150, 160, 5, 3, 1)
    await new Promise((resolve) => setTimeout(resolve, 100))
    const presses = events.filter((event) => (event[0]! & 0x7f) === 4)
    expect(presses.map((event) => event[1])).toEqual([1, 1, 5, 5, 5])
    // In the window's own coordinates: 150 - 50, 160 - 60.
    expect([presses[0]!.readInt16LE(24), presses[0]!.readInt16LE(26)]).toEqual([100, 100])
  })
})
