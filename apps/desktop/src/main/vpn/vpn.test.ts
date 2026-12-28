import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttp } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { parseVpnLink, readTunToggle } from '@scbrowser/shared'
import { describe, expect, it, vi } from 'vitest'
import { migrate } from '../storage/database'
import { KeyValueRepo } from '../storage/kv'
import { bypassRules, parseBypassList, type VpnMethod, type VpnScope } from '@scbrowser/shared'
import { detectBackends, makeSystemProxy, type SystemProxy } from './systemProxy'
import { firstAnswer, pingHost, VpnService } from './vpn'

function setup(fetchText: (url: string) => Promise<string> = async () => '', route: { scope: VpnScope; method: VpnMethod } = { scope: 'browser', method: 'proxy' }) {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  const kv = new KeyValueRepo(db)
  const proxies: (string | null)[] = []
  const deps = {
    kv,
    vault: { encrypt: async (v: string) => `sealed:${v}`, decrypt: async (v: string) => v.slice('sealed:'.length) },
    corePath: () => '/nowhere/xray',
    route: () => route,
    autoFastest: () => false,
    systemProxy: null as SystemProxy | null,
    tun: null,
    applyProxy: async (rules: string | null) => void proxies.push(rules),
    fetchText,
    probeTarget: { host: 'probe.example', port: 80 },
    onChange: () => undefined
  }
  return { vpn: new VpnService(deps), deps, kv, proxies }
}

const SECRET = 'trojan://hunter2@t.example:443#Node'

