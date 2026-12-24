import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchPresses } from './presses'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** A page that answers when it's told to. */
function page() {
  const waiting: (() => void)[] = []
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    executeJavaScriptInIsolatedWorld: () => new Promise<void>((resolve) => waiting.push(resolve))
  })
  const pressed = watchPresses(contents as never)
  const press = () => contents.emit('input-event', {}, { type: 'mouseDown' })
  const answer = async () => {
    waiting.splice(0).forEach((resolve) => resolve())
    await vi.advanceTimersByTimeAsync(0)
  }
  return { contents, pressed, press, answer, waiting }
}

it('counts a press for a few seconds, on a page that keeps up', async () => {
  const { contents, pressed, press, answer } = page()
  expect(pressed()).toBe(false)
  contents.emit('input-event', {}, { type: 'mouseMove' })
  expect(pressed()).toBe(false)
  press()
  await vi.advanceTimersByTimeAsync(1100)
  await answer()
  expect(pressed()).toBe(true)
  await vi.advanceTimersByTimeAsync(4000)
  expect(pressed()).toBe(false)
})

it('counts from when a busy page got to it, and not for ever where it never does', async () => {
  const { pressed, press, answer, waiting } = page()
  press()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(pressed()).toBe(true)
  await answer()
  await vi.advanceTimersByTimeAsync(4000)
  expect(pressed()).toBe(true)
  await vi.advanceTimersByTimeAsync(2000)
  expect(pressed()).toBe(false)
  press()
  await vi.advanceTimersByTimeAsync(61_000)
  expect([waiting.length, pressed()]).toEqual([1, false])
})
