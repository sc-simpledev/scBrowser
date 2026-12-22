import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { takeOut } from './takeOut'

function setup({ gone = false } = {}) {
  const said: string[] = []
  const contents = Object.assign(new EventEmitter(), { isDestroyed: () => gone })
  const view = { webContents: contents as unknown, setVisible: (visible: boolean) => said.push(visible ? 'shown' : 'hidden') }
  const window = { isDestroyed: vi.fn(() => false), contentView: { removeChildView: (one: unknown) => said.push(one === view ? 'out' : 'another') } }
  return { said, contents, view, window, take: () => takeOut(window as never, view as never) }
}
const later = () => new Promise((done) => setImmediate(done))

// Taken out first, a page with the keyboard that was still loading crashed the browser as it was destroyed.
it('hides a page at once, and takes it out only once it has gone', async () => {
  const { said, contents, take } = setup()
  take()
  await later()
  expect(said).toEqual(['hidden'])
  contents.emit('destroyed')
  // Not while it's still being destroyed.
  expect(said).toEqual(['hidden'])
  await later()
  expect(said).toEqual(['hidden', 'out'])
})

it('takes out a page that has gone already, or never was', () => {
  const gone = setup({ gone: true })
  gone.take()
  expect(gone.said).toEqual(['out'])
  const none = setup()
  none.view.webContents = undefined
  none.take()
  expect(none.said).toEqual(['out'])
})

it('leaves a window that closed meanwhile alone', async () => {
  const { said, contents, window, take } = setup()
  take()
  window.isDestroyed.mockReturnValue(true)
  contents.emit('destroyed')
  await later()
  expect(said).toEqual(['hidden'])
})