describe('VpnService', () => {
  it('keeps links out of what the interface sees, and encrypted on disk', async () => {
    const { vpn, kv, deps } = setup()
    await vpn.add(SECRET, null)
    expect(JSON.stringify(vpn.state())).not.toContain('hunter2')
    expect(String(kv.get('vpn:store'))).toMatch(/^sealed:/)
    const reopened = new VpnService(deps)
    await reopened.ready
    expect(reopened.state().connections).toHaveLength(1)
  })

  it('counts duplicates once and reports unusable links', async () => {
    const { vpn } = setup()
    expect(await vpn.add(`${SECRET}\n${SECRET}\nhysteria2://x@y:1`, null)).toEqual({ added: 1, skipped: 1 })
  })

  it('turns a plain proxy on and off without the core', async () => {
    const { vpn, proxies } = setup()
    await vpn.add('socks5://p.example:1080', null)
    await vpn.setEnabled(true)
    expect(vpn.summary()).toMatchObject({ available: true, enabled: true })
    await vpn.setEnabled(false)
    expect(proxies).toEqual(['socks5://p.example:1080', null])
  })

  it.skipIf(process.platform === 'win32')('ends a core left running by a crash, and nothing else that has its number by now', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'scb-core-'))
    const core = join(folder, 'xray')
    writeFileSync(core, '#!/bin/sh\nsleep 30\n', { mode: 0o755 })
    const { kv, deps } = setup()
    const start = async (program: string, args: string[]) => {
      const child = spawn(program, args, { stdio: 'ignore' })
      const ended = new Promise<string>((resolve) => child.once('exit', (_code, signal) => resolve(String(signal))))
      await new Promise((resolve) => setTimeout(resolve, 100))
      kv.set('vpn:core', child.pid)
      const vpn = new VpnService(deps)
      const outcome = await Promise.race([ended, new Promise<string>((resolve) => setTimeout(() => resolve('running'), 1500))])
      expect(kv.get('vpn:core')).toBeUndefined()
      child.kill()
      vpn.stop()
      return outcome
    }
    expect(await start(core, ['run', '-c', 'stdin:'])).toBe('SIGTERM')
    expect(await start('sleep', ['30'])).toBe('running')
    rmSync(folder, { recursive: true, force: true })
  })

  it('says so when the core is missing, and stays off', async () => {
    const { vpn, proxies } = setup()
    await vpn.add(SECRET, null)
    await vpn.setEnabled(true)
    expect(vpn.summary()).toMatchObject({ enabled: false })
    expect(vpn.summary().error).toContain('core')
    expect(proxies.at(-1)).toBeNull()
  })

  it('keeps the chosen connection when a subscription refreshes while off', async () => {
    const list = 'trojan://a@one.example:443#One\ntrojan://b@two.example:443#Two'
    const { vpn } = setup(async () => list)
    await vpn.subscribe('https://list.example/sub', 'List')
    const second = vpn.state().connections.find(({ name }) => name === 'Two')!
    await vpn.select(second.id)
    await vpn.refresh(vpn.state().groups[0]!.id)
    const { activeId, connections } = vpn.state()
    expect(connections.find(({ id }) => id === activeId)?.name).toBe('Two')
  })

  it('makes a group from a subscription and refreshes it', async () => {
    let list = 'trojan://a@one.example:443#One\ntrojan://b@two.example:443#Two'
    const { vpn } = setup(async () => btoa(list))
    expect(await vpn.subscribe('https://sub.example/list', 'Nodes')).toEqual({ added: 2, skipped: 0 })
    const [group] = vpn.state().groups
    expect(group).toMatchObject({ name: 'Nodes', subscription: true })
    list = 'trojan://c@three.example:443#Three'
    await vpn.refresh(group!.id)
    expect(vpn.state().connections.map((c) => c.name)).toEqual(['Three'])
  })

  it('treats a pasted web address with a path as a subscription', async () => {
    const { vpn } = setup(async () => SECRET)
    expect(await vpn.add('https://raw.example/nodes.txt', null)).toEqual({ added: 1, skipped: 0 })
    expect(vpn.state().groups).toHaveLength(1)
  })

  it('keeps a hand-made group’s connections when the group goes', async () => {
    const { vpn } = setup()
    const id = await vpn.addGroup('Fast')
    await vpn.add(SECRET, id)
    await vpn.removeGroup(id)
    expect(vpn.state().connections[0]?.groupId).toBeNull()
  })

  it('pings only the connections asked for', async () => {
    const server = createServer().listen(0, '127.0.0.1')
    await new Promise((r) => server.once('listening', r))
    const { port } = server.address() as AddressInfo
    const { vpn } = setup()
    await vpn.add(`socks5://127.0.0.1:${port}#Up\nsocks5://127.0.0.1:1#Down`, null)
    const [up, down] = vpn.state().connections
    // This fake takes the connection but never talks, like many dead public servers.
    const results = await vpn.ping([up!.id, down!.id], 300)
    expect(results[up!.id]).toBeNull()
    expect(results[down!.id]).toBeNull()
    expect(vpn.pingProgress()).toEqual({ running: false, done: 2, total: 2 })
    expect(await pingHost('127.0.0.1', 1)).toBeNull()
    server.close()
  })

  // A stand-in core that starts and then sits there, as a real one does while it checks.
  it.skipIf(process.platform === 'win32')('stops a check’s core when the browser closes mid-check, so none is left running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-core-'))
    const core = join(dir, 'xray')
    writeFileSync(core, `#!${process.execPath}\nsetTimeout(() => undefined, 30_000)\n`, { mode: 0o755 })
    const server = createServer().listen(0, '127.0.0.1')
    await new Promise((r) => server.once('listening', r))
    const { deps } = setup()
    const vpn = new VpnService({ ...deps, corePath: () => core })
    await vpn.add(`trojan://secret@127.0.0.1:${(server.address() as AddressInfo).port}#Node`, null)
    // Never waited for in one go: the check runs in this process too, and would time out behind a slow `pgrep`, as it did on a busy Mac.
    const running = () => new Promise<number>((resolve) => execFile('pgrep', ['-f', core], (_none, pids) => resolve(pids.split('\n').filter(Boolean).length)))
    const checking = vpn.ping(vpn.state().connections.map(({ id }) => id), 5000)
    await vi.waitFor(async () => expect(await running()).toBe(1), { timeout: 5000 })
    vpn.stop()
    await vi.waitFor(async () => expect(await running()).toBe(0), { timeout: 3000 })
    await checking
    expect(await running()).toBe(0)
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it('passes a proxy only when the test page really comes back', async () => {
    const proxy = (reply: string) =>
      new Promise<ReturnType<typeof createHttp>>((resolve) => {
        const server = createHttp((_req, res) => res.writeHead(reply === 'ok' ? 204 : 200).end(reply === 'ok' ? undefined : 'Blocked'))
        server.listen(0, '127.0.0.1', () => resolve(server))
      })
    const good = await proxy('ok')
    const bad = await proxy('blocked')
    const { vpn } = setup()
    const portOf = (server: ReturnType<typeof createHttp>) => (server.address() as AddressInfo).port
    await vpn.add(`http://127.0.0.1:${portOf(good)}#Good\nhttp://127.0.0.1:${portOf(bad)}#Bad`, null)
    const [first, second] = vpn.state().connections
    const results = await vpn.ping([first!.id, second!.id], 1000)
    expect(results[first!.id]).toEqual(expect.any(Number))
    expect(results[second!.id]).toBeNull()
    good.close()
    bad.close()
  })
})

describe('Remove VPN', () => {
  it('turns it off, keeps it off, and brings it back with the connections kept', async () => {
    const { vpn, deps, proxies } = setup()
    let installed = true
    const removable = new VpnService({ ...deps, installed: () => installed })
    await removable.ready
    await removable.add('socks5://p.example:1080', null)
    await removable.setEnabled(true)
    expect(removable.summary()).toMatchObject({ installed: true, enabled: true })

    installed = false
    await removable.uninstall(false)
    expect(removable.summary()).toMatchObject({ installed: false, available: false, enabled: false })
    expect(removable.state().installed).toBe(false)
    expect(proxies.at(-1)).toBeNull()

    // Nothing starts it while removed: not the switch, the starting list, a check or the start of day.
    const before = proxies.length
    await removable.turnOn()
    await removable.useDefault()
    await removable.connectAtStart()
    expect(await removable.ping(removable.state().connections.map(({ id }) => id))).toEqual({})
    expect(removable.summary().enabled).toBe(false)
    expect(removable.summary().error).toContain('removed')
    expect(proxies.slice(before).every((rules) => rules === null)).toBe(true)

    installed = true
    removable.install()
    expect(removable.summary()).toMatchObject({ installed: true, available: true, error: null })
    await removable.setEnabled(true)
    expect(removable.summary().enabled).toBe(true)
    await removable.setEnabled(false)
    expect(vpn.installed()).toBe(true)
  })

  it('forgets the connections when asked to', async () => {
    const { deps } = setup()
    const removable = new VpnService({ ...deps, installed: () => false })
    await removable.ready
    await removable.add(SECRET, null)
    await removable.uninstall(true)
    expect(removable.state().connections).toEqual([])
    const reopened = new VpnService(deps)
    await reopened.ready
    expect(reopened.state().connections).toEqual([])
  })
})

