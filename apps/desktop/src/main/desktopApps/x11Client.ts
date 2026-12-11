import { readFile } from 'node:fs/promises'
import { connect, type NetConnectOpts, type Socket } from 'node:net'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'

/**
 * A small client for the X11 protocol: enough to picture one window, to ask the X server which
 * process each window's connection belongs to, and to listen for the stop key. On Wayland, apps
 * the assistant opens run on XWayland, and Chromium's window capture there goes through the
 * screen-sharing portal (a picker for the person, no thumbnails), so the X server is asked for the
 * window's pixels instead, as xwd does. Nothing here runs a program, and the only thing from the
 * model that reaches it is a window id from the window list, checked to be a number.
 *
 * Everything is sent and read little-endian: the first byte of the connection tells the server so.
 * Pixels are the exception, in the server's own image byte order, which the setup reply gives.
 */

// ———————————————————————————— Where the display is, and its key ————————————————————————————

/** An X display on this computer, as DISPLAY names it. */
export interface XDisplay {
  /** Empty for the local socket, else a loopback host reached over TCP (as an SSH forward). */
  host: string
  display: number
  screen: number
}

const LOOPBACK = new Set(['localhost', '127.0.0.1'])

/**
 * Where DISPLAY points: ":0", ":1.0" or "unix:0" for this computer's socket, "localhost:10.0" for
 * a port here. Another computer's display is null: pictures only ever come from this one.
 */
export function parseDisplay(value: string | undefined): XDisplay | null {
  const match = /^([\w.-]*):(\d{1,4})(?:\.(\d{1,2}))?$/.exec(value?.trim() ?? '')
  if (!match) return null
  const host = match[1] === 'unix' ? '' : match[1]!
  if (host && !LOOPBACK.has(host)) return null
  return { host, display: Number(match[2]), screen: Number(match[3] ?? 0) }
}

/** One entry of an Xauthority file. */
export interface XAuthEntry {
  family: number
  address: string
  number: string
  name: string
  data: Buffer
}

/** Each entry is a family, then address, display number, method name and key, each after a big-endian length. */
export function parseXauthority(file: Buffer): XAuthEntry[] {
  const entries: XAuthEntry[] = []
  let at = 0
  const field = (): Buffer | null => {
    if (at + 2 > file.length) return null
    const length = file.readUInt16BE(at)
    if (at + 2 + length > file.length) return null
    const value = file.subarray(at + 2, at + 2 + length)
    at += 2 + length
    return value
  }
  while (at + 2 <= file.length) {
    const family = file.readUInt16BE(at)
    at += 2
    const address = field()
    const number = field()
    const name = field()
    const data = field()
    // A cut-off file ends the list rather than giving a half-read key.
    if (!address || !number || !name || !data) break
    entries.push({ family, address: address.toString('latin1'), number: number.toString('latin1'), name: name.toString('latin1'), data })
  }
  return entries
}

const FAMILY_LOCAL = 256
const FAMILY_WILD = 65535
const COOKIE = 'MIT-MAGIC-COOKIE-1'

/**
 * The key for a display on this computer, picked as Xlib picks it: this computer's own entry for
 * the display, else one for any computer. Keys written for other computers are never sent.
 */
export function pickCookie(entries: XAuthEntry[], display: number, host: string = hostname()): Buffer | null {
  const usable = entries.filter((entry) => entry.name === COOKIE && entry.data.length > 0 && (entry.number === '' || entry.number === String(display)))
  return (usable.find((entry) => entry.family === FAMILY_LOCAL && entry.address === host) ?? usable.find((entry) => entry.family === FAMILY_WILD))?.data ?? null
}

// ———————————————————————————— The connection setup ————————————————————————————

const pad = (length: number) => (4 - (length % 4)) % 4

/** The first thing a client sends: its byte order, the protocol version, and its key if it has one. */
export function setupRequest(cookie: Buffer | null): Buffer {
  const name = cookie ? Buffer.from(COOKIE, 'latin1') : Buffer.alloc(0)
  const data = cookie ?? Buffer.alloc(0)
  const out = Buffer.alloc(12 + name.length + pad(name.length) + data.length + pad(data.length))
  out[0] = 0x6c // "l": little-endian
  out.writeUInt16LE(11, 2)
  out.writeUInt16LE(0, 4)
  out.writeUInt16LE(name.length, 6)
  out.writeUInt16LE(data.length, 8)
  name.copy(out, 12)
  data.copy(out, 12 + name.length + pad(name.length))
  return out
}

/** A way pixels can be laid out: a TrueColor visual has a mask for each colour. */
export interface XVisual {
  id: number
  red: number
  green: number
  blue: number
}

