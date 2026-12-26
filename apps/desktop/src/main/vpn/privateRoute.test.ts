import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HOLD_RULE, isRoutePath, RouteReader, RouteWriter } from './privateRoute'

const OFF = { available: true, enabled: false, connecting: false, name: 'Sydney', error: null }
const state = { rules: null as string | null, vpn: { ...OFF } }
const writers: RouteWriter[] = []
const readers: RouteReader[] = []
const writer = () => {
  const made = new RouteWriter(() => state)
  writers.push(made)
  return made
}
const reader = (path: string | null, onChange = () => undefined) => {
  const made = new RouteReader(path, onChange)
  readers.push(made)
  return made
}
const turn = (rules: string | null) => Object.assign(state, { rules, vpn: { ...OFF, enabled: rules !== null } })

afterEach(() => {
  readers.splice(0).forEach((one) => one.dispose())
  writers.splice(0).forEach((one) => one.dispose())
  turn(null)
})

describe('a private window follows the main window’s VPN', () => {
  it('from the start, and each time it changes', async () => {
    turn('socks5://127.0.0.1:5000')
    const main = writer()
    const changed = vi.fn()
    const follower = reader(main.path(), changed)
    expect(follower.rules()).toBe('socks5://127.0.0.1:5000')
    expect(follower.vpn()).toEqual({ state: 'on', name: 'Sydney', error: null })
    turn('socks5://127.0.0.1:6000')
    main.publish()
    await vi.waitFor(() => expect(follower.rules()).toBe('socks5://127.0.0.1:6000'), 3000)
    turn(null)
    main.publish()
    await vi.waitFor(() => expect(follower.rules()).toBeNull(), 3000)
    expect(follower.vpn()?.state).toBe('off')
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('and waits rather than going round it once the main window has gone', async () => {
    turn('socks5://127.0.0.1:5000')
    const main = writer()
    const follower = reader(main.path())
    main.dispose()
    await vi.waitFor(() => expect(follower.vpn()?.state).toBe('lost'), 3000)
    expect(follower.rules()).toBe(HOLD_RULE)
    // Until the person says otherwise.
    follower.leave()
    expect(follower.rules()).toBeNull()
    expect(follower.vpn()).toBeNull()
  })

  it('knows of a main window that crashed, which leaves its file behind', async () => {
    const path = writer().path()
    const gone = spawn(process.execPath, ['-e', ''])
    await new Promise((done) => gone.once('exit', done))
    writeFileSync(path, JSON.stringify({ pid: gone.pid, rules: 'socks5://127.0.0.1:5000', vpn: { ...OFF, enabled: true } }))
    const follower = reader(path)
    expect(follower.rules()).toBe(HOLD_RULE)
    expect(follower.vpn()?.state).toBe('lost')
  })

  it('goes on as it was when the main window closes with its VPN off', async () => {
    const main = writer()
    const follower = reader(main.path())
    main.dispose()
    await vi.waitFor(() => expect(follower.vpn()).toBeNull(), 3000)
    expect(follower.rules()).toBeNull()
  })

  it('has none to follow without a VPN, or without a main window', () => {
    Object.assign(state, { vpn: { ...OFF, available: false } })
    expect(reader(writer().path()).vpn()).toBeNull()
    expect(reader(null).rules()).toBeNull()
  })
})

it('writes nothing before a private window needs it, and only for this account', () => {
  const main = writer()
  main.publish()
  const path = main.path()
  expect(isRoutePath(path)).toBe(true)
  expect(isRoutePath('/etc/passwd')).toBe(false)
  expect(isRoutePath(`${dirname(path)}/../route.json`)).toBe(false)
  expect(JSON.parse(readFileSync(path, 'utf8')).pid).toBe(process.pid)
  main.dispose()
  expect(existsSync(dirname(path))).toBe(false)
})