describe('VPN ping', () => {
  it('reports a warm round trip, not the slow first load with its handshakes', async () => {
    // The first request on a connection waits, as a tunnel's setup and a DNS lookup would.
    const seen = new WeakMap<object, number>()
    const server = createHttp((req, res) => {
      const count = (seen.get(req.socket) ?? 0) + 1
      seen.set(req.socket, count)
      setTimeout(() => res.writeHead(204).end(), count === 1 ? 300 : 0)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { vpn } = setup()
    await vpn.add(`http://127.0.0.1:${(server.address() as AddressInfo).port}#Near`, null)
    const [near] = vpn.state().connections
    const results = await vpn.ping([near!.id], 2000)
    expect(results[near!.id]).toBeLessThan(150)
    server.close()
  })

  it('keeps the first load when the server closes after it', async () => {
    const server = createHttp((_req, res) => {
      res.setHeader('connection', 'close')
      setTimeout(() => res.writeHead(204).end(), 200)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { vpn } = setup()
    await vpn.add(`http://127.0.0.1:${(server.address() as AddressInfo).port}#Once`, null)
    const [once] = vpn.state().connections
    const results = await vpn.ping([once!.id], 2000)
    expect(results[once!.id]).toBeGreaterThanOrEqual(190)
    server.close()
  })
})

describe('VpnService saving', () => {
  it('keeps the change and says so when the system cannot encrypt', async () => {
    const { deps } = setup()
    const vpn = new VpnService({ ...deps, vault: { encrypt: async () => Promise.reject(new Error('no keychain')), decrypt: async (v: string) => v } })
    expect(await vpn.add(SECRET, null)).toEqual({ added: 1, skipped: 0 })
    expect(vpn.state().connections).toHaveLength(1)
    expect(vpn.state().error).toContain("couldn't be saved")
  })
})

describe('whole-computer VPN', () => {
  it('stays on the browser by default and refuses a method this computer lacks', async () => {
    const { vpn, proxies } = setup(undefined, { scope: 'computer', method: 'tun' })
    await vpn.add('http://proxy.example:8080#Plain', null)
    await vpn.setEnabled(true)
    expect(vpn.summary().enabled).toBe(false)
    expect(vpn.summary().error).toContain('TUN')
    expect(proxies.at(-1)).toBeNull()
    expect(setup().vpn.state().scope).toBe('browser')
    expect(setup().vpn.state().method).toBe('proxy')
  })

  it('puts a system proxy back after a crash, unless the person has since changed it', () => {
    const fake = (current: string) => {
      const restored: string[] = []
      const systemProxy: SystemProxy = { read: () => current, apply: () => undefined, restore: (saved) => void restored.push(saved), watchForCrash: () => ({ stop: () => undefined }) }
      return { systemProxy, restored }
    }
    const { deps, kv } = setup()
    kv.set('vpn:system-proxy', JSON.stringify({ before: 'theirs', applied: 'ours' }))
    const crashed = fake('ours')
    new VpnService({ ...deps, systemProxy: crashed.systemProxy })
    expect(crashed.restored).toEqual(['theirs'])
    expect(kv.get('vpn:system-proxy')).toBeUndefined()

    kv.set('vpn:system-proxy', JSON.stringify({ before: 'theirs', applied: 'ours' }))
    const changed = fake('something new')
    new VpnService({ ...deps, systemProxy: changed.systemProxy })
    expect(changed.restored).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('keeps the person’s own proxy when putting it back fails, and tries again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-core-'))
    // Listens where it's told to, as the real core does.
    writeFileSync(join(dir, 'xray'), `#!${process.execPath}\nlet text = ''; process.stdin.on('data', (data) => (text += data)).on('end', () => { for (const { port } of JSON.parse(text).inbounds) require('node:net').createServer().listen(port, '127.0.0.1') })\n`, { mode: 0o755 })
    let current = 'theirs'
    let broken = false
    const systemProxy: SystemProxy = {
      read: () => current,
      apply: ({ socksPort }) => void (current = `ours:${socksPort}`),
      restore: (saved) => {
        if (broken) throw new Error('no answer')
        current = saved
      },
      watchForCrash: () => ({ stop: () => undefined })
    }
    const { deps } = setup(undefined, { scope: 'computer', method: 'proxy' })
    const with_ = { ...deps, corePath: () => join(dir, 'xray'), systemProxy }
    const vpn = new VpnService(with_)
    await vpn.add(SECRET, null)
    await vpn.setEnabled(true)
    expect([vpn.summary().error, vpn.summary().enabled]).toEqual([null, true])
    broken = true
    await vpn.setEnabled(false)
    expect(vpn.summary().error).toContain('couldn')
    expect(current).toMatch(/^ours/)
    // On again and off, with the setting still stuck: scTerra's own proxy never becomes "theirs".
    await vpn.setEnabled(true)
    vpn.stop()
    expect(current).toMatch(/^ours/)
    broken = false
    new VpnService(with_)
    expect(current).toBe('theirs')
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps a subscription’s connections when its address answers with something else', async () => {
    let list = 'trojan://a@one.example:443#One'
    const { vpn } = setup(async () => list)
    await vpn.subscribe('https://sub.example/list', 'Nodes')
    list = '<html><title>Sign in to Hotel Wi-Fi</title></html>'
    await expect(vpn.refresh(vpn.state().groups[0]!.id)).rejects.toThrow('kept')
    expect(vpn.state().connections.map((c) => c.name)).toEqual(['One'])
  })
})

describe('system proxy commands', () => {
  const recorder = (answers: Record<string, string> = {}) => {
    const commands: string[][] = []
    const run = (command: string[]) => {
      commands.push(command)
      const answer = Object.entries(answers).find(([match]) => command.join(' ').includes(match))
      if (answers.fail && command.join(' ').includes(answers.fail)) throw new Error('missing')
      return answer?.[1] ?? ''
    }
    return { commands, run: run as never }
  }
  const PORTS = { host: '127.0.0.1', httpPort: 1111, socksPort: 2222 }

  it('sets and restores KDE and the GTK setting KDE apps also use', () => {
    const { commands, run } = recorder({ 'kreadconfig6 --file kioslaverc --group Proxy Settings --key ProxyType': '0', 'proxy mode': "'none'" })
    const proxy = makeSystemProxy(detectBackends('linux', 'KDE', run), run)!
    const before = proxy.read()
    commands.length = 0
    proxy.apply(PORTS)
    const written = commands.map((c) => c.join(' '))
    expect(written).toContain('kwriteconfig6 --file kioslaverc --group Proxy Settings --key httpProxy http://127.0.0.1 1111')
    expect(written).toContain('kwriteconfig6 --file kioslaverc --group Proxy Settings --key socksProxy socks://127.0.0.1 2222')
    expect(written).toContain('gsettings set org.gnome.system.proxy mode manual')
    expect(written.some((c) => c.startsWith('dbus-send'))).toBe(true)
    commands.length = 0
    proxy.restore(before)
    const undone = commands.map((c) => c.join(' '))
    expect(undone).toContain('kwriteconfig6 --file kioslaverc --group Proxy Settings --key ProxyType 0')
    expect(undone).toContain('kwriteconfig6 --file kioslaverc --group Proxy Settings --key httpProxy --delete')
    expect(undone).toContain("gsettings set org.gnome.system.proxy mode 'none'")
  })

  it('finds nothing to set on a desktop without either', () => {
    const { run } = recorder({ fail: 'gsettings' })
    expect(makeSystemProxy(detectBackends('linux', 'XFCE', run), run)).toBeNull()
  })

  it('writes the Windows registry and tells running apps', () => {
    const { commands, run } = recorder({ ProxyEnable: '    ProxyEnable    REG_DWORD    0x0', ProxyServer: '    ProxyServer    REG_SZ    old:1' })
    const proxy = makeSystemProxy(detectBackends('win32', '', run), run)!
    const before = proxy.read()
    commands.length = 0
    proxy.apply(PORTS)
    expect(commands.some((c) => c.join(' ').includes('http=127.0.0.1:1111;https=127.0.0.1:1111;socks=127.0.0.1:2222'))).toBe(true)
    expect(commands.at(-1)?.[0]).toBe('powershell')
    commands.length = 0
    proxy.restore(before)
    expect(commands[0]?.join(' ')).toContain('ProxyServer /t REG_SZ /d old:1')
    expect(commands[1]?.join(' ')).toContain('ProxyEnable /t REG_DWORD /d 0')
  })

  /** Behaves like networksetup: a setter stores the address, and the state command turns it on. */
  function fakeMac({ refuse = () => undefined, quietlyIgnored = false }: { refuse?: (command: string[]) => string | undefined; quietlyIgnored?: boolean } = {}) {
    const state: Record<string, { on: boolean; server: string; port: string }> = {}
    const entry = (flag: string, service: string) => (state[`${service}/${flag.replace(/^-(get|set)/, '').replace(/state$/, '')}`] ??= { on: false, server: '', port: '0' })
    const run = (command: string[]) => {
      const refused = refuse(command)
      if (refused) throw new Error(`Command failed: ${command.join(' ')}\n${refused}`)
      const [, flag, service, ...rest] = command as [string, string, string, ...string[]]
      if (flag === '-listallnetworkservices') return 'An asterisk (*) denotes that a network service is disabled.\nWi-Fi\n*Old Ethernet\nOther VPN\n'
      if (flag.startsWith('-get')) {
        const { on, server, port } = entry(flag, service)
        return `Enabled: ${on ? 'Yes' : 'No'}\nServer: ${server}\nPort: ${port}\nAuthenticated Proxy Enabled: 0\n`
      }
      if (quietlyIgnored) return '** Error: Command requires admin privileges.\n'
      if (flag.endsWith('state')) entry(flag, service).on = rest[0] === 'on'
      else Object.assign(entry(flag, service), { server: rest[0], port: rest[1] })
      return ''
    }
    return { state, run: run as never }
  }

  it('turns on all three Mac proxies, and puts back what was there', () => {
    const { state, run } = fakeMac()
    state['Wi-Fi/socksfirewallproxy'] = { on: false, server: 'old.example', port: '9' }
    const proxy = makeSystemProxy(detectBackends('darwin', '', run), run)!
    const before = proxy.read()
    proxy.apply(PORTS)
    expect(state['Wi-Fi/webproxy']).toEqual({ on: true, server: '127.0.0.1', port: '1111' })
    expect(state['Wi-Fi/securewebproxy']).toEqual({ on: true, server: '127.0.0.1', port: '1111' })
    expect(state['Wi-Fi/socksfirewallproxy']).toEqual({ on: true, server: '127.0.0.1', port: '2222' })
    expect(Object.keys(state).some((key) => key.startsWith('Old Ethernet'))).toBe(false)
    proxy.restore(before)
    expect(state['Wi-Fi/webproxy']?.on).toBe(false)
    expect(state['Wi-Fi/socksfirewallproxy']).toEqual({ on: false, server: 'old.example', port: '9' })
  })

  it('carries on past a Mac network service that refuses', () => {
    const { state, run } = fakeMac({ refuse: (command) => (command[2] === 'Other VPN' ? '** Error: The parameters were not valid.' : undefined) })
    const proxy = makeSystemProxy(detectBackends('darwin', '', run), run)!
    const before = proxy.read()
    expect(JSON.parse(before)[0]).not.toHaveProperty('Other VPN')
    proxy.apply(PORTS)
    expect(state['Wi-Fi/webproxy']?.on).toBe(true)
  })

  it('says so when a Mac refuses the change, in its own words', () => {
    const { run } = fakeMac({ refuse: (command) => (command[1]?.startsWith('-set') ? 'Command requires admin privileges.' : undefined) })
    const proxy = makeSystemProxy(detectBackends('darwin', '', run), run)!
    expect(() => proxy.apply(PORTS)).toThrow(/couldn't be turned on.*Command requires admin privileges/)
  })

  it('notices a Mac ignoring the change while reporting success', () => {
    const { run } = fakeMac({ quietlyIgnored: true })
    const proxy = makeSystemProxy(detectBackends('darwin', '', run), run)!
    expect(() => proxy.apply(PORTS)).toThrow(/couldn't be turned on.*admin privileges/)
  })
})

describe('VPN conveniences', () => {
  it('stays closed when connecting at start fails, until it is turned off', async () => {
    const { vpn, proxies } = setup()
    await vpn.add('trojan://x@t.example:443?security=tls#Node', null)
    await vpn.holdPages()
    await vpn.connectAtStart()
    expect(vpn.summary().enabled).toBe(true)
    expect(vpn.summary().error).toContain('won’t load')
    expect(proxies.at(-1)).toContain('127.0.0.1')
    await vpn.setEnabled(false)
    expect(vpn.summary().enabled).toBe(false)
    expect(proxies.at(-1)).toBeNull()
  })

  it('lets pages through at start if there is nothing to connect to', async () => {
    const { vpn, proxies } = setup()
    await vpn.holdPages()
    await vpn.connectAtStart()
    expect(proxies.at(-1)).toBeNull()
    expect(vpn.summary().enabled).toBe(false)
  })
})

describe('VPN bypass list', () => {
  it('tidies what was typed, and covers subdomains', () => {
    expect(parseBypassList('https://Example.com/path\nbank.example.org, *.corp.test\nnot a si!te\nexample.com')).toEqual(['example.com', 'bank.example.org', '*.corp.test', 'not', 'a'])
    expect(bypassRules(['example.com', '*.corp.test'])).toBe('example.com;*.example.com;*.corp.test')
  })
})

describe('TUN toggle', () => {
  const tun = { resolve: async () => '1.1.1.1', start: async () => ({ stop: async () => undefined }) }
  const ready = (toggle: () => boolean | null, route: { scope: VpnScope; method: VpnMethod }) => {
    const reconnects: boolean[] = []
    const vpn = new VpnService({ ...setup(undefined, route).deps, tun, readToggle: async () => toggle(), setMethod: (method) => void (route.method = method) })
    Object.assign(vpn, { enabled: true })
    Object.assign(vpn, { applyEnabled: async (on: boolean) => void reconnects.push(on) })
    return { vpn, reconnects }
  }

  it('moves a connected TUN user to the system proxy when off, and offers TUN again when on', async () => {
    let allowed = false
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    const { vpn, reconnects } = ready(() => allowed, route)
    await vpn.checkTunToggle()
    expect(route.method).toBe('proxy')
    expect(reconnects).toEqual([true])
    expect(vpn.state().unavailable.tun).toBe('TUN is off for now.')
    expect(vpn.state().error).toContain('moved to the system proxy')
    allowed = true
    await vpn.checkTunToggle()
    expect(vpn.state().unavailable.tun).toBeNull()
    expect(route.method).toBe('proxy')
  })

  it('leaves anyone not using TUN alone', async () => {
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'browser', method: 'proxy' }
    const { reconnects, vpn } = ready(() => false, route)
    await vpn.checkTunToggle()
    expect(reconnects).toEqual([])
  })

  it('changes nothing when the file can\'t be read', async () => {
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    const { vpn } = ready(() => null, route)
    await vpn.checkTunToggle()
    expect(route.method).toBe('tun')
    expect(vpn.state().unavailable.tun).toBeNull()
  })

  it('checks once when turning on, and moves off TUN first if it says off', async () => {
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    const { vpn } = ready(() => false, route)
    const used: VpnMethod[] = []
    Object.assign(vpn, { enabled: false, applyEnabled: async () => void used.push(route.method) })
    await vpn.setEnabled(true)
    expect(used).toEqual(['proxy'])
    expect(vpn.state().error).toContain('moved to the system proxy')
  })

  it('just connects if the check fails', async () => {
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    const made = setup(undefined, route)
    const vpn = new VpnService({ ...made.deps, tun, readToggle: async () => Promise.reject(new Error('offline')) })
    const used: VpnMethod[] = []
    Object.assign(vpn, { applyEnabled: async () => void used.push(route.method) })
    await vpn.setEnabled(true)
    expect(used).toEqual(['tun'])
    expect(vpn.state().error).toBeNull()
  })

  it('checks every two minutes only while the VPN is on', async () => {
    vi.useFakeTimers()
    try {
      let reads = 0
      const vpn = new VpnService({ ...setup().deps, readToggle: async () => (reads++, true) })
      await vpn.add('socks5://127.0.0.1:1080#one', null)
      await vpn.select(vpn.state().connections[0]!.id)
      await vi.advanceTimersByTimeAsync(600_000)
      expect(reads).toBe(0)
      await vpn.setEnabled(true)
      expect(vpn.state().enabled).toBe(true)
      expect(reads).toBe(1)
      await vi.advanceTimersByTimeAsync(120_000)
      expect(reads).toBe(2)
      await vpn.setEnabled(false)
      await vi.advanceTimersByTimeAsync(600_000)
      expect(reads).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads only a first line of on or off', () => {
    for (const text of ['on', ' ON\n', '\n`on`\nnotes']) expect(readTunToggle(text)).toBe(true)
    for (const text of ['off', 'OFF\n']) expect(readTunToggle(text)).toBe(false)
    for (const text of ['', 'true', 'maybe off']) expect(readTunToggle(text)).toBeNull()
  })
})

describe('failover', () => {
  const listening = () => new Promise<ReturnType<typeof createServer>>((done) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => done(server))
  })
  const portOf = (server: ReturnType<typeof createServer>) => (server.address() as AddressInfo).port

  it('moves to a server that answers, and says so', async () => {
    const live = await listening()
    const { vpn, deps, proxies } = setup()
    Object.assign(deps, { failover: () => true })
    await vpn.add(`socks5://127.0.0.1:1#Dead\nsocks5://127.0.0.1:${portOf(live)}#Alive`, null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'Dead')!.id)
    await vpn.setEnabled(true)
    await vpn.failOver()
    expect(proxies.at(-1)).toContain(String(portOf(live)))
    expect(vpn.summary().error).toContain('moved to Alive')
    live.close()
  })

  it('stays put and says so when nothing else answers', async () => {
    const { vpn, deps, proxies } = setup()
    Object.assign(deps, { failover: () => true })
    await vpn.add('socks5://127.0.0.1:1#Dead\nsocks5://127.0.0.1:2#AlsoDead', null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'Dead')!.id)
    await vpn.setEnabled(true)
    const before = proxies.at(-1)
    await vpn.failOver()
    expect(proxies.at(-1)).toBe(before)
    expect(vpn.summary().error).toContain('no other server')
  })

  it('moves within 5 seconds of a server going away, by itself', async () => {
    const first = await listening()
    const second = await listening()
    const { vpn, deps, proxies } = setup()
    Object.assign(deps, { failover: () => true })
    await vpn.add(`socks5://127.0.0.1:${portOf(first)}#First\nsocks5://127.0.0.1:${portOf(second)}#Second`, null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'First')!.id)
    await vpn.setEnabled(true)
    expect(proxies.at(-1)).toContain(String(portOf(first)))
    await new Promise((done) => first.close(done))
    const gone = Date.now()
    await vi.waitFor(() => expect(proxies.at(-1)).toContain(String(portOf(second))), { timeout: 5000, interval: 50 })
    expect(Date.now() - gone).toBeLessThan(5000)
    expect(vpn.summary()).toMatchObject({ enabled: true })
    expect(vpn.summary().error).toContain('moved to Second')
    vpn.stop()
    second.close()
  })

  it('takes the first server to answer, without waiting for one that never does', async () => {
    const slow = new Promise<{ ms: number | null }>(() => undefined)
    const quick = Promise.resolve({ ms: 40 })
    expect(await firstAnswer([slow, quick])).toEqual({ ms: 40 })
    expect(await firstAnswer([Promise.resolve({ ms: null }), Promise.resolve({ ms: null })])).toBeNull()
    expect(await firstAnswer([])).toBeNull()
  })

  it('says nothing when the server in use answers again and no other does, as the blip was this computer’s', async () => {
    const live = await listening()
    const { vpn, deps, proxies } = setup()
    Object.assign(deps, { failover: () => true })
    await vpn.add(`socks5://127.0.0.1:${portOf(live)}#Mine\nsocks5://127.0.0.1:1#Dead`, null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'Mine')!.id)
    await vpn.setEnabled(true)
    const before = proxies.at(-1)
    await vpn.failOver()
    expect(proxies.at(-1)).toBe(before)
    expect(vpn.summary().error).toBeNull()
    vpn.stop()
    live.close()
  })

  it('starts and stops checking when the setting changes while connected', async () => {
    const first = await listening()
    const second = await listening()
    let on = false
    const { vpn, deps, proxies } = setup()
    Object.assign(deps, { failover: () => on })
    await vpn.add(`socks5://127.0.0.1:${portOf(first)}#First\nsocks5://127.0.0.1:${portOf(second)}#Second`, null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'First')!.id)
    await vpn.setEnabled(true)
    const firstPort = String(portOf(first))
    await new Promise((done) => first.close(done))
    await new Promise((done) => setTimeout(done, 1600))
    expect(proxies.at(-1)).toContain(firstPort)
    on = true
    vpn.failoverChanged()
    await vi.waitFor(() => expect(proxies.at(-1)).toContain(String(portOf(second))), { timeout: 5000, interval: 50 })
    vpn.stop()
    second.close()
  })

  it('waits longer and longer while no server answers, instead of trying again at once, and takes its note back when the server returns', async () => {
    const first = await listening()
    const port = portOf(first)
    const { vpn, deps } = setup()
    let changes = 0
    const told = deps.onChange
    Object.assign(deps, { failover: () => true, onChange: () => (changes++, told()) })
    await vpn.add(`socks5://127.0.0.1:${port}#First\nsocks5://127.0.0.1:1#Dead`, null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'First')!.id)
    await vpn.setEnabled(true)
    await new Promise((done) => first.close(done))
    changes = 0
    // Offline, every server fails at once: before, that was hundreds of tries and updates a second.
    await new Promise((done) => setTimeout(done, 3500))
    expect(vpn.summary().error).toContain('no other server')
    expect(changes).toBeLessThan(4)
    const back = createServer().listen(port, '127.0.0.1')
    await vi.waitFor(() => expect(vpn.summary().error).toBeNull(), { timeout: 8000, interval: 100 })
    expect(vpn.summary()).toMatchObject({ enabled: true })
    vpn.stop()
    back.close()
  }, 15_000)

  it('doesn’t spring a password prompt on anyone: a whole-computer connection that would ask stays, and says why', async () => {
    const first = await listening()
    const second = await listening()
    let starts = 0
    const tun = { resolve: async () => '127.0.0.1', start: async () => (starts++, { stop: async () => undefined }), asks: async () => true }
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    const vpn = new VpnService({ ...setup(undefined, route).deps, failover: () => true, corePath: () => process.execPath, tun, traceIp: async () => null })
    await vpn.add(`socks5://127.0.0.1:${portOf(first)}#First\nsocks5://127.0.0.1:${portOf(second)}#Second`, null)
    await vpn.select(vpn.state().connections.find(({ name }) => name === 'First')!.id)
    await vpn.setEnabled(true)
    expect(starts).toBe(1)
    await new Promise((done) => first.close(done))
    expect(await vpn.failOver()).toBe('nowhere')
    expect(starts).toBe(1)
    expect(vpn.summary().error).toContain('would ask for your password')
    // With admin rights remembered it doesn't ask, so it moves.
    tun.asks = async () => false
    expect(await vpn.failOver()).toBe('moved')
    expect(starts).toBe(2)
    vpn.stop()
    second.close()
  })

  it('does nothing with failover off', async () => {
    const { vpn, proxies } = setup()
    await vpn.add('socks5://127.0.0.1:1#Dead\nsocks5://127.0.0.1:2#Other', null)
    await vpn.setEnabled(true)
    const count = proxies.length
    await vpn.failOver()
    expect(proxies).toHaveLength(count)
  })
})

