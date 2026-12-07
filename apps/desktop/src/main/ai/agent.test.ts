import { getEventListeners } from 'node:events'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))

import { ACT, Agent } from './agent'

describe('agent mode', () => {
  it('takes each approval’s listener off the run’s signal once it is answered', async () => {
    const snapshot = { title: 'Shop', url: 'https://shop.example/', text: 'Welcome', elements: [] }
    const contents = {
      isDestroyed: () => false,
      getURL: () => 'https://shop.example/',
      loadURL: async () => undefined,
      executeJavaScriptInIsolatedWorld: async () => snapshot
    }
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

  it('carries on when an entry fails in the page, rather than ending the whole run', async () => {
    const snapshot = { title: 'Shop', url: 'https://shop.example/', text: 'Pick a size', elements: [{ ref: 1, tag: 'input', type: 'file', name: 'Photo', sensitive: false }] }
    const contents = {
      isDestroyed: () => false,
      getURL: () => 'https://shop.example/',
      loadURL: async () => undefined,
      // The snapshot reads the page; the entry itself throws there, as a file field does when given text.
      executeJavaScriptInIsolatedWorld: async (_world: number, scripts: { code: string }[]) => {
        if (scripts[0]?.code.includes('__scbElements = elements')) return snapshot
        throw new Error('Failed to set the value property: This input element accepts a filename')
      }
    }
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
      value = 'xs'
      options = [{ text: 'Small', value: 's' }, { text: 'Large ', value: 'l' }]
    }
    const select = new HTMLSelectElement()
    const window = { __scbElements: [select] }
    const done = runInNewContext(ACT({ action: 'type', ref: 1, text: 'large', reason: '' }), { window, HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, Event: class { constructor(readonly type: string) {} } })
    expect(done).toBe(true)
    expect(select.value).toBe('l')
    expect(select.fired).toEqual(['input', 'change'])
  })
})
