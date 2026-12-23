import { getEventListeners } from 'node:events'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))

import { Agent, FOCUS, observe } from './agent'

/** A tab's page as the agent reaches it: the snapshot, then answers to each script by what it does. */
const pageWith = (snapshot: unknown, extra: Record<string, unknown> = {}) => ({
  isDestroyed: () => false,
  getURL: () => 'https://shop.example/',
  getTitle: () => 'Shop',
  isLoading: () => false,
  getZoomFactor: () => 1,
  sendInputEvent: vi.fn(),
  insertText: vi.fn(async () => undefined),
  loadURL: async () => undefined,
  executeJavaScriptInIsolatedWorld: async (_world: number, scripts: { code: string }[]) => {
    const code = scripts[0]?.code ?? ''
    if (code.includes('__scbElements = elements')) return snapshot
    if (code.includes("inline: 'center'")) return { ok: true, x: 40, y: 20 }
    if (code.includes('window.__scbField = field')) return 'ready'
    return true
  },
  ...extra
})

describe('agent mode', () => {
  it('takes each approval’s listener off the run’s signal once it is answered', async () => {
    const snapshot = { title: 'Shop', url: 'https://shop.example/', text: 'Welcome', elements: [] }
    const contents = pageWith(snapshot)
    const replies = [
      '{"action":"navigate","url":"https://shop.example/a","reason":"look"}',
      '{"action":"navigate","url":"https://shop.example/b","reason":"look"}',
      '{"action":"done","summary":"Finished."}'
    ]
    const agent = new Agent({ chat: async () => replies.shift()!, isSiteOff: () => false })
    const run = new AbortController()
    const events: { type: string; approvalId?: string }[] = []
    await agent.run(
      's',
      'Find the sale',
      contents as never,
      (event) => {
        events.push(event)
        if (event.type === 'approval') setTimeout(() => agent.answer(event.approvalId!, true), 1)
      },
      run.signal
    )
    expect(events.filter((event) => event.type === 'approval')).toHaveLength(2)
    expect(getEventListeners(run.signal, 'abort')).toHaveLength(0)
  })

  it('in Auto, clicks and moves on its own, but still asks before buying, and never fills a private field', async () => {
    const elements = [
      { ref: 1, tag: 'button', name: 'Next page', sensitive: false },
      { ref: 2, tag: 'button', name: 'Buy now', sensitive: false },
      { ref: 3, tag: 'input', type: 'password', name: 'Password', sensitive: true }
    ]
    const snapshot = { title: 'Shop', url: 'https://shop.example/', text: 'Items', elements }
    const contents = pageWith(snapshot)
    const replies = [
      '{"action":"click","ref":1,"reason":"see more"}',
      '{"action":"navigate","url":"https://other.example/","reason":"compare"}',
      '{"action":"type","ref":3,"text":"hunter2","reason":"sign in"}',
      '{"action":"click","ref":2,"reason":"get it"}',
      '{"action":"done","summary":"Done."}'
    ]
    const agent = new Agent({ chat: async () => replies.shift()!, isSiteOff: () => false })
    const events: { type: string; approvalId?: string; text?: string }[] = []
    await agent.run('s', 'Look around the shop', contents as never, (event) => {
      events.push(event)
      if (event.type === 'approval') setTimeout(() => agent.answer(event.approvalId!, false), 1)
    }, new AbortController().signal, { auto: true })
    const asked = events.filter((event) => event.type === 'approval').map((event) => event.text)
    expect(asked).toEqual(['Click "Buy now"'])
    const steps = events.filter((event) => event.type === 'step').map((event) => event.text)
    expect(steps).toEqual(['Click "Next page"', 'Went to https://other.example/', 'Skipped private field "Password"'])
  })

  it('carries on when an entry fails in the page, rather than ending the whole run', async () => {
    const snapshot = { title: 'Shop', url: 'https://shop.example/', text: 'Pick a size', elements: [{ ref: 1, tag: 'input', type: 'file', name: 'Photo', sensitive: false }] }
    const contents = pageWith(snapshot, {
      // The snapshot reads the page; the entry itself throws there, as a file field does when given text.
      executeJavaScriptInIsolatedWorld: async (_world: number, scripts: { code: string }[]) => {
        if (scripts[0]?.code.includes('__scbElements = elements')) return snapshot
        throw new Error('Failed to set the value property: This input element accepts a filename')
      }
    })
    const replies = ['{"action":"type","ref":1,"text":"me.png","reason":"attach"}', '{"action":"done","summary":"Couldn’t attach it."}']
    const seen: string[] = []
    const agent = new Agent({ chat: async (messages) => (seen.push(messages.at(-1)!.content), replies.shift()!), isSiteOff: () => false })
    const events: { type: string; approvalId?: string; text?: string }[] = []
    await agent.run('s', 'Attach my photo', contents as never, (event) => {
      events.push(event)
      if (event.type === 'approval') setTimeout(() => agent.answer(event.approvalId!, true), 1)
    }, new AbortController().signal)
    expect(seen.at(-1)).toContain("That didn't work")
    expect(events.at(-1)).toMatchObject({ type: 'text', text: 'Couldn’t attach it.' })
  })

  it('picks a choice in a list by its label when asked to type it', () => {
    class Element {
      isConnected = true
      fired: string[] = []
      scrollIntoView() {}
      dispatchEvent(event: { type: string }) {
        this.fired.push(event.type)
      }
    }
    class HTMLInputElement extends Element {}
    class HTMLTextAreaElement extends Element {}
    // Like the real one: its value setter refuses anything that isn't an input.
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      set(this: unknown) {
        if (!(this instanceof HTMLInputElement)) throw new TypeError('Illegal invocation')
      }
    })
    class HTMLSelectElement extends Element {
      tagName = 'SELECT'
      value = 'xs'
      options = [{ text: 'Small', value: 's' }, { text: 'Large ', value: 'l' }]
    }
    const select = new HTMLSelectElement()
    const window = { __scbElements: [select] }
    const done = runInNewContext(FOCUS(1, 'large'), { window, HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, Event: class { constructor(readonly type: string) {} } })
    expect(done).toBe('picked')
    expect(select.value).toBe('l')
    expect(select.fired).toEqual(['input', 'change'])
  })
  const run = async (contents: ReturnType<typeof pageWith>, replies: string[], seen: string[] = []) => {
    const agent = new Agent({ chat: async (messages) => (seen.push(messages.at(-1)!.content), replies.shift() ?? '{"action":"done","summary":"Done."}'), isSiteOff: () => false })
    const events: { type: string; approvalId?: string; text?: string }[] = []
    await agent.run('s', 'Do it', contents as never, (event) => {
      events.push(event)
      if (event.type === 'approval') setTimeout(() => agent.answer(event.approvalId!, true), 1)
    }, new AbortController().signal)
    return events
  }
  const button = { title: 'Shop', url: 'https://shop.example/', text: 'Items', elements: [{ ref: 1, tag: 'div', type: '', role: 'clickable', name: 'Open menu', state: [], sensitive: false }] }

  it('clicks with the real mouse, where the element is on screen, at the page’s zoom', async () => {
    const contents = pageWith(button, { getZoomFactor: () => 1.5 })
    const events = await run(contents, ['{"action":"click","ref":1,"reason":"open it"}'])
    const sent = contents.sendInputEvent.mock.calls.map(([event]) => event)
    expect(sent.map((event) => event.type)).toEqual(['mouseMove', 'mouseDown', 'mouseUp'])
    expect(sent[1]).toMatchObject({ x: 60, y: 30, button: 'left', clickCount: 1 })
    expect(events.filter((event) => event.type === 'step').map((event) => event.text)).toEqual(['Click "Open menu"'])
  })

  it('says what covers an element rather than clicking blind', async () => {
    const seen: string[] = []
    const contents = pageWith(button, {
      executeJavaScriptInIsolatedWorld: async (_world: number, scripts: { code: string }[]) => {
        const code = scripts[0]?.code ?? ''
        if (code.includes('__scbElements = elements')) return button
        if (code.includes("inline: 'center'")) return { ok: true, x: 40, y: 20, covered: 'Accept cookies' }
        return true
      }
    })
    await run(contents, ['{"action":"click","ref":1,"reason":"open it"}'], seen)
    expect(contents.sendInputEvent.mock.calls.some(([event]) => event.type === 'mouseDown')).toBe(false)
    expect(seen.at(-1)).toContain('Something is covering it: "Accept cookies"')
  })

  it('makes the click in the page when the real one never arrived, as for a tab out of sight', async () => {
    const scripts: string[] = []
    const contents = pageWith(button, {
      executeJavaScriptInIsolatedWorld: async (_world: number, sent: { code: string }[]) => {
        const code = sent[0]?.code ?? ''
        scripts.push(code)
        if (code.includes('__scbElements = elements')) return button
        if (code.includes("inline: 'center'")) return { ok: true, x: 40, y: 20 }
        if (code.includes('__scbHit === true')) return false
        return true
      }
    })
    const events = await run(contents, ['{"action":"click","ref":1,"reason":"open it"}'])
    expect(scripts.some((code) => code.includes("'pointerdown'") && code.includes('element.click()'))).toBe(true)
    expect(events.filter((event) => event.type === 'step')).toHaveLength(1)
  })

  it('types as the keyboard does, then presses Enter for a search', async () => {
    const field = { ...button, elements: [{ ref: 1, tag: 'input', type: 'search', role: 'searchbox', name: 'Search', state: ['empty'], sensitive: false }] }
    const contents = pageWith(field)
    const events = await run(contents, ['{"action":"type","ref":1,"text":"maps","submit":true,"reason":"look"}'])
    expect(contents.insertText).toHaveBeenCalledWith('maps')
    const keys = contents.sendInputEvent.mock.calls.map(([event]) => event).filter((event) => event.type !== 'mouseMove')
    expect(keys).toEqual([{ type: 'keyDown', keyCode: 'Return' }, { type: 'char', keyCode: '\r' }, { type: 'keyUp', keyCode: 'Return' }])
    expect(events.find((event) => event.type === 'approval')?.text).toBe('Enter "maps" into "Search" and press Enter')
  })

  it('gives up on a page that never finishes loading, and Stop ends the run meanwhile', async () => {
    const contents = pageWith(button, { loadURL: () => new Promise(() => undefined) })
    const agent = new Agent({ chat: async () => '{"action":"navigate","url":"https://slow.example/","reason":"look"}', isSiteOff: () => false })
    const controller = new AbortController()
    const run = agent.run('s', 'Look', contents as never, (event) => {
      if (event.type === 'approval') setTimeout(() => agent.answer(event.approvalId, true), 1)
    }, controller.signal)
    setTimeout(() => controller.abort(), 50)
    const started = Date.now()
    await run
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('keeps the words of pages it has left, but not their out-of-date elements, so a long run doesn’t grow and grow', async () => {
    const big = { ...button, elements: Array.from({ length: 200 }, (_, index) => ({ ...button.elements[0]!, ref: index + 1, name: `Item number ${index} in the shop, with a long name` })) }
    let last: string[] = []
    let sent = 0
    const replies = Array.from({ length: 8 }, () => '{"action":"hover","ref":1,"reason":"look"}')
    const agent = new Agent({ chat: async (messages) => ((last = messages.map((message) => message.content)), (sent = Math.max(sent, last.join('').length)), replies.shift() ?? '{"action":"done","summary":"Done."}'), isSiteOff: () => false })
    await agent.run('s', 'Find the sale', pageWith(big) as never, () => undefined, new AbortController().signal)
    expect(last[0]).toContain('My goal: Find the sale')
    expect(last[0]).toContain('Text:\nItems')
    expect(last.filter((text) => text.includes('[200] clickable'))).toEqual([last.at(-1)])
    expect(sent).toBeLessThan(observe(big).length * 2)
  })

  it('sends nothing of a page on a site with AI off, not even to write the plan', async () => {
    const asked: string[] = []
    const agent = new Agent({ chat: async (messages) => (asked.push(messages[0]!.content), 'Plan.'), isSiteOff: () => true, planFirst: () => true })
    const events: { type: string; text?: string }[] = []
    await agent.run('s', 'Look', pageWith(button) as never, (event) => events.push(event), new AbortController().signal)
    expect(asked).toEqual([])
    expect(events).toEqual([{ streamId: 's', type: 'text', text: 'Stopped: AI is turned off for this site.' }])
  })

  it('asks before pressing a key, and stops after three replies that aren’t steps', async () => {
    const contents = pageWith(button)
    const events = await run(contents, ['{"action":"key","key":"esc","reason":"close it"}', 'hello', 'no', 'still no'])
    expect(events.find((event) => event.type === 'approval')?.text).toBe('Press Escape')
    expect(contents.sendInputEvent.mock.calls[0]?.[0]).toEqual({ type: 'keyDown', keyCode: 'Escape' })
    expect(events.at(-1)).toMatchObject({ type: 'text', text: expect.stringContaining('weren’t steps') })
  })

  it('lists elements by role, name and state, and says when a dialog is open', () => {
    const text = observe({
      title: 'Shop',
      url: 'https://shop.example/',
      text: 'Hi',
      dialog: 'Cookie choices',
      scrolled: 40,
      screens: 3.5,
      elements: [
        { ref: 1, tag: 'input', type: 'checkbox', role: 'checkbox', name: 'Gift wrap', state: ['checked'], inView: false, sensitive: false },
        { ref: 2, tag: 'select', type: 'select-one', role: 'combobox', name: 'Size', value: 'Large', state: [], sensitive: false },
        { ref: 3, tag: 'a', type: '', role: 'link', name: 'Cart', href: '/cart', state: [], sensitive: false }
      ]
    })
    expect(text).toContain('A dialog is open over the page: "Cookie choices"')
    expect(text).toContain('Scrolled 40% down a page 3.5 screens long.')
    expect(text).toContain('[1] checkbox "Gift wrap" (checked, out of view)')
    expect(text).toContain('[2] combobox "Size" = "Large"')
    expect(text).toContain('[3] link "Cart" → /cart')
  })

  // The run in Auto waits for each page to settle, about 3.6 s however fast the computer is.
}, 30_000)