describe('TUN check', () => {
  const tun = { resolve: async () => '1.1.1.1', start: async () => ({ stop: async () => undefined }) }
  const start = async (addresses: (string | null)[]) => {
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    // Any file will do as the core, as TUN's start is a stand-in here.
    const vpn = new VpnService({ ...setup(undefined, route).deps, corePath: () => process.execPath, tun, traceIp: async () => addresses.shift() ?? null })
    vi.useFakeTimers()
    await (vpn as unknown as { startTunnel(link: unknown): Promise<string> }).startTunnel(parseVpnLink(SECRET))
    expect(vpn.state().tunCheck).toEqual({ state: 'checking' })
    await vi.advanceTimersByTimeAsync(2500)
    vi.useRealTimers()
    return vpn.state().tunCheck
  }

  it('says other apps go through when the address the internet sees changes', async () => {
    expect(await start(['203.0.113.1', '198.51.100.9'])).toEqual({ state: 'through', ip: '198.51.100.9' })
  })
  it('warns when the address stays the same', async () => {
    expect(await start(['203.0.113.1', '203.0.113.1'])).toEqual({ state: 'leaking', ip: '203.0.113.1' })
  })
  it("says it couldn't tell when the check fails", async () => {
    expect(await start(['203.0.113.1', null])).toEqual({ state: 'unknown' })
  })
})