export interface XScreen {
  root: number
  width: number
  height: number
  visuals: XVisual[]
}

/** How many bits a pixel of each depth takes, and what rows are padded to. */
export interface XFormat {
  depth: number
  bitsPerPixel: number
  scanlinePad: number
}

export interface XSetup {
  /** Pixels come most significant byte first. */
  msbFirst: boolean
  /** The bits of an id that belong to one client; the rest say which client. */
  idMask: number
  /** Where this connection's own ids start, for the windows it makes. */
  idBase: number
  minKeycode: number
  maxKeycode: number
  formats: XFormat[]
  screens: XScreen[]
}

/** The length of the whole setup reply, once its first 8 bytes are in. */
export const setupLength = (head: Buffer) => 8 + head.readUInt16LE(6) * 4

/** The server's whole answer to the setup: what the display is like, or why it refused. */
export function parseSetup(reply: Buffer): XSetup | { refused: string } {
  try {
    if (reply[0] === 0) return { refused: reply.toString('latin1', 8, 8 + reply[1]!) || 'refused' }
    if (reply[0] !== 1) return { refused: reply.toString('latin1', 8).replace(/\0+$/, '') || 'more authentication wanted' }
    const vendor = reply.readUInt16LE(24)
    const screenCount = reply[28]!
    const formatCount = reply[29]!
    const setup: XSetup = { msbFirst: reply[30] === 1, idMask: reply.readUInt32LE(16), idBase: reply.readUInt32LE(12), minKeycode: reply[34]!, maxKeycode: reply[35]!, formats: [], screens: [] }
    let at = 40 + vendor + pad(vendor)
    for (let index = 0; index < formatCount; index++, at += 8) setup.formats.push({ depth: reply[at]!, bitsPerPixel: reply[at + 1]!, scanlinePad: reply[at + 2]! })
    for (let index = 0; index < screenCount; index++) {
      const screen: XScreen = { root: reply.readUInt32LE(at), width: reply.readUInt16LE(at + 20), height: reply.readUInt16LE(at + 22), visuals: [] }
      const depths = reply[at + 39]!
      at += 40
      for (let depth = 0; depth < depths; depth++) {
        const visuals = reply.readUInt16LE(at + 2)
        at += 8
        for (let visual = 0; visual < visuals; visual++, at += 24) screen.visuals.push({ id: reply.readUInt32LE(at), red: reply.readUInt32LE(at + 8), green: reply.readUInt32LE(at + 12), blue: reply.readUInt32LE(at + 16) })
      }
      setup.screens.push(screen)
    }
    return setup.screens.length ? setup : { refused: 'no screens' }
  } catch {
    // A reply shorter than it says it is.
    return { refused: 'unreadable setup' }
  }
}

// ———————————————————————————— Requests and their replies ————————————————————————————

/** A request: its opcode, one byte of data, and its length in 4-byte units, then its body. */
const request = (opcode: number, data: number, size: number): Buffer => {
  const out = Buffer.alloc(size)
  out[0] = opcode
  out[1] = data
  out.writeUInt16LE(size / 4, 2)
  return out
}

/** GetGeometry: a window's depth, size and root. */
export function getGeometry(window: number): Buffer {
  const out = request(14, 0, 8)
  out.writeUInt32LE(window, 4)
  return out
}

export const parseGeometry = (reply: Buffer) => ({ depth: reply[1]!, root: reply.readUInt32LE(8), width: reply.readUInt16LE(16), height: reply.readUInt16LE(18) })

/** TranslateCoordinates: where a window's top left corner is on the root window. */
export function translateCoordinates(window: number, root: number): Buffer {
  const out = request(40, 0, 16)
  out.writeUInt32LE(window, 4)
  out.writeUInt32LE(root, 8)
  return out
}

export const parseTranslate = (reply: Buffer) => ({ x: reply.readInt16LE(12), y: reply.readInt16LE(14) })

/** GetImage in ZPixmap format (whole pixels, not planes), every plane. */
export function getImage(window: number, x: number, y: number, width: number, height: number): Buffer {
  const out = request(73, 2, 20)
  out.writeUInt32LE(window, 4)
  out.writeInt16LE(x, 8)
  out.writeInt16LE(y, 10)
  out.writeUInt16LE(width, 12)
  out.writeUInt16LE(height, 14)
  out.writeUInt32LE(0xffffffff, 16)
  return out
}

export const parseImage = (reply: Buffer) => ({ depth: reply[1]!, visual: reply.readUInt32LE(8), data: reply.subarray(32) })

/** QueryExtension: whether the server has one, and its opcode. */
export function queryExtension(name: string): Buffer {
  const bytes = Buffer.from(name, 'latin1')
  const out = request(98, 0, 8 + bytes.length + pad(bytes.length))
  out.writeUInt16LE(bytes.length, 4)
  bytes.copy(out, 8)
  return out
}

