import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  captureWindow,
  clientOf,
  listenForKey,
  parseClientPids,
  parseDisplay,
  parseSetup,
  parseXauthority,
  pickCookie,
  pixelLayout,
  setupRequest,
  visiblePart,
  windowNumber,
  windowPids,
  writeBgra,
  type PixelLayout,
  type XSetup
} from './x11Client'

const pad4 = (length: number) => (4 - (length % 4)) % 4

/** An Xauthority entry, as xauth writes them. */
function authEntry(family: number, address: string, number: string, data: Buffer, name = 'MIT-MAGIC-COOKIE-1'): Buffer {
  const field = (value: Buffer) => Buffer.concat([Buffer.from([value.length >> 8, value.length & 255]), value])
  return Buffer.concat([Buffer.from([family >> 8, family & 255]), field(Buffer.from(address)), field(Buffer.from(number)), field(Buffer.from(name)), field(data)])
}

const ROOT = 0x100
const VISUAL = 0x21
const ARGB_VISUAL = 0x22
const XRES = 140
const ID_MASK = 0x1fffff
const SCREEN = { width: 1920, height: 1200 }

/** A setup reply like Xorg's: one screen 1920 by 1200, TrueColor at 24 and 32 bits. */
function setupReply(): Buffer {
  const vendor = Buffer.from('Fake X')
  const formats = [[24, 32, 32], [32, 32, 32], [16, 16, 32]]
  const visual = (id: number) => {
    const out = Buffer.alloc(24)
    out.writeUInt32LE(id, 0)
    out[4] = 4
    out[5] = 8
    out.writeUInt16LE(256, 6)
    out.writeUInt32LE(0xff0000, 8)
    out.writeUInt32LE(0xff00, 12)
    out.writeUInt32LE(0xff, 16)
    return out
  }
  const depth = (bits: number, visuals: Buffer[]) => {
    const head = Buffer.alloc(8)
    head[0] = bits
    head.writeUInt16LE(visuals.length, 2)
    return Buffer.concat([head, ...visuals])
  }
  const screen = Buffer.alloc(40)
  screen.writeUInt32LE(ROOT, 0)
  screen.writeUInt16LE(SCREEN.width, 20)
  screen.writeUInt16LE(SCREEN.height, 22)
  screen.writeUInt32LE(VISUAL, 32)
  screen[38] = 24
  screen[39] = 2
  const fixed = Buffer.alloc(32)
  fixed.writeUInt32LE(0x200000, 4)
  fixed.writeUInt32LE(ID_MASK, 8)
  fixed.writeUInt16LE(vendor.length, 16)
  fixed.writeUInt16LE(65535, 18)
  fixed[20] = 1
  fixed[21] = formats.length
  fixed[22] = 0
  fixed[26] = 8
  fixed[27] = 255
  const body = Buffer.concat([
    fixed,
    vendor,
    Buffer.alloc(pad4(vendor.length)),
    ...formats.map(([d, b, p]) => Buffer.from([d!, b!, p!, 0, 0, 0, 0, 0])),
    screen,
    depth(24, [visual(VISUAL)]),
    depth(32, [visual(ARGB_VISUAL)])
  ])
  const head = Buffer.alloc(8)
  head[0] = 1
  head.writeUInt16LE(11, 2)
  head.writeUInt16LE(body.length / 4, 6)
  return Buffer.concat([head, body])
}

const SETUP = parseSetup(setupReply()) as XSetup