describe('changing your mind while it connects', () => {
  /** Connects like the real core, but the server called "slow" takes far longer to be ready. */
  const fakeCore = () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-core-'))
    const core = join(dir, 'xray')
    writeFileSync(
      core,
      `#!${process.execPath}
let text = ''
process.stdin.on('data', (data) => (text += data)).on('end', () => {
  const { port } = JSON.parse(text).inbounds[0]
  setTimeout(() => require('node:net').createServer().listen(port, '127.0.0.1'), text.includes('slow.example') ? 4000 : 0)
})
setTimeout(() => process.exit(), 20_000)
`,
      { mode: 0o755 }
    )
    return { core, tidy: () => rmSync(dir, { recursive: true, force: true }) }
  }

  it('stays off when it is turned off before it has finished turning on', async () => {
    let answer = (_allowed: boolean) => {}
    const { deps, proxies } = setup()
    const vpn = new VpnService({ ...deps, readToggle: () => new Promise<boolean>((resolve) => (answer = resolve)) })
    await vpn.add('socks5://p.example:1080', null)
    // Turning on first asks GitHub about TUN, which can take seconds on a slow network.
    const turningOn = vpn.turnOn()
    await vpn.setEnabled(false)
    answer(true)
    await turningOn
    expect(vpn.summary()).toMatchObject({ enabled: false, connecting: false, error: null })
    expect(proxies.at(-1)).toBeNull()
  })

  it.skipIf(process.platform === 'win32')('connects to the server picked last when another is picked while one starts, rather than ending up off and going direct', async () => {
    const { core, tidy } = fakeCore()
    const { deps, proxies } = setup()
    const vpn = new VpnService({ ...deps, corePath: () => core })
    await vpn.add('trojan://x@slow.example:443?security=tls#Slow\ntrojan://x@quick.example:443?security=tls#Quick', null)
    const [slow, quick] = vpn.state().connections
    await vpn.select(slow!.id)
    const first = vpn.setEnabled(true)
    await new Promise((resolve) => setTimeout(resolve, 300))
    await vpn.select(quick!.id)
    await Promise.all([first, vpn.setEnabled(true)])
    expect(vpn.summary()).toMatchObject({ enabled: true, connecting: false, name: 'Quick', error: null })
    expect(proxies.at(-1)).toMatch(/^socks5:\/\/127\.0\.0\.1:\d+$/)
    expect(await pingHost('127.0.0.1', Number(proxies.at(-1)!.split(':').at(-1)))).not.toBeNull()
    vpn.stop()
    tidy()
  }, 20_000)

  it('leaves a later connection alone when a password box left open by an earlier one gives up', async () => {
    const route: { scope: VpnScope; method: VpnMethod } = { scope: 'computer', method: 'tun' }
    let giveUp = () => {}
    const tun = { resolve: async () => '1.1.1.1', start: () => new Promise<never>((_, reject) => (giveUp = () => reject(new Error('TUN took too long to start.')))) }
    const { deps, proxies } = setup(undefined, route)
    // Any file will do as the core, as TUN's start is a stand-in here.
    const vpn = new VpnService({ ...deps, corePath: () => process.execPath, tun })
    await vpn.add('socks5://p.example:1080', null)
    const asking = vpn.setEnabled(true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    await vpn.setEnabled(false)
    route.scope = 'browser'
    await vpn.setEnabled(true)
    giveUp()
    await asking
    expect(vpn.summary()).toMatchObject({ enabled: true, error: null })
    expect(proxies.at(-1)).toBe('socks5://p.example:1080')
  })
})
