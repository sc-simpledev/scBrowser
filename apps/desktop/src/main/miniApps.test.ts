import { describe, expect, it, vi } from 'vitest'
import type { KeyValueRepo } from './storage/kv'

vi.mock('electron', () => ({ BrowserWindow: class {}, session: {}, dialog: {}, nativeTheme: {} }))
const { MiniApps } = await import('./miniApps')

const apps = () => {
  const values = new Map<string, unknown>()
  return new MiniApps({ get: (key: string) => values.get(key), set: (key: string, value: unknown) => void values.set(key, value) } as unknown as KeyValueRepo)
}
const page = (title: string, body = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`

describe('pages kept as apps', () => {
  it('go by their title when the file is only index.html, so a second one doesn’t replace the first', () => {
    const kept = apps()
    const timer = kept.keep('index.html', page('Pomodoro &amp; breaks'))
    kept.keep('index.html', page('Shopping list'))
    expect(kept.list().map((app) => app.name)).toEqual(['Shopping list', 'Pomodoro & breaks'])
    // A new version of the same one still takes its place, with what it saved.
    const next = kept.keep('index.html', page('Pomodoro &amp; breaks', 'New'))
    expect(next.id).toBe(timer.id)
    expect(kept.list()).toHaveLength(2)
  })

  it('keep the name of a file that has one, and the file’s when the page has no title', () => {
    const kept = apps()
    expect(kept.keep('budget.html', page('Something else')).name).toBe('budget')
    expect(kept.keep('index.html', '<p>Hi</p>').name).toBe('index')
  })
})