describe('reaching the X display', () => {
  it('reads DISPLAY for this computer only', () => {
    expect(parseDisplay(':0')).toEqual({ host: '', display: 0, screen: 0 })
    expect(parseDisplay(':1.0')).toEqual({ host: '', display: 1, screen: 0 })
    expect(parseDisplay('unix:2')).toEqual({ host: '', display: 2, screen: 0 })
    expect(parseDisplay('localhost:10.0')).toEqual({ host: 'localhost', display: 10, screen: 0 })
    expect(parseDisplay('otherhost:0')).toBeNull()
    expect(parseDisplay('192.168.1.4:0')).toBeNull()
    expect(parseDisplay('')).toBeNull()
    expect(parseDisplay(undefined)).toBeNull()
    expect(parseDisplay(':0; rm -rf ~')).toBeNull()
  })

  it('picks this computer’s key for the display from an Xauthority file, never another computer’s', () => {
    const mine = Buffer.alloc(16, 1)
    const wild = Buffer.alloc(16, 2)
    const other = Buffer.alloc(16, 3)
    const file = Buffer.concat([authEntry(256, 'elsewhere', '0', other), authEntry(256, 'kubuntu', '1', Buffer.alloc(16, 4)), authEntry(256, 'kubuntu', '0', mine), authEntry(65535, '', '0', wild)])
    const entries = parseXauthority(file)
    expect(entries.map((entry) => [entry.family, entry.address, entry.number])).toEqual([[256, 'elsewhere', '0'], [256, 'kubuntu', '1'], [256, 'kubuntu', '0'], [65535, '', '0']])
    expect(pickCookie(entries, 0, 'kubuntu')).toEqual(mine)
    expect(pickCookie(entries, 0, 'renamed')).toEqual(wild)
    expect(pickCookie(entries, 7, 'renamed')).toBeNull()
    expect(pickCookie(parseXauthority(authEntry(256, 'kubuntu', '0', mine, 'XDM-AUTHORIZATION-1')), 0, 'kubuntu')).toBeNull()
    // A file cut off part-way gives the entries before the cut, not half a key.
    expect(parseXauthority(file.subarray(0, file.length - 5))).toHaveLength(3)
  })

  it('sends a little-endian setup with its key, padded to four bytes', () => {
    const key = Buffer.alloc(16, 9)
    const out = setupRequest(key)
    expect(out[0]).toBe(0x6c)
    expect(out.readUInt16LE(2)).toBe(11)
    expect(out.readUInt16LE(6)).toBe(18)
    expect(out.readUInt16LE(8)).toBe(16)
    expect(out.toString('latin1', 12, 30)).toBe('MIT-MAGIC-COOKIE-1')
    expect(out.subarray(32, 48)).toEqual(key)
    expect(out).toHaveLength(48)
    expect(setupRequest(null)).toHaveLength(12)
  })

  it('reads the setup reply, and says why a server refused', () => {
    expect(SETUP.msbFirst).toBe(false)
    expect(SETUP.idMask).toBe(ID_MASK)
    expect(SETUP.minKeycode).toBe(8)
    expect(SETUP.formats).toEqual([{ depth: 24, bitsPerPixel: 32, scanlinePad: 32 }, { depth: 32, bitsPerPixel: 32, scanlinePad: 32 }, { depth: 16, bitsPerPixel: 16, scanlinePad: 32 }])
    expect(SETUP.screens).toEqual([{ root: ROOT, width: 1920, height: 1200, visuals: [{ id: VISUAL, red: 0xff0000, green: 0xff00, blue: 0xff }, { id: ARGB_VISUAL, red: 0xff0000, green: 0xff00, blue: 0xff }] }])
    const reason = Buffer.from('No protocol specified\n')
    const refused = Buffer.concat([Buffer.from([0, reason.length, 11, 0, 0, 0, 6, 0]), reason, Buffer.alloc(2)])
    expect(parseSetup(refused)).toEqual({ refused: 'No protocol specified\n' })
    expect(parseSetup(setupReply().subarray(0, 60))).toEqual({ refused: 'unreadable setup' })
  })
})