export const parseExtension = (reply: Buffer): number | null => (reply[8] ? reply[9]! : null)

/** GetInputFocus, sent only for its reply: the server answers in order, so every earlier error has come by then. */
export const getInputFocus = () => request(43, 0, 4)

// X-Resource 1.2 says which process each client is, from the socket itself (SO_PEERCRED), not
// from what the app claims in _NET_WM_PID. It's also the process id outside a Flatpak's sandbox.

/** X-Resource's QueryVersion, which must come before its other requests. */
export function xresVersion(opcode: number): Buffer {
  const out = request(opcode, 0, 8)
  out[4] = 1
  out[5] = 2
  return out
}

/** Whether the X-Resource version in a QueryVersion reply can say which process a client is. */
export const xresHasPids = (reply: Buffer) => {
  const major = reply.readUInt16LE(8)
  return major > 1 || (major === 1 && reply.readUInt16LE(10) >= 2)
}

const PID_MASK = 2

/** X-Resource's QueryClientIds: the process of the client behind each of these ids. */
export function xresClientPids(opcode: number, ids: number[]): Buffer {
  const out = request(opcode, 4, 8 + ids.length * 8)
  out.writeUInt32LE(ids.length, 4)
  ids.forEach((id, index) => {
    out.writeUInt32LE(id, 8 + index * 8)
    out.writeUInt32LE(PID_MASK, 12 + index * 8)
  })
  return out
}

/** Process ids from a QueryClientIds reply, by the client part of an id (what the reply names clients by). */
export function parseClientPids(reply: Buffer): Map<number, number> {
  const pids = new Map<number, number>()
  const count = reply.readUInt32LE(8)
  let at = 32
  for (let index = 0; index < count && at + 12 <= reply.length; index++) {
    const client = reply.readUInt32LE(at)
    const mask = reply.readUInt32LE(at + 4)
    const length = reply.readUInt32LE(at + 8)
    if (mask === PID_MASK && length === 4 && at + 16 <= reply.length) pids.set(client, reply.readUInt32LE(at + 12))
    at += 12 + length
  }
  return pids
}

/** The client part of an id, as QueryClientIds names the client. */
export const clientOf = (id: number, idMask: number) => (id & ~idMask & 0x1fffffff) >>> 0

/** GetKeyboardMapping for every keycode from `first`. */
export function getKeyboardMapping(first: number, count: number): Buffer {
  const out = request(101, 0, 8)
  out[4] = first
  out[5] = count
  return out
}

/** The keycodes that give a keysym, from a GetKeyboardMapping reply that started at `first`. */
export function keycodesFor(reply: Buffer, first: number, keysym: number): number[] {
  const perKey = reply[1]!
  const keysyms = reply.readUInt32LE(4)
  const found = new Set<number>()
  for (let index = 0; index < keysyms && 32 + index * 4 + 4 <= reply.length; index++) {
    if (perKey && reply.readUInt32LE(32 + index * 4) === keysym) found.add(first + Math.floor(index / perKey))
  }
  return [...found]
}

export const getModifierMapping = () => request(119, 0, 4)

/** The modifier bit (Shift is 1, Mod1 is 8 …) that any of these keycodes is on, or 0. */
export function modifierFor(reply: Buffer, keycodes: number[]): number {
  const perModifier = reply[1]!
  for (let modifier = 0; modifier < 8; modifier++) {
    for (let slot = 0; slot < perModifier; slot++) {
      const keycode = reply[32 + modifier * perModifier + slot]
      if (keycode && keycodes.includes(keycode)) return 1 << modifier
    }
  }
  return 0
}

/** GrabKey on a window, for a keycode with exactly these modifiers, without freezing anything. */
export function grabKeyRequest(window: number, modifiers: number, keycode: number): Buffer {
  const out = request(33, 1, 16)
  out.writeUInt32LE(window, 4)
  out.writeUInt16LE(modifiers, 8)
  out[10] = keycode
  out[11] = 1
  out[12] = 1
  return out
}

// What apps need, in place of xdotool and xprop (1.1.6): windows and their names, the keyboard,
// the pointer and focus, all through scTerra's own connection.

/** InternAtom: the number the server gives a name. */
export function internAtom(name: string, onlyIfExists = false): Buffer {
  const bytes = Buffer.from(name, 'latin1')
  const out = request(16, onlyIfExists ? 1 : 0, 8 + bytes.length + pad(bytes.length))
  out.writeUInt16LE(bytes.length, 4)
  bytes.copy(out, 8)
  return out
}

export const parseAtom = (reply: Buffer) => reply.readUInt32LE(8)

