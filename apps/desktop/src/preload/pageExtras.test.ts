import { beforeAll, describe, expect, it, vi } from 'vitest'

const sent = vi.hoisted(() => [] as unknown[][])
vi.mock('electron', () => ({ ipcRenderer: { send: (...args: unknown[]) => sent.push(args) } }))

// The preload works on the page's global object; this stands in for it with only what gestures touch.
const listeners = new Map<string, ((event: object) => void)[]>()
const element = () => ({ style: {} as Record<string, string>, attachShadow: () => ({ append: () => undefined }), append: () => undefined, remove: () => undefined })
let mouseGestures: (enabled: () => boolean) => void

beforeAll(async () => {
  Object.assign(globalThis, {
    addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
    document: { createElement: element, documentElement: element() }
  })
  ;({ mouseGestures } = await import('./pageExtras'))
  mouseGestures(() => true)
})

const fire = (type: string, event: object) => listeners.get(type)?.forEach((listener) => listener({ preventDefault: () => undefined, stopImmediatePropagation: () => undefined, ...event }))

/** Holds the right button, moves down then right ("close tab"), and lets go. */
function drawClose(trustedMoves: boolean) {
  fire('mousedown', { isTrusted: true, button: 2, clientX: 100, clientY: 100 })
  fire('mousemove', { isTrusted: trustedMoves, buttons: 2, clientX: 100, clientY: 160 })
  fire('mousemove', { isTrusted: trustedMoves, buttons: 2, clientX: 160, clientY: 160 })
  fire('mouseup', { isTrusted: true, button: 2, clientX: 160, clientY: 160 })
}

describe('mouse gestures', () => {
  it('follow the real pointer only, so a page can’t draw a gesture while the button is held', () => {
    sent.length = 0
    drawClose(false)
    expect(sent).toEqual([])
    drawClose(true)
    expect(sent).toEqual([['page:gesture', 'close']])
  })
})