describe('pixels', () => {
  const layout = (overrides: Partial<PixelLayout> = {}): PixelLayout => ({ bitsPerPixel: 32, scanlinePad: 32, msbFirst: false, red: 0xff0000, green: 0xff00, blue: 0xff, ...overrides })

  it('copies the usual 32-bit pixels across, row by row, into place', () => {
    const data = Buffer.from([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 10, 11, 12, 0])
    const out = Buffer.alloc(3 * 3 * 4)
    expect(writeBgra(data, 2, 2, layout(), out, 3, 1, 1)).toBe(true)
    expect([...out.subarray(16, 24)]).toEqual([1, 2, 3, 0, 4, 5, 6, 0])
    expect([...out.subarray(28, 36)]).toEqual([7, 8, 9, 0, 10, 11, 12, 0])
    expect([...out.subarray(0, 16)].every((byte) => byte === 0)).toBe(true)
  })

  it('reads pixels the server sends most significant byte first', () => {
    const out = Buffer.alloc(4)
    expect(writeBgra(Buffer.from([0, 0x11, 0x22, 0x33]), 1, 1, layout({ msbFirst: true }), out, 1)).toBe(true)
    expect([...out.subarray(0, 3)]).toEqual([0x33, 0x22, 0x11])
  })

  it('reads packed 24-bit and 16-bit pixels, with rows padded to 32 bits', () => {
    // Two 24-bit pixels a row: 6 bytes, padded to 8.
    const packed = Buffer.from([0x10, 0x20, 0x30, 0x40, 0x50, 0x60, 0, 0, 0x70, 0x80, 0x90, 0xa0, 0xb0, 0xc0])
    const out = Buffer.alloc(16)
    expect(writeBgra(packed, 2, 2, layout({ bitsPerPixel: 24 }), out, 2)).toBe(true)
    expect([...out]).toEqual([0x10, 0x20, 0x30, 0, 0x40, 0x50, 0x60, 0, 0x70, 0x80, 0x90, 0, 0xa0, 0xb0, 0xc0, 0])
    // 5-6-5: pure red, then pure green.
    const rgb565 = layout({ bitsPerPixel: 16, red: 0xf800, green: 0x07e0, blue: 0x001f })
    const two = Buffer.alloc(8)
    expect(writeBgra(Buffer.from([0x00, 0xf8, 0xe0, 0x07]), 2, 1, rgb565, two, 2)).toBe(true)
    expect([...two]).toEqual([0, 0, 255, 0, 0, 255, 0, 0])
  })

  it('refuses a reply shorter than its rows', () => {
    expect(writeBgra(Buffer.alloc(7), 2, 1, layout(), Buffer.alloc(8), 2)).toBe(false)
  })

  it('finds the layout from the depth and visual, and leaves palettes alone', () => {
    expect(pixelLayout(SETUP, 24, VISUAL)).toEqual(layout())
    expect(pixelLayout(SETUP, 32, 0x999)).toEqual(layout())
    expect(pixelLayout(SETUP, 16, 0x999)).toBeNull()
    expect(pixelLayout(SETUP, 8, VISUAL)).toBeNull()
  })

  it('reads only the part of a window on the screen', () => {
    const screen = { width: 1280, height: 800 }
    expect(visiblePart({ x: 100, y: 50 }, { width: 400, height: 300 }, screen)).toEqual({ x: 0, y: 0, width: 400, height: 300 })
    expect(visiblePart({ x: -10, y: 700 }, { width: 400, height: 300 }, screen)).toEqual({ x: 10, y: 0, width: 390, height: 100 })
    expect(visiblePart({ x: 1300, y: 0 }, { width: 400, height: 300 }, screen)).toBeNull()
  })

  it('takes only plain window ids', () => {
    expect(windowNumber('4194307')).toBe(4194307)
    expect(windowNumber('0')).toBeNull()
    expect(windowNumber('0x400003')).toBeNull()
    expect(windowNumber('1; xdotool')).toBeNull()
    expect(windowNumber('99999999999')).toBeNull()
  })
})

describe('which process a window belongs to', () => {
  it('reads the process of each client, and names clients by an id’s client bits', () => {
    const reply = Buffer.alloc(32 + 16 * 2 + 12)
    reply[0] = 1
    reply.writeUInt32LE(3, 8)
    // Two pids, and one client value of another kind that's skipped.
    reply.writeUInt32LE(0x400000, 32)
    reply.writeUInt32LE(2, 36)
    reply.writeUInt32LE(4, 40)
    reply.writeUInt32LE(5746, 44)
    reply.writeUInt32LE(0x600000, 48)
    reply.writeUInt32LE(1, 52)
    reply.writeUInt32LE(0, 56)
    reply.writeUInt32LE(0x800000, 60)
    reply.writeUInt32LE(2, 64)
    reply.writeUInt32LE(4, 68)
    reply.writeUInt32LE(8247, 72)
    expect(parseClientPids(reply)).toEqual(new Map([[0x400000, 5746], [0x800000, 8247]]))
    expect(clientOf(0x400003, ID_MASK)).toBe(0x400000)
    expect(clientOf(0x1fe00001, ID_MASK)).toBe(0x1fe00000)
  })
})

// ———————————————————————————— Against a stand-in X server ————————————————————————————