/** GetProperty, any type, without deleting it: up to `longs` 4-byte units. */
export function getProperty(window: number, property: number, longs = 1024): Buffer {
  const out = request(20, 0, 24)
  out.writeUInt32LE(window, 4)
  out.writeUInt32LE(property, 8)
  out.writeUInt32LE(0, 12)
  out.writeUInt32LE(0, 16)
  out.writeUInt32LE(longs, 20)
  return out
}

/** A GetProperty reply: its type (0 when the window has no such property) and its bytes. */
export function parseProperty(reply: Buffer): { type: number; format: number; value: Buffer } {
  const format = reply[1]!
  const count = reply.readUInt32LE(16)
  const bytes = Math.min(reply.length - 32, count * (format / 8 || 0))
  return { type: reply.readUInt32LE(8), format, value: reply.subarray(32, 32 + Math.max(0, bytes)) }
}

/** The 32-bit numbers in a property (windows, cardinals, atoms). */
export const propertyNumbers = (property: { format: number; value: Buffer }) =>
  property.format === 32 ? Array.from({ length: Math.floor(property.value.length / 4) }, (_, index) => property.value.readUInt32LE(index * 4)) : []

/** GetWindowAttributes, for whether a window is mapped and shown (map state 2). */
export function getWindowAttributes(window: number): Buffer {
  const out = request(3, 0, 8)
  out.writeUInt32LE(window, 4)
  return out
}

export const parseMapState = (reply: Buffer) => reply[26]!

/** QueryTree: a window's children, bottom first. */
export function queryTree(window: number): Buffer {
  const out = request(15, 0, 8)
  out.writeUInt32LE(window, 4)
  return out
}

export function parseChildren(reply: Buffer): number[] {
  const count = reply.readUInt16LE(16)
  return Array.from({ length: Math.min(count, Math.floor((reply.length - 32) / 4)) }, (_, index) => reply.readUInt32LE(32 + index * 4))
}

/** QueryPointer, on the root: where the pointer is, and which modifiers and buttons are down. */
export function queryPointer(window: number): Buffer {
  const out = request(38, 0, 8)
  out.writeUInt32LE(window, 4)
  return out
}

export const parsePointer = (reply: Buffer) => ({ x: reply.readInt16LE(16), y: reply.readInt16LE(18), mask: reply.readUInt16LE(24) })

/** The window GetInputFocus says has the keyboard: 0 for none, 1 for wherever the pointer is. */
export const parseFocus = (reply: Buffer) => reply.readUInt32LE(8)

/** QueryKeymap: which keycodes are down, one bit each. */
export const queryKeymap = () => request(44, 0, 4)

export const keysDown = (reply: Buffer) => {
  const down: number[] = []
  for (let byte = 0; byte < 32; byte++) for (let bit = 0; bit < 8; bit++) if ((reply[8 + byte]! >> bit) & 1) down.push(byte * 8 + bit)
  return down
}

/** SendEvent of a 32-bit ClientMessage to the root, as EWMH asks for requests to the window manager. */
export function clientMessage(root: number, window: number, type: number, data: number[]): Buffer {
  const out = request(25, 0, 44)
  out.writeUInt32LE(root, 4)
  // SubstructureNotify and SubstructureRedirect: what window managers listen to on the root.
  out.writeUInt32LE(0x80000 | 0x100000, 8)
  out[12] = 33
  out[13] = 32
  out.writeUInt32LE(window, 16)
  out.writeUInt32LE(type, 20)
  data.slice(0, 5).forEach((value, index) => out.writeUInt32LE(value >>> 0, 24 + index * 4))
  return out
}

/** ConfigureWindow to raise a window above its siblings. */
export function raiseWindow(window: number): Buffer {
  const out = request(12, 0, 16)
  out.writeUInt32LE(window, 4)
  out.writeUInt16LE(0x40, 8)
  out.writeUInt32LE(0, 12)
  return out
}

/** SetInputFocus to a window, falling back to its parent if it goes, at the current time. */
export function setInputFocus(window: number): Buffer {
  const out = request(42, 2, 12)
  out.writeUInt32LE(window, 4)
  out.writeUInt32LE(0, 8)
  return out
}

/** ChangeKeyboardMapping for one keycode: what typing a character with no key of its own borrows. */
export function changeKeyboardMapping(keycode: number, keysyms: number[]): Buffer {
  const out = request(100, 1, 8 + keysyms.length * 4)
  out[4] = keycode
  out[5] = keysyms.length
  keysyms.forEach((keysym, index) => out.writeUInt32LE(keysym >>> 0, 8 + index * 4))
  return out
}

