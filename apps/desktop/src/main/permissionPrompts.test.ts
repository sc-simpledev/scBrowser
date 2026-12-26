import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import type { PermissionPrompt } from '@scbrowser/shared'
import { HttpAuthService, type AuthPrompt } from './passwords/httpAuth'
import { PermissionService } from './permissions'

/** A page's WebContents, as far as questions about it go: it navigates and goes away. */
const page = () => new EventEmitter() as EventEmitter & { id: number }
const listening = (contents: EventEmitter) => contents.listenerCount('did-navigate') + contents.listenerCount('destroyed')

function permissions(tabIdFor: (contents: unknown) => number | null = () => 1, inPanel?: (contents: unknown) => boolean) {
  const saved = new Map<string, boolean>()
  const shown: (PermissionPrompt | null)[] = []
  const service = new PermissionService(
    {
      get: (origin: string, permission: string) => saved.get(`${origin} ${permission}`) ?? null,
      set: (origin: string, permission: string, allow: boolean) => void saved.set(`${origin} ${permission}`, allow),
      list: () => []
    } as never,
    { tabIdFor, windows: () => [{ activeTabId: 1, inPanel, show: (prompt) => void shown.push(prompt) }], onExternal: () => undefined }
  )
  let handler: (contents: unknown, permission: string, respond: (allow: boolean) => void, details: object) => void = () => undefined
  service.attach({ setPermissionRequestHandler: (h: typeof handler) => (handler = h), setPermissionCheckHandler: () => undefined } as never)
  const ask = (contents: EventEmitter) => {
    const answers: boolean[] = []
    handler(contents, 'geolocation', (allow) => answers.push(allow), { requestingUrl: 'https://maps.example/where' })
    return answers
  }
  return { service, saved, shown, ask }
}

describe('permission prompts', () => {
  it('go away when the page navigates, refused without remembering, and stop listening', () => {
    const { saved, shown, ask } = permissions()
    const contents = page()
    const answers = ask(contents)
    expect(shown.at(-1)?.permissions).toEqual(['location'])
    contents.emit('did-navigate')
    expect(shown.at(-1)).toBeNull()
    expect(answers).toEqual([false])
    expect(saved.size).toBe(0)
    expect(listening(contents)).toBe(0)
  })

  it('stop listening to the page once answered', () => {
    const { service, saved, shown, ask } = permissions()
    const contents = page()
    const answers = ask(contents)
    service.decide(shown.at(-1)!.requestId, true)
    expect(answers).toEqual([true])
    expect(saved.get('https://maps.example location')).toBe(true)
    expect(listening(contents)).toBe(0)
    // A later navigation answers nothing a second time.
    contents.emit('did-navigate')
    expect(answers).toEqual([true])
  })
})

describe('permission prompts asked more than once', () => {
  it('are all answered by the first answer, in every tab of the site', () => {
    const contents = page()
    const elsewhere = page()
    const { service, shown, ask } = permissions((one) => (one === contents ? 1 : 2))
    const answers = [ask(contents), ask(contents), ask(elsewhere)]
    service.decide(shown.at(-1)!.requestId, false)
    expect(answers).toEqual([[false], [false], [false]])
    expect(shown.at(-1)).toBeNull()
    expect([listening(contents), listening(elsewhere)]).toEqual([0, 0])
  })
})

describe('permission prompts from the side panel', () => {
  it('show while the site is in the panel, as it has no tab to wait for', () => {
    const contents = page()
    let open = true
    const { service, shown, ask } = permissions(() => null, (one) => open && one === contents)
    const answers = ask(contents)
    expect(shown.at(-1)?.origin).toBe('https://maps.example')
    // The panel is closed, with the site kept loaded, and opened again.
    open = false
    service.refresh()
    expect(shown.at(-1)).toBeNull()
    open = true
    service.refresh()
    service.decide(shown.at(-1)!.requestId, true)
    expect(answers).toEqual([true])
  })
})

describe('sign-in prompts', () => {
  function auth() {
    const shown: (AuthPrompt | null)[] = []
    const service = new HttpAuthService({ tabIdFor: () => 1, activeTabId: () => 1, onPromptChanged: (prompt) => void shown.push(prompt) })
    const ask = (contents: EventEmitter, realm = 'Staff') => {
      const answers: (string | undefined)[][] = []
      service.ask(contents as never, { url: 'https://private.example/' } as never, { isProxy: false, host: 'private.example', port: 443, realm, scheme: 'basic' }, (...login) => void answers.push(login))
      return answers
    }
    return { service, shown, ask }
  }

  it('ask once for everything a page asks of the same place, and apart for another place or page', () => {
    const { service, shown, ask } = auth()
    const [contents, another] = [page(), page()]
    const [one, two, payroll, elsewhere] = [ask(contents), ask(contents), ask(contents, 'Payroll'), ask(another)]
    service.answer(shown.at(-1)!.requestId, { username: 'a', password: 'b' })
    expect([one, two, payroll, elsewhere]).toEqual([[['a', 'b']], [['a', 'b']], [], []])
    expect(shown.at(-1)?.realm).toBe('Payroll')
    service.answer(shown.at(-1)!.requestId, null)
    expect(payroll).toEqual([[]])
    expect(shown.at(-1)?.realm).toBe('Staff')
  })

  it("don't leave listeners on the page however they end", () => {
    const { service, shown, ask } = auth()
    const contents = page()
    for (let i = 0; i < 12; i++) {
      ask(contents)
      service.answer(shown.at(-1)!.requestId, { username: 'a', password: 'b' })
    }
    expect(listening(contents)).toBe(0)
    ask(contents)
    contents.emit('did-navigate')
    expect(shown.at(-1)).toBeNull()
    expect(listening(contents)).toBe(0)
    ask(contents)
    contents.emit('destroyed')
    expect(listening(contents)).toBe(0)
  })
})