interface FakeWindow {
  x: number
  y: number
  width: number
  height: number
  depth: number
  pixel: (x: number, y: number) => number
}

const S_KEY = 39
const ALT_KEY = 64
const NUM_LOCK_KEY = 77

/**
 * Just enough of an X server on a TCP port (display localhost:N) to answer what the client asks:
 * the setup (with a key, if one is set), geometry, coordinates, images, X-Resource, the keyboard
 * and key grabs.
 */
class FakeX {
  readonly display = 3000 + Math.floor(Math.random() * 900)
  readonly windows = new Map<number, FakeWindow>()
  readonly pids = new Map<number, number>()
  readonly grabs: { modifiers: number; key: number }[] = []
  readonly images: { x: number; y: number; width: number; height: number }[] = []
  keyTaken = false
  cookie: Buffer | null = null
  clients: Socket[] = []
  private server: Server = createServer((socket) => this.serve(socket))

  listen(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(6000 + this.display, '127.0.0.1', () => resolve())
    })
  }

  close(): Promise<void> {
    for (const socket of this.clients) socket.destroy()
    return new Promise((resolve) => this.server.close(() => resolve()))
  }

  /** Sends a key press to every client, as the server would for a grab. */
  press(key: number, state: number): void {
    const event = Buffer.alloc(32)
    event[0] = 2
    event[1] = key
    event.writeUInt16LE(state, 28)
    for (const socket of this.clients) socket.write(event)
  }

  private serve(socket: Socket): void {
    this.clients.push(socket)
    let got = Buffer.alloc(0)
    let started = false
    let sequence = 0
    socket.on('error', () => undefined)
    socket.on('data', (chunk) => {
      got = Buffer.concat([got, chunk])
      if (!started) {
        if (got.length < 12) return
        const nameLength = got.readUInt16LE(6)
        const dataLength = got.readUInt16LE(8)
        const length = 12 + nameLength + pad4(nameLength) + dataLength + pad4(dataLength)
        if (got.length < length) return
        const key = got.subarray(12 + nameLength + pad4(nameLength), 12 + nameLength + pad4(nameLength) + dataLength)
        got = got.subarray(length)
        if (this.cookie && !key.equals(this.cookie)) {
          const reason = Buffer.from('Invalid MIT-MAGIC-COOKIE-1 key')
          socket.end(Buffer.concat([Buffer.from([0, reason.length, 11, 0, 0, 0, Math.ceil(reason.length / 4), 0]), reason, Buffer.alloc(pad4(reason.length))]))
          return
        }
        started = true
        // An event nobody asked for comes first, as MappingNotify can.
        const mapping = Buffer.alloc(32)
        mapping[0] = 34
        socket.write(Buffer.concat([setupReply(), mapping]))
      }
      while (got.length >= 4 && got.length >= got.readUInt16LE(2) * 4) {
        const message = got.subarray(0, got.readUInt16LE(2) * 4)
        got = got.subarray(message.length)
        sequence++
        const answer = this.answer(message, sequence)
        if (answer) socket.write(answer)
      }
    })
  }

  private reply(sequence: number, byte1: number, body: Buffer, extra = Buffer.alloc(0)): Buffer {
    const head = Buffer.alloc(32)
    head[0] = 1
    head[1] = byte1
    head.writeUInt16LE(sequence, 2)
    head.writeUInt32LE(extra.length / 4, 4)
    body.copy(head, 8)
    return Buffer.concat([head, extra])
  }

  private error(sequence: number, code: number): Buffer {
    const out = Buffer.alloc(32)
    out[1] = code
    out.writeUInt16LE(sequence, 2)
    return out
  }

  private answer(message: Buffer, sequence: number): Buffer | null {
    const opcode = message[0]
    if (opcode === 14 || opcode === 40 || opcode === 73) {
      const window = this.windows.get(message.readUInt32LE(4))
      if (!window) return this.error(sequence, 9)
      if (opcode === 14) {
        const body = Buffer.alloc(24)
        body.writeUInt32LE(ROOT, 0)
        body.writeUInt16LE(window.width, 8)
        body.writeUInt16LE(window.height, 10)
        return this.reply(sequence, window.depth, body)
      }
      if (opcode === 40) {
        const body = Buffer.alloc(24)
        body.writeInt16LE(window.x, 4)
        body.writeInt16LE(window.y, 6)
        return this.reply(sequence, 1, body)
      }
      const [x, y, width, height] = [message.readInt16LE(8), message.readInt16LE(10), message.readUInt16LE(12), message.readUInt16LE(14)]
      // As X does: nothing past the window, or past the screen.
      if (x < 0 || y < 0 || x + width > window.width || y + height > window.height || window.x + x < 0 || window.y + y < 0 || window.x + x + width > SCREEN.width || window.y + y + height > SCREEN.height) return this.error(sequence, 8)
      this.images.push({ x, y, width, height })
      const data = Buffer.alloc(width * height * 4)
      for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) data.writeUInt32LE(window.pixel(x + column, y + row), (row * width + column) * 4)
      const body = Buffer.alloc(24)
      body.writeUInt32LE(window.depth === 32 ? ARGB_VISUAL : VISUAL, 0)
      return this.reply(sequence, window.depth, body, data)
    }
    if (opcode === 98) {
      const name = message.toString('latin1', 8, 8 + message.readUInt16LE(4))
      return this.reply(sequence, 0, Buffer.from(name === 'X-Resource' ? [1, XRES, 0, 0] : [0, 0, 0, 0]))
    }
    if (opcode === XRES && message[1] === 0) return this.reply(sequence, 0, Buffer.from([1, 0, 2, 0]))
    if (opcode === XRES && message[1] === 4) {
      const values: Buffer[] = []
      for (let index = 0; index < message.readUInt32LE(4); index++) {
        const client = message.readUInt32LE(8 + index * 8)
        const pid = this.pids.get(client)
        if (!pid) continue
        const value = Buffer.alloc(16)
        value.writeUInt32LE(client, 0)
        value.writeUInt32LE(2, 4)
        value.writeUInt32LE(4, 8)
        value.writeUInt32LE(pid, 12)
        values.push(value)
      }
      const body = Buffer.alloc(4)
      body.writeUInt32LE(values.length, 0)
      return this.reply(sequence, 0, body, Buffer.concat(values))
    }
    if (opcode === 101) {
      const [first, count] = [message[4]!, message[5]!]
      const keysyms = Buffer.alloc(count * 2 * 4)
      const set = (key: number, ...syms: number[]) => syms.forEach((sym, slot) => keysyms.writeUInt32LE(sym, ((key - first) * 2 + slot) * 4))
      set(S_KEY, 0x73, 0x53)
      set(ALT_KEY, 0xffe9, 0xffe7)
      set(NUM_LOCK_KEY, 0xff7f, 0)
      const body = Buffer.alloc(24)
      body.writeUInt32LE(count * 2, 0)
      // GetKeyboardMapping's reply length is the keysym count; byte 1 is keysyms per keycode.
      const head = this.reply(sequence, 2, body, keysyms)
      head.writeUInt32LE(count * 2, 4)
      return head
    }
    if (opcode === 119) {
      const keycodes = Buffer.alloc(16)
      keycodes[3 * 2] = ALT_KEY
      keycodes[4 * 2] = NUM_LOCK_KEY
      return this.reply(sequence, 2, Buffer.alloc(24), keycodes)
    }
    if (opcode === 33) {
      this.grabs.push({ modifiers: message.readUInt16LE(8), key: message[10]! })
      return this.keyTaken ? this.error(sequence, 10) : null
    }
    if (opcode === 43) return this.reply(sequence, 0, Buffer.alloc(24))
    return this.error(sequence, 1)
  }
}