/** The keysyms each keycode gives, from a GetKeyboardMapping reply that started at `first`. */
export function keyboardMap(reply: Buffer, first: number): { perKey: number; keys: Map<number, number[]> } {
  const perKey = reply[1]!
  const count = reply.readUInt32LE(4)
  const keys = new Map<number, number[]>()
  for (let index = 0; perKey && index < count && 32 + index * 4 + 4 <= reply.length; index++) {
    const keycode = first + Math.floor(index / perKey)
    const list = keys.get(keycode) ?? []
    list.push(reply.readUInt32LE(32 + index * 4))
    keys.set(keycode, list)
  }
  return { perKey, keys }
}

/** The keycodes on each of the eight modifiers, from a GetModifierMapping reply. */
export function modifierKeycodes(reply: Buffer): number[][] {
  const perModifier = reply[1]!
  return Array.from({ length: 8 }, (_, modifier) => Array.from({ length: perModifier }, (_, slot) => reply[32 + modifier * perModifier + slot]!).filter(Boolean))
}

/** XTEST's FakeInput: a key (2 press, 3 release), a button (4, 5) or a move to a point on the root (6). */
export function fakeInput(opcode: number, type: 2 | 3 | 4 | 5 | 6, detail: number, root = 0, x = 0, y = 0): Buffer {
  const out = request(opcode, 2, 36)
  out[4] = type
  out[5] = detail
  out.writeUInt32LE(0, 8)
  out.writeUInt32LE(root, 12)
  out.writeInt16LE(x, 24)
  out.writeInt16LE(y, 26)
  return out
}

// ———————————————————————————— Pixels ————————————————————————————

/** How a ZPixmap reply's pixels are laid out. */
export interface PixelLayout {
  bitsPerPixel: number
  scanlinePad: number
  msbFirst: boolean
  red: number
  green: number
  blue: number
}

/** The layout of a window's pixels, from its depth and visual; null for a palette, which isn't read. */
export function pixelLayout(setup: XSetup, depth: number, visualId: number): PixelLayout | null {
  const format = setup.formats.find((candidate) => candidate.depth === depth)
  const visual = setup.screens.flatMap((screen) => screen.visuals).find((candidate) => candidate.id === visualId)
  const masks = visual && visual.red && visual.green && visual.blue ? visual : depth >= 24 ? { red: 0xff0000, green: 0xff00, blue: 0xff } : null
  if (!format || !masks || ![16, 24, 32].includes(format.bitsPerPixel) || format.scanlinePad % 8) return null
  return { bitsPerPixel: format.bitsPerPixel, scanlinePad: format.scanlinePad, msbFirst: setup.msbFirst, red: masks.red, green: masks.green, blue: masks.blue }
}

/** Bytes in one row of a ZPixmap this wide. */
export const rowBytes = (width: number, layout: Pick<PixelLayout, 'bitsPerPixel' | 'scanlinePad'>) => Math.ceil((width * layout.bitsPerPixel) / layout.scanlinePad) * (layout.scanlinePad / 8)

const channel = (mask: number) => {
  let shift = 0
  while (shift < 32 && !((mask >>> shift) & 1)) shift++
  return { mask, shift, max: mask >>> shift }
}

/**
 * Pixels of a ZPixmap reply, `width` by `height`, written into a bitmap `outWidth` wide at
 * (left, top), four bytes each in the order blue, green, red, alpha (alpha is left for the caller).
 * False when the reply is shorter than its rows should be.
 */
export function writeBgra(data: Buffer, width: number, height: number, layout: PixelLayout, out: Buffer, outWidth: number, left = 0, top = 0): boolean {
  const bytes = layout.bitsPerPixel / 8
  const stride = rowBytes(width, layout)
  if (height < 1 || data.length < stride * (height - 1) + width * bytes) return false
  // The usual case, a 24 or 32-bit TrueColor pixel stored as B, G, R, X: rows copy straight across.
  const plain = bytes === 4 && !layout.msbFirst && layout.red === 0xff0000 && layout.green === 0xff00 && layout.blue === 0xff
  const [red, green, blue] = [channel(layout.red), channel(layout.green), channel(layout.blue)]
  const level = (value: number, part: ReturnType<typeof channel>) => Math.round((((value & part.mask) >>> part.shift) * 255) / part.max)
  for (let row = 0; row < height; row++) {
    const from = row * stride
    const to = ((top + row) * outWidth + left) * 4
    if (plain) {
      data.copy(out, to, from, from + width * 4)
      continue
    }
    for (let column = 0; column < width; column++) {
      const at = from + column * bytes
      let value = 0
      if (layout.msbFirst) for (let index = 0; index < bytes; index++) value = value * 256 + data[at + index]!
      else for (let index = bytes - 1; index >= 0; index--) value = value * 256 + data[at + index]!
      const pixel = to + column * 4
      out[pixel] = level(value, blue)
      out[pixel + 1] = level(value, green)
      out[pixel + 2] = level(value, red)
    }
  }
  return true
}