describe('against an X server', () => {
  let x: FakeX | null = null
  let folder: string | null = null
  afterEach(async () => {
    await x?.close()
    x = null
    if (folder) await rm(folder, { recursive: true, force: true })
    folder = null
  })

  async function start(): Promise<{ x: FakeX; env: NodeJS.ProcessEnv }> {
    for (let tries = 0; ; tries++) {
      const server = new FakeX()
      try {
        await server.listen()
        x = server
        folder = await mkdtemp(join(tmpdir(), 'scterra-x11-'))
        return { x: server, env: { DISPLAY: `localhost:${server.display}`, XAUTHORITY: join(folder, 'none') } }
      } catch (error) {
        if (tries > 5) throw error
      }
    }
  }

  it('pictures a window in strips, with the part off the screen left black', async () => {
    const { x, env } = await start()
    // 1600 by 1300 at 32 bits is more than one 4 MB strip; it hangs 10 pixels off the left edge and 100 off the bottom.
    x.windows.set(0x400003, { x: -10, y: 0, width: 1600, height: 1300, depth: 24, pixel: (px, py) => (px % 256 << 16) | (py % 256 << 8) | 0x7f })
    const shot = (await captureWindow(String(0x400003), env))!
    expect(shot).toMatchObject({ width: 1600, height: 1300 })
    expect(x.images.length).toBe(2)
    expect(x.images.every((part) => part.x === 10 && part.width === 1590)).toBe(true)
    expect(x.images.reduce((sum, part) => sum + part.height, 0)).toBe(1200)
    const at = (px: number, py: number) => [...shot.bgra.subarray((py * 1600 + px) * 4, (py * 1600 + px) * 4 + 4)]
    expect(at(0, 0)).toEqual([0, 0, 0, 255])
    expect(at(20, 5)).toEqual([0x7f, 5, 20, 255])
    expect(at(300, 1199)).toEqual([0x7f, 1199 % 256, 300 % 256, 255])
    expect(at(300, 1250)).toEqual([0, 0, 0, 255])
  })

  it('makes a window with an alpha channel opaque', async () => {
    const { x, env } = await start()
    x.windows.set(0x400004, { x: 0, y: 0, width: 4, height: 4, depth: 32, pixel: () => 0x00102030 })
    const shot = (await captureWindow(String(0x400004), env))!
    expect([...shot.bgra.subarray(0, 4)]).toEqual([0x30, 0x20, 0x10, 255])
  })

  it('gives nothing for a window that isn’t there, or an id that isn’t one', async () => {
    const { env } = await start()
    expect(await captureWindow('12345', env)).toBeNull()
    expect(await captureWindow('-1', env)).toBeNull()
    expect(await captureWindow('1', { DISPLAY: 'faraway:0' })).toBeNull()
  })

  it('uses the key in XAUTHORITY, and gets nowhere without it', async () => {
    const { x, env } = await start()
    x.cookie = Buffer.alloc(16, 7)
    x.windows.set(0x400003, { x: 0, y: 0, width: 4, height: 4, depth: 24, pixel: () => 0xffffff })
    expect(await captureWindow(String(0x400003), env)).toBeNull()
    const file = join(folder!, 'Xauthority')
    await writeFile(file, authEntry(65535, '', String(x.display), x.cookie))
    expect(await captureWindow(String(0x400003), { ...env, XAUTHORITY: file })).not.toBeNull()
  })

  it('asks the server which process each window’s client is, once per client', async () => {
    const { x, env } = await start()
    x.pids.set(0x400000, 5746)
    x.pids.set(0x600000, 8247)
    const pids = await windowPids(['4194307', '4194308', String(0x600001), String(0x800001), 'nonsense'], env)
    expect(pids).toEqual(new Map([['4194307', 5746], ['4194308', 5746], [String(0x600001), 8247], [String(0x800001), 0], ['nonsense', 0]]))
  })

  it('holds the stop key whatever Caps Lock and Num Lock are, and lets it go', async () => {
    const { x, env } = await start()
    let pressed = 0
    const held = (await listenForKey({ keysym: 0x73, control: true, alt: true, shift: true }, () => pressed++, env))!
    expect(held).not.toBeNull()
    // Control, Shift and Mod1 (Alt), with nothing, Lock, Mod2 (Num Lock) and both.
    expect(x.grabs).toEqual([0, 2, 16, 18].map((locks) => ({ modifiers: 4 | 1 | 8 | locks, key: S_KEY })))
    x.press(S_KEY, 4 | 1 | 8 | 2)
    x.press(S_KEY, 4 | 1)
    x.press(40, 4 | 1 | 8)
    await expect.poll(() => pressed).toBe(1)
    held.release()
    x.press(S_KEY, 4 | 1 | 8)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(pressed).toBe(1)
  })

  it('gives up the stop key when another program already has it', async () => {
    const { x, env } = await start()
    x.keyTaken = true
    expect(await listenForKey({ keysym: 0x73, control: true, alt: true, shift: true }, () => undefined, env)).toBeNull()
  })
})