/** The part of a window inside the screen, in the window's own coordinates: X won't read past the screen's edge. */
export function visiblePart(origin: { x: number; y: number }, size: { width: number; height: number }, screen: { width: number; height: number }) {
  const left = Math.max(0, -origin.x)
  const top = Math.max(0, -origin.y)
  const right = Math.min(size.width, screen.width - origin.x)
  const bottom = Math.min(size.height, screen.height - origin.y)
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

/** A window id as a number, only if it plainly is one. */
export const windowNumber = (id: string): number | null => (/^\d{1,10}$/.test(id) && Number(id) > 0 && Number(id) <= 0xffffffff ? Number(id) : null)

// ———————————————————————————— The connection ————————————————————————————

/** An error the X server sent back for a request. */
export class XError extends Error {
  constructor(readonly code: number) {
    super(`The X display refused a request (error ${code}).`)
  }
}

/** Replies larger than this end the connection: no window's pixels come near it in one strip. */
const MAX_MESSAGE = 64 * 1024 * 1024

interface Waiter {
  resolve: (reply: Buffer) => void
  reject: (error: Error) => void
}

/** A connection to the X server. Requests go out in order, and each reply or error comes back to whoever asked. */
export class XConnection {
  private incoming: Buffer[] = []
  private incomingSize = 0
  private sequence = 0
  private readonly waiting = new Map<number, Waiter>()
  /** Requests sent without waiting that the server refused, kept for a later check. */
  private readonly refused = new Set<number>()
  private readonly listeners = new Set<(event: Buffer) => void>()
  private closed: Error | null = null

  constructor(
    private readonly socket: Socket,
    readonly setup: XSetup,
    readonly screen: XScreen
  ) {
    socket.on('data', (chunk: Buffer) => this.receive(chunk))
    socket.on('error', (error) => this.fail(error))
    socket.on('close', () => this.fail(new Error('The X display closed the connection.')))
  }

  /** Sends a request that has a reply, and waits for it, or for the error the server sends instead. */
  ask(message: Buffer, timeout = 8000): Promise<Buffer> {
    if (this.closed) return Promise.reject(this.closed)
    const sequence = this.send(message)
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('The X display took too long to answer.')), timeout)
      this.waiting.set(sequence, {
        resolve: (reply) => (clearTimeout(timer), resolve(reply)),
        reject: (error) => (clearTimeout(timer), reject(error))
      })
    })
  }

  /** Sends a request without waiting; its sequence number, to look up with wasRefused once a later reply is in. */
  send(message: Buffer): number {
    this.sequence = (this.sequence + 1) & 0xffff
    if (!this.closed) this.socket.write(message)
    return this.sequence
  }

  wasRefused(sequence: number): boolean {
    return this.refused.has(sequence)
  }

  onEvent(listener: (event: Buffer) => void): void {
    this.listeners.add(listener)
  }

  isClosed(): boolean {
    return !!this.closed
  }

  close(): void {
    this.fail(new Error('Closed.'))
  }

  private fail(error: Error): void {
    if (this.closed) return
    this.closed = error
    for (const waiter of this.waiting.values()) waiter.reject(error)
    this.waiting.clear()
    this.listeners.clear()
    this.incoming = []
    this.incomingSize = 0
    this.socket.destroy()
  }

  private head(): Buffer {
    if (this.incoming[0]!.length < 32) this.incoming = [Buffer.concat(this.incoming, this.incomingSize)]
    return this.incoming[0]!
  }

  private take(length: number): Buffer {
    const whole = this.incoming.length === 1 ? this.incoming[0]! : Buffer.concat(this.incoming, this.incomingSize)
    const rest = whole.subarray(length)
    this.incoming = rest.length ? [rest] : []
    this.incomingSize = rest.length
    return whole.subarray(0, length)
  }

  private receive(chunk: Buffer): void {
    if (this.closed) return
    this.incoming.push(chunk)
    this.incomingSize += chunk.length
    while (this.incomingSize >= 32) {
      const head = this.head()
      const kind = head[0]! & 0x7f
      // Replies and generic events say how much follows their first 32 bytes; errors and other events are 32 bytes.
      const length = head[0] === 1 || kind === 35 ? 32 + head.readUInt32LE(4) * 4 : 32
      if (length > MAX_MESSAGE) return this.fail(new Error('The X display sent more than expected.'))
      if (this.incomingSize < length) return
      const message = this.take(length)
      const sequence = message.readUInt16LE(2)
      if (message[0] === 0 || message[0] === 1) {
        const waiter = this.waiting.get(sequence)
        this.waiting.delete(sequence)
        if (message[0] === 1) waiter?.resolve(message)
        else if (waiter) waiter.reject(new XError(message[1]!))
        else this.refused.add(sequence)
        continue
      }
      for (const listener of this.listeners) listener(message)
    }
  }
}

const open = (target: NetConnectOpts, timeout: number) =>
  new Promise<Socket | null>((resolve) => {
    const socket = connect(target)
    const timer = setTimeout(() => (socket.destroy(), resolve(null)), timeout)
    socket.once('connect', () => (clearTimeout(timer), resolve(socket)))
    socket.once('error', () => (clearTimeout(timer), socket.destroy(), resolve(null)))
  })

/** Sends the setup and reads the whole answer. */
const handshake = (socket: Socket, cookie: Buffer | null, timeout: number) =>
  new Promise<XSetup | null>((resolve) => {
    let got = Buffer.alloc(0)
    const done = (setup: XSetup | null) => {
      clearTimeout(timer)
      socket.removeListener('data', onData)
      socket.removeListener('close', onClose)
      resolve(setup)
    }
    const onData = (chunk: Buffer) => {
      got = Buffer.concat([got, chunk])
      if (got.length < 8 || got.length < setupLength(got)) return
      const setup = parseSetup(got.subarray(0, setupLength(got)))
      done('refused' in setup ? null : setup)
    }
    const onClose = () => done(null)
    const timer = setTimeout(() => done(null), timeout)
    socket.on('data', onData)
    socket.once('close', onClose)
    socket.write(setupRequest(cookie))
  })

/** Where to reach a display: its socket file, then the same name in Linux's abstract namespace (as XWayland also listens). */
export function displayTargets(display: XDisplay): NetConnectOpts[] {
  if (display.host) return [{ host: '127.0.0.1', port: 6000 + display.display }]
  const path = `/tmp/.X11-unix/X${display.display}`
  return [{ path }, ...(process.platform === 'linux' ? [{ path: `\0${path}` }] : [])]
}

/**
 * Connects to the X display in DISPLAY, with the key for it in XAUTHORITY (or ~/.Xauthority), and
 * then without one, as a server may let in this person's own programs by who they are. Null when
 * there's no display here to reach.
 */
export async function openDisplay(env: NodeJS.ProcessEnv = process.env, timeout = 4000): Promise<XConnection | null> {
  const display = parseDisplay(env.DISPLAY)
  if (!display) return null
  const file = await readFile(env.XAUTHORITY || join(homedir(), '.Xauthority')).catch(() => Buffer.alloc(0))
  const cookie = pickCookie(parseXauthority(file), display.display)
  for (const target of displayTargets(display)) {
    for (const key of cookie ? [cookie, null] : [null]) {
      const socket = await open(target, timeout)
      if (!socket) break
      const setup = await handshake(socket, key, timeout)
      if (!setup) {
        socket.destroy()
        continue
      }
      return new XConnection(socket, setup, setup.screens[display.screen] ?? setup.screens[0]!)
    }
  }
  return null
}

// ———————————————————————————— What the drivers use ————————————————————————————

/** A window's pixels: four bytes each, blue, green, red, alpha, rows from the top. */
export interface WindowBitmap {
  width: number
  height: number
  bgra: Buffer
}

/** At most this many bytes of pixels in one reply, so a large window comes in strips. */
const STRIP_BYTES = 4 * 1024 * 1024
/** An 8K screen's worth (about 130 MB of pixels): a window larger than that isn't read. */
const MAX_PIXELS = 7680 * 4320

/**
 * A picture of one window, from the X server: its own pixels (on XWayland, and wherever windows
 * are composited, even where another window covers it), with any part past the screen's edge
 * left black. Null when the window or the display can't be read.
 */
export async function captureWindow(windowId: string, env: NodeJS.ProcessEnv = process.env, signal?: AbortSignal): Promise<WindowBitmap | null> {
  const id = windowNumber(windowId)
  if (id === null || signal?.aborted) return null
  const x = await openDisplay(env)
  if (!x) return null
  const stop = () => x.close()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    const geometry = parseGeometry(await x.ask(getGeometry(id)))
    if (geometry.width < 2 || geometry.height < 2 || geometry.width * geometry.height > MAX_PIXELS) return null
    const origin = parseTranslate(await x.ask(translateCoordinates(id, geometry.root)))
    const screen = x.setup.screens.find((candidate) => candidate.root === geometry.root) ?? x.screen
    const part = visiblePart(origin, geometry, screen)
    const format = x.setup.formats.find((candidate) => candidate.depth === geometry.depth)
    if (!part || !format) return null
    const bgra = Buffer.alloc(geometry.width * geometry.height * 4)
    const rows = Math.max(1, Math.floor(STRIP_BYTES / rowBytes(part.width, format)))
    for (let top = part.y; top < part.y + part.height; top += rows) {
      const height = Math.min(rows, part.y + part.height - top)
      const image = parseImage(await x.ask(getImage(id, part.x, top, part.width, height), 15_000))
      const layout = pixelLayout(x.setup, image.depth, image.visual)
      if (!layout || !writeBgra(image.data, part.width, height, layout, bgra, geometry.width, part.x, top)) return null
    }
    // Every pixel opaque: a window with an alpha channel (shadows, rounded corners) would otherwise be see-through.
    for (let at = 3; at < bgra.length; at += 4) bgra[at] = 255
    return { width: geometry.width, height: geometry.height, bgra }
  } catch {
    return null
  } finally {
    signal?.removeEventListener('abort', stop)
    x.close()
  }
}

/**
 * The process behind each window, as the X server knows it from the window's connection, by
 * window id. Unlike _NET_WM_PID, an app can't claim another's, and for an app in a sandbox it's
 * the process id here, not inside the sandbox. A window the server can't say about gets 0. Null
 * when the server can't say about any (no X-Resource 1.2, or no display).
 */
export async function windowPids(windowIds: string[], env: NodeJS.ProcessEnv = process.env): Promise<Map<string, number> | null> {
  const ids = windowIds.map(windowNumber).filter((id): id is number => id !== null)
  if (!ids.length) return new Map()
  const x = await openDisplay(env)
  if (!x) return null
  try {
    const opcode = parseExtension(await x.ask(queryExtension('X-Resource')))
    if (opcode === null || !xresHasPids(await x.ask(xresVersion(opcode)))) return null
    // One question per client, not per window: many windows share one.
    const clients = [...new Set(ids.map((id) => clientOf(id, x.setup.idMask)))]
    const pids = parseClientPids(await x.ask(xresClientPids(opcode, clients)))
    return new Map(windowIds.map((id) => [id, pids.get(clientOf(windowNumber(id) ?? 0, x.setup.idMask)) ?? 0]))
  } catch {
    return null
  } finally {
    x.close()
  }
}

const KEYSYM = { altLeft: 0xffe9, altRight: 0xffea, numLock: 0xff7f }
const SHIFT = 1
const LOCK = 2
const CONTROL = 4
const KEY_PRESS = 2

/** A key combination as X names it: a keysym (lower case for a letter) and its modifiers. */
export interface XKeyCombo {
  keysym: number
  control?: boolean
  shift?: boolean
  alt?: boolean
}

/**
 * Listens for a key combination anywhere on the X display, whichever X window has the keyboard
 * (on Wayland, an app on XWayland: Electron's own global shortcuts don't reach there). Caps Lock
 * and Num Lock don't get in the way. Null when it can't: no display, or another program already
 * has the combination.
 */
export async function listenForKey(combo: XKeyCombo, pressed: () => void, env: NodeJS.ProcessEnv = process.env): Promise<{ release: () => void } | null> {
  const x = await openDisplay(env)
  if (!x) return null
  try {
    const { minKeycode, maxKeycode } = x.setup
    const keys = await x.ask(getKeyboardMapping(minKeycode, maxKeycode - minKeycode + 1))
    const modifiers = await x.ask(getModifierMapping())
    const keycode = keycodesFor(keys, minKeycode, combo.keysym)[0]
    const alt = combo.alt ? modifierFor(modifiers, [...keycodesFor(keys, minKeycode, KEYSYM.altLeft), ...keycodesFor(keys, minKeycode, KEYSYM.altRight)]) : 0
    const numLock = modifierFor(modifiers, keycodesFor(keys, minKeycode, KEYSYM.numLock))
    if (!keycode || (combo.alt && !alt)) throw new Error('No such key here.')
    const wanted = (combo.control ? CONTROL : 0) | (combo.shift ? SHIFT : 0) | alt
    const locks = LOCK | numLock
    const sent = [...new Set([0, LOCK, numLock, locks])].map((extra) => x.send(grabKeyRequest(x.screen.root, wanted | extra, keycode)))
    await x.ask(getInputFocus())
    if (x.wasRefused(sent[0]!)) throw new Error('Another program has that key.')
    x.onEvent((event) => {
      if ((event[0]! & 0x7f) === KEY_PRESS && event[1] === keycode && (event.readUInt16LE(28) & ~locks) === wanted) pressed()
    })
    // Closing the connection lets go of the key.
    return { release: () => x.close() }
  } catch {
    x.close()
    return null
  }
}
