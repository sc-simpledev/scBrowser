import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer, connect, type AddressInfo, type Socket } from 'node:net'
import { join } from 'node:path'
import { TUN_OFF_REASON, TUN_SWITCHED_NOTE, TUN_TOGGLE_EVERY_MS, type TunCheck,
  byPing,
  coreRefuses,
  isDirectProxy,
  parseVpnLink,
  proxyRule,
  splitVpnLinks,
  xrayComputerConfig,
  xrayConfig,
  xrayTestConfig,
  type ParsedLink,
  type VpnAddResult,
  type VpnConnection,
  type VpnGroup,
  type VpnMethod,
  type VpnScope,
  type VpnPingProgress,
  type VpnPings,
  type VpnState,
  type VpnSummary
} from '@scbrowser/shared'
import { endLeftoverCore } from './leftoverCore'
import type { KeyVault } from './sync'
import type { ProxyPorts, SystemProxy } from './systemProxy'
import type { Tunnel, TunnelHandle } from './tun'
import type { KeyValueRepo } from './storage/kv'

/**
 * A connected server is checked every second, and at once again after a miss, so one that goes
 * away is replaced within about five seconds. A check waits long enough for a lost first packet
 * to be sent again, as Windows, macOS and Linux all resend it after one second.
 */
const HEALTH_EVERY_MS = 1000
const HEALTH_TIMEOUT_MS = 1200
/** Checks in a row a server may miss before it's taken as dead, so one dropped packet doesn't move anyone. */
const HEALTH_MISSES = 2
/** Other servers asked at once when one dies. The first to answer is the quickest, so nobody waits for the rest. */
const FAILOVER_LIMIT = 50
const FAILOVER_TIMEOUT_MS = 1200
/** Servers tried in turn when the first that answered doesn't start. */
const FAILOVER_TRIES = 3
/**
 * After a failover that found nowhere to go (the network itself is down, say), the next try waits,
 * twice as long each time up to this, so nothing spins or floods servers while it stays down.
 */
const FAILOVER_BACKOFF_MAX_MS = 30_000
const KEY = 'vpn:store'
/** The starting connections offered to anyone who hasn't added their own: a public list of free servers in Australia. */
export const DEFAULT_VPN_URL = 'https://raw.githubusercontent.com/rtwo2/FastNodes/main/sub/countries/AU.txt'
export const DEFAULT_VPN_NAME = 'Default'
/** How many of the fastest starting connections to try before giving up, as free servers come and go. */
const DEFAULT_TRIES = 4
/** Points at a port nothing listens on, so pages fail rather than go out directly. */
const HOLD_RULE = 'socks5://127.0.0.1:9'
const FASTEST_LIMIT = 300
/** What the system proxy was before we changed it, so it survives a crash. */
const RESTORE_KEY = 'vpn:system-proxy'
/** The process running the core, to end it next time if scTerra crashes. */
const CORE_KEY = 'vpn:core'
const MAX_CONNECTIONS = 20_000
const PING_TIMEOUT_MS = 3000
const PING_AT_ONCE = 128
const TCP_CHECK_MS = 1500
const PROBE_BATCH = 96
const CORE_START_MS = 6000

interface StoredConnection extends VpnConnection {
  link: string
}

interface StoredGroup extends VpnGroup {
  url?: string
}

interface Stored {
  connections: StoredConnection[]
  groups: StoredGroup[]
  activeId: string | null
}

interface VpnDeps {
  kv: KeyValueRepo
  vault: KeyVault
  corePath: () => string
  /** The person's choice of how much the VPN covers. */
  route: () => { scope: VpnScope; method: VpnMethod }
  /** Whether to move to another server when this one stops answering. */
  failover?: () => boolean
  /** Turning on first looks for the fastest working connection. */
  autoFastest: () => boolean
  /** Null where this desktop has no system proxy we know how to set. */
  systemProxy: SystemProxy | null
  /** Null where TUN isn't available. */
  tun: Tunnel | null
  /** Points every browser session at a proxy, or back to a direct connection. */
  applyProxy: (rules: string | null) => Promise<void>
  fetchText: (url: string) => Promise<string>
  /** Whether TOGGLE.md lets TUN work. Null when that couldn't be found out. */
  readToggle?: () => Promise<boolean | null>
  /** Changes the person's saved way of covering the whole computer. */
  setMethod?: (method: VpnMethod) => void
  /** A small page that answers with an empty 204, requested through each connection. */
  probeTarget: ProbeTarget
  /** The address the internet sees for this computer, asked outside the browser. Null if it couldn't be found. */
  traceIp?: () => Promise<string | null>
  /** False after "Remove VPN": Xray never starts until it's installed again. Missing means installed. */
  installed?: () => boolean
  onChange: () => void
}

/** Said when something asks for the VPN after "Remove VPN". */
export const VPN_REMOVED = 'The VPN is removed. Install it again in Settings or on sc://vpn to use it.'

/** Long enough for Windows and macOS to settle the new routes before checking them. */
const TUN_CHECK_DELAY_MS = 2000

/** The useful end of Xray's error, which is a chain of `outer > inner` messages. */
const coreReason = (output: string) => {
  const line = output.trim().split('\n').at(-1) ?? ''
  return line.includes(' > ') ? `${line.split(' > ').at(-1)!.trim().replace(/^./, (c) => c.toUpperCase())}.` : ''
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })

/** Milliseconds to open a connection to the server, or null. It proves the server answers, not that it carries traffic. */
export const pingHost = (host: string, port: number, timeout = PING_TIMEOUT_MS) =>
  new Promise<number | null>((resolve) => {
    const started = performance.now()
    const socket = connect({ host, port, timeout })
    const finish = (result: number | null) => {
      socket.destroy()
      resolve(result)
    }
    socket.once('connect', () => finish(Math.round(performance.now() - started)))
    socket.once('timeout', () => finish(null))
    socket.once('error', () => finish(null))
  })

/** The first of these to answer, or null once all have said no. */
export const firstAnswer = <T extends { ms: number | null }>(answers: Promise<T>[]) =>
  new Promise<T | null>((resolve) => {
    let left = answers.length
    if (left === 0) return resolve(null)
    for (const answer of answers)
      void answer.then((result) => {
        if (result.ms !== null) resolve(result)
        else if (--left === 0) resolve(null)
      })
  })

export interface ProbeTarget {
  host: string
  port: number
}

export const DEFAULT_PROBE: ProbeTarget = { host: 'cp.cloudflare.com', port: 80 }

const probeRequest = (path: string, { host, port }: ProbeTarget) => `GET ${path} HTTP/1.1\r\nHost: ${host}:${port}\r\nConnection: keep-alive\r\n\r\n`

/**
 * Runs `talk` over a socket. `finish(true)` resolves with the milliseconds since the start,
 * `finish(ms)` with that figure, and `finish(false)` with null. If the socket fails or the
 * deadline passes first, it resolves with whatever `fallback` was set to, null at first.
 */
function timedExchange(host: string, port: number, timeout: number, talk: (socket: Socket, finish: (result: boolean | number) => void, setFallback: (ms: number) => void) => void): Promise<number | null> {
  return new Promise((resolve) => {
    const started = performance.now()
    let fallback: number | null = null
    const socket = connect({ host, port })
    const timer = setTimeout(() => done(fallback), timeout)
    function done(result: number | null) {
      clearTimeout(timer)
      socket.destroy()
      resolve(result === null ? null : Math.max(1, Math.round(result)))
    }
    const finish = (result: boolean | number) => done(result === false ? null : result === true ? performance.now() - started : result)
    socket.once('error', () => done(fallback))
    socket.once('close', () => done(fallback))
    talk(socket, finish, (ms) => (fallback = ms))
  })
}

const isNoContent = (reply: Buffer) => /^HTTP\/1\.[01] 204/.test(reply.toString('latin1'))
const headersEnd = (reply: Buffer) => reply.includes('\r\n\r\n')

/**
 * Loads the test page twice over one open connection. The first load proves the connection
 * carries traffic, but its time includes the tunnel's handshakes and a DNS lookup, so it reads
 * far slower than the server really is. The second is a single round trip through the server,
 * which is what other ping tools report. If the server won't take a second request, the first
 * load's time stands. Only an exact empty 204 counts, so a block page doesn't pass.
 */
function twoLoads(socket: Socket, request: string, finish: (result: boolean | number) => void, setFallback: (ms: number) => void, started: number): (data: Buffer) => void {
  let reply = Buffer.alloc(0)
  let warmFrom = 0
  return (data) => {
    reply = Buffer.concat([reply, data])
    if (!headersEnd(reply) && reply.length < 4096) return
    if (!isNoContent(reply)) return finish(warmFrom > 0 ? performance.now() - started : false)
    if (warmFrom > 0) return finish(performance.now() - warmFrom)
    setFallback(performance.now() - started)
    reply = Buffer.alloc(0)
    warmFrom = performance.now()
    socket.write(request)
  }
}

/** Asks a SOCKS5 proxy for the test page, and times a second request through it. */
export function probeSocks(host: string, port: number, target: ProbeTarget, timeout: number): Promise<number | null> {
  const started = performance.now()
  return timedExchange(host, port, timeout, (socket, finish, setFallback) => {
    let stage = 0
    let reply = Buffer.alloc(0)
    const request = probeRequest('/generate_204', target)
    const loads = twoLoads(socket, request, finish, setFallback, started)
    socket.on('connect', () => socket.write(Buffer.from([5, 1, 0])))
    socket.on('data', (data) => {
      if (stage === 2) return loads(data)
      reply = Buffer.concat([reply, data])
      if (stage === 0 && reply.length >= 2) {
        if (reply[0] !== 5 || reply[1] !== 0) return finish(false)
        stage = 1
        reply = Buffer.alloc(0)
        const name = Buffer.from(target.host)
        socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([target.port >> 8, target.port & 255])]))
      } else if (stage === 1 && reply.length >= 5) {
        if (reply[1] !== 0) return finish(false)
        // The reply ends with the bound address, whose length depends on its type.
        const size = reply[3] === 4 ? 22 : reply[3] === 3 ? 7 + reply[4]! : 10
        if (reply.length < size) return
        stage = 2
        const rest = reply.subarray(size)
        if (rest.length > 0) loads(rest)
        socket.write(request)
      }
    })
  })
}

/** The same check for a plain proxy, which Chromium can use directly. */
function probeProxy(link: ParsedLink, target: ProbeTarget, timeout: number): Promise<number | null> {
  if (link.protocol === 'socks5') return probeSocks(link.host, link.port, target, timeout)
  const started = performance.now()
  return timedExchange(link.host, link.port, timeout, (socket, finish, setFallback) => {
    const request = probeRequest(`http://${target.host}:${target.port}/generate_204`, target)
    socket.on('connect', () => socket.write(request))
    socket.on('data', twoLoads(socket, request, finish, setFallback, started))
  })
}

/** The system proxy's values as we found them and as we left them. */
interface SavedProxy {
  before: string
  applied: string
}

/**
 * Sends traffic through a connection the person supplies. By default only browser sessions
 * are touched, so other apps are unaffected; they can choose to cover the whole computer.
 * Links hold passwords, so they're kept encrypted and never reach a renderer.
 */
export class VpnService {
  private healthTimer: ReturnType<typeof setTimeout> | undefined
  private healthMisses = 0
  /** How long to wait before looking again after a failover found nothing; 0 while things work. */
  private failoverBackoff = 0
  /** What a failover that found nowhere to go said, taken back once the server answers again. */
  private failoverNote: string | null = null
  /** Bumped whenever checking restarts, so a check still running from before is dropped. */
  private healthRound = 0
  private failingOver = false
  private store: Stored = { connections: [], groups: [], activeId: null }
  /** Settles once the saved connections have been decrypted. */
  readonly ready: Promise<void>
  private saving: Promise<void> = Promise.resolve()
  private stopped = false
  private enabled = false
  private connecting = false
  private error: string | null = null
  private core: ChildProcess | null = null
  /** Cores started to check connections. Each stops when its check ends, or with the browser. */
  private readonly checking = new Set<ChildProcess>()
  private tunnel: TunnelHandle | null = null
  private tunCheck: TunCheck | null = null
  private proxyWatcher: { stop: () => void } | null = null
  private pings: VpnPings = {}
  private progress: VpnPingProgress = { running: false, done: 0, total: 0 }
  /** Changes when a check starts or stops, so an old one can't report in. */
  private pingRun = 0
  /** Changes when a connection attempt is abandoned, so a password prompt left open can't connect later. */
  private startRun = 0
  /** Changes with each turning on or off, so one still under way when the person picks again leaves the newer one alone. */
  private attempt = 0
  /** Changes when the VPN is turned off, so whatever was still getting ready to turn it on (a check, a ping) doesn't. */
  private offs = 0

  constructor(private readonly deps: VpnDeps) {
    this.recoverSystemProxy()
    const left = this.deps.kv.get(CORE_KEY)
    this.deps.kv.delete(CORE_KEY)
    if (typeof left === 'number') void endLeftoverCore(left)
    this.ready = this.load().then((store) => {
      this.store = store
      this.deps.onChange()
    })
  }

  private async load(): Promise<Stored> {
    const empty: Stored = { connections: [], groups: [], activeId: null }
    const saved = this.deps.kv.get(KEY)
    if (typeof saved !== 'string') return empty
    try {
      return { ...empty, ...(JSON.parse(await this.deps.vault.decrypt(saved)) as Stored) }
    } catch {
      return empty
    }
  }

  /** Saves in order, and says so if the system can't encrypt rather than failing the change itself. */
  private save(): Promise<void> {
    const json = JSON.stringify(this.store)
    this.deps.onChange()
    this.saving = this.saving
      .then(() => this.deps.vault.encrypt(json))
      .then((sealed) => {
        // The database may have closed while this was encrypting.
        if (!this.stopped) this.deps.kv.set(KEY, sealed)
      })
      .catch(() => {
        this.error = "Your connections couldn't be saved securely, so they'll be gone when scTerra closes."
        this.deps.onChange()
      })
    return this.saving
  }

  private tunOff = false
  private toggleTimer: ReturnType<typeof setInterval> | undefined

  private unavailable(): VpnState['unavailable'] {
    return {
      proxy: this.deps.systemProxy ? null : "scTerra can't set the system proxy on this desktop.",
      tun: this.tunOff ? TUN_OFF_REASON : this.deps.tun ? null : process.platform === 'linux' ? 'TUN needs polkit (pkexec) to ask for your password.' : 'TUN is only available on Linux, Windows and macOS.'
    }
  }

  /** Whether the VPN is installed, which "Remove VPN" turns off. */
  installed(): boolean {
    return this.deps.installed?.() ?? true
  }

  /**
   * "Remove VPN": turns it off (system proxy and tunnel included), stops Xray and any checks, and
   * forgets the connections when asked. The caller hides the VPN's controls.
   */
  async uninstall(forget: boolean): Promise<void> {
    await this.ready
    this.stopPing()
    await this.applyEnabled(false)
    this.pings = {}
    if (forget) {
      this.store = { connections: [], groups: [], activeId: null }
      await this.save()
    }
    this.deps.onChange()
  }

  /** "Install VPN", after the caller has marked it installed: its controls come back with whatever was kept. */
  install(): void {
    this.error = null
    this.deps.onChange()
  }

  state(): VpnState {
    const { scope, method } = this.deps.route()
    return {
      installed: this.installed(),
      scope,
      method,
      unavailable: this.unavailable(),
      enabled: this.enabled,
      connecting: this.connecting,
      activeId: this.store.activeId,
      error: this.error,
      connections: this.store.connections.map(({ link: _link, ...connection }) => connection),
      groups: this.store.groups.map(({ id, name, subscription }) => ({ id, name, subscription })),
      pings: this.pings,
      tunCheck: this.tunnel ? this.tunCheck : null
    }
  }

  summary(): VpnSummary {
    const active = this.store.connections.find((connection) => connection.id === this.store.activeId)
    const installed = this.installed()
    return { installed, available: installed && this.store.connections.length > 0, enabled: this.enabled, connecting: this.connecting, name: active?.name ?? null, error: this.error }
  }

  private addLinks(lines: string[], groupId: string | null): VpnAddResult {
    const known = new Set(this.store.connections.map((connection) => connection.link))
    let added = 0
    let skipped = 0
    for (const link of lines) {
      const parsed = parseVpnLink(link)
      if (!parsed || this.store.connections.length >= MAX_CONNECTIONS) skipped++
      else if (!known.has(link)) {
        known.add(link)
        this.store.connections.push({ id: randomUUID(), name: parsed.name.slice(0, 120), protocol: parsed.protocol, host: parsed.host, port: parsed.port, groupId, link })
        added++
      }
    }
    return { added, skipped }
  }

  /** Takes pasted links. A web address with a path is treated as a subscription. */
  async add(text: string, groupId: string | null): Promise<VpnAddResult> {
    await this.ready
    const lines = splitVpnLinks(text)
    const subscriptions = lines.filter((line) => /^https?:\/\/[^/]+\/./i.test(line))
    const result = this.addLinks(lines.filter((line) => !subscriptions.includes(line)), groupId)
    for (const url of subscriptions) {
      const { added, skipped } = await this.subscribe(url, new URL(url).hostname)
      result.added += added
      result.skipped += skipped
    }
    this.store.activeId ??= this.store.connections[0]?.id ?? null
    await this.save()
    return result
  }

  async subscribe(url: string, name: string): Promise<VpnAddResult> {
    await this.ready
    if (!/^https?:\/\//i.test(url)) throw new Error('Use a web address for the subscription.')
    const text = await this.deps.fetchText(url)
    const group: StoredGroup = { id: randomUUID(), name: name.trim() || new URL(url).hostname, subscription: true, url }
    this.store.groups.push(group)
    const result = this.addLinks(splitVpnLinks(text), group.id)
    this.store.activeId ??= this.store.connections[0]?.id ?? null
    await this.save()
    return result
  }

  /** Replaces a subscription's connections with its current list. */
  async refresh(groupId: string): Promise<VpnAddResult> {
    await this.ready
    const group = this.store.groups.find((candidate) => candidate.id === groupId)
    if (!group?.url) throw new Error('This group has no subscription.')
    const lines = splitVpnLinks(await this.deps.fetchText(group.url))
    // An empty answer, or a hotel Wi-Fi's sign-in page in its place, mustn't take every connection away.
    if (!lines.some((line) => parseVpnLink(line)) && this.store.connections.some((connection) => connection.groupId === groupId)) throw new Error('The subscription sent no connections, so the ones you have were kept.')
    const active = this.store.connections.find((connection) => connection.id === this.store.activeId)
    // The one in use stays, so that a refresh doesn't pull it out from under the browser.
    this.store.connections = this.store.connections.filter((connection) => connection.groupId !== groupId || (connection === active && this.enabled))
    const result = this.addLinks(lines, groupId)
    // Connections get new ids here, so the chosen one is found again by its link.
    if (!this.store.connections.some((connection) => connection.id === this.store.activeId)) {
      this.store.activeId = (this.store.connections.find((connection) => connection.link === active?.link) ?? this.store.connections[0])?.id ?? null
    }
    await this.save()
    return result
  }

  async addGroup(name: string): Promise<string> {
    await this.ready
    const id = randomUUID()
    this.store.groups.push({ id, name, subscription: false })
    await this.save()
    return id
  }

  async renameGroup(id: string, name: string): Promise<void> {
    await this.ready
    const group = this.store.groups.find((candidate) => candidate.id === id)
    if (group) group.name = name
    await this.save()
  }

  /** A subscription's connections go with it; connections in a hand-made group stay, ungrouped. */
  async removeGroup(id: string): Promise<void> {
    await this.ready
    const group = this.store.groups.find((candidate) => candidate.id === id)
    this.store.groups = this.store.groups.filter((candidate) => candidate.id !== id)
    this.store.connections = this.store.connections.flatMap((connection) => {
      if (connection.groupId !== id) return [connection]
      return group?.subscription && connection.id !== this.store.activeId ? [] : [{ ...connection, groupId: null }]
    })
    await this.save()
  }

  async moveToGroup(id: string, groupId: string | null): Promise<void> {
    await this.ready
    const connection = this.store.connections.find((candidate) => candidate.id === id)
    if (connection) connection.groupId = groupId
    await this.save()
  }

  async remove(id: string): Promise<void> {
    await this.ready
    if (this.store.activeId === id) {
      await this.setEnabled(false)
      this.store.activeId = null
    }
    this.store.connections = this.store.connections.filter((connection) => connection.id !== id)
    this.store.activeId ??= this.store.connections[0]?.id ?? null
    await this.save()
  }

  async select(id: string): Promise<void> {
    await this.ready
    if (!this.store.connections.some((connection) => connection.id === id)) return
    this.store.activeId = id
    await this.save()
    if (this.enabled) await this.setEnabled(true)
  }

  pingProgress(): VpnPingProgress {
    return { ...this.progress }
  }

  stopPing(): void {
    this.pingRun++
    this.progress.running = false
  }

  /**
   * Checks each connection by loading a tiny page through it, because a server can accept a
   * connection and still carry nothing. Anything silent past `timeout` counts as failed, and
   * the check moves on. Results arrive in `pings` as they come in.
   */
  async ping(ids: string[], timeout = PING_TIMEOUT_MS): Promise<VpnPings> {
    if (!this.installed()) return {}
    const run = ++this.pingRun
    const wanted = new Set(ids)
    const queue = this.store.connections.filter((connection) => wanted.has(connection.id))
    this.progress = { running: true, done: 0, total: queue.length }
    const record = (id: string, result: number | null) => {
      if (run !== this.pingRun) return
      this.pings[id] = result
      this.progress.done++
    }
    const viaCore: { id: string; link: ParsedLink }[] = []
    const core = existsSync(this.deps.corePath())
    const reachable = async (connection: StoredConnection) => {
      const link = parseVpnLink(connection.link)
      if (!link || coreRefuses(link)) return record(connection.id, null)
      // A server that won't even take a connection needs no further testing.
      const reached = await pingHost(link.host, link.port, Math.min(timeout, TCP_CHECK_MS))
      if (reached === null) return record(connection.id, null)
      if (isDirectProxy(link) && link.protocol !== 'https' && link.protocol !== 'socks4') {
        return record(connection.id, await probeProxy(link, this.deps.probeTarget, timeout))
      }
      if (core) viaCore.push({ id: connection.id, link })
      else record(connection.id, reached)
    }
    await Promise.all(Array.from({ length: PING_AT_ONCE }, async () => {
      for (let next = queue.pop(); next && run === this.pingRun; next = queue.pop()) await reachable(next)
    }))
    while (viaCore.length > 0 && run === this.pingRun) await this.probeBatch(viaCore.splice(0, PROBE_BATCH), timeout, record)
    if (run === this.pingRun) this.progress.running = false
    this.deps.onChange()
    return this.pings
  }

  /** One core tests a whole batch. If a bad link stops it starting, the batch is split to find it. */
  private async probeBatch(items: { id: string; link: ParsedLink }[], timeout: number, record: (id: string, result: number | null) => void): Promise<void> {
    const ports = await Promise.all(items.map(() => freePort()))
    if (this.stopped) return
    const core = spawn(this.deps.corePath(), ['run', '-c', 'stdin:'], { stdio: ['pipe', 'ignore', 'ignore'] })
    this.checking.add(core)
    let exited = false
    const gone = () => {
      exited = true
      this.checking.delete(core)
    }
    core.on('exit', gone)
    core.on('error', gone)
    core.stdin?.on('error', () => undefined)
    core.stdin?.end(JSON.stringify(xrayTestConfig(items.map(({ link }, index) => ({ link, port: ports[index]! })))))
    const deadline = Date.now() + CORE_START_MS
    let ready = false
    while (!exited && !ready && Date.now() < deadline) {
      ready = (await pingHost('127.0.0.1', ports[0]!, 300)) !== null
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (!ready) {
      core.kill()
      if (items.length === 1 || this.stopped) return record(items[0]!.id, null)
      const middle = Math.ceil(items.length / 2)
      await this.probeBatch(items.slice(0, middle), timeout, record)
      await this.probeBatch(items.slice(middle), timeout, record)
      return
    }
    await Promise.all(items.map(async ({ id }, index) => record(id, await probeSocks('127.0.0.1', ports[index]!, this.deps.probeTarget, timeout))))
    core.kill()
  }

  /** Holds pages back at startup until `connectAtStart` settles, so nothing slips out before the VPN is up. */
  holdPages(): Promise<void> {
    return this.deps.applyProxy(HOLD_RULE)
  }

  /** A failure stays closed, as someone who asked to always connect shouldn't silently browse without it. */
  async connectAtStart(): Promise<void> {
    await this.ready
    if (!this.installed() || !this.store.connections.some((connection) => connection.id === this.store.activeId)) return this.deps.applyProxy(null)
    const offs = this.offs
    await this.turnOn()
    // Turned off while it was connecting: the person's own choice, so pages aren't held.
    if (this.enabled || offs !== this.offs) return
    const reason = this.error
    await this.deps.applyProxy(HOLD_RULE)
    this.enabled = true
    this.error = `${reason ?? "The VPN didn't connect."} Pages won’t load until you turn the VPN off or pick another connection.`
    this.deps.onChange()
  }

  /**
   * "Use starting VPN connection": adds the Default list if it isn't there yet (or refreshes it when
   * it's empty), checks which of its servers really carry traffic, and connects through the fastest
   * one that starts. Free public servers come and go, so a few are tried in turn.
   */
  async useDefault(): Promise<void> {
    await this.ready
    if (!this.installed()) {
      this.error = VPN_REMOVED
      return this.deps.onChange()
    }
    this.error = null
    this.connecting = true
    this.deps.onChange()
    const offs = this.offs
    try {
      let group = this.store.groups.find((candidate) => candidate.url === DEFAULT_VPN_URL)
      if (!group) {
        await this.subscribe(DEFAULT_VPN_URL, DEFAULT_VPN_NAME)
        group = this.store.groups.find((candidate) => candidate.url === DEFAULT_VPN_URL)
      } else if (!this.store.connections.some((connection) => connection.groupId === group!.id)) await this.refresh(group.id)
      const candidates = this.store.connections.filter((connection) => connection.groupId === group?.id).slice(0, FASTEST_LIMIT)
      if (candidates.length === 0) throw new Error("The starting VPN list is empty right now. Try again later, or add a connection of your own.")
      this.connecting = true
      this.deps.onChange()
      const pings = await this.ping(candidates.map(({ id }) => id))
      const working = byPing(candidates, pings).filter((connection) => pings[connection.id])
      if (working.length === 0) throw new Error("None of the starting VPN servers answered just now. Try again in a while, or add a connection of your own.")
      for (const connection of working.slice(0, DEFAULT_TRIES)) {
        if (offs !== this.offs) return
        this.store.activeId = connection.id
        await this.save()
        await this.setEnabled(true)
        if (this.enabled) return
      }
    } catch (error) {
      this.error = error instanceof Error ? error.message : "The starting VPN didn't connect."
    } finally {
      this.connecting = false
      this.deps.onChange()
    }
  }

  /** Whether the only connections are the starting ones, which are picked afresh each time. */
  onlyDefault(): boolean {
    const group = this.store.groups.find((candidate) => candidate.url === DEFAULT_VPN_URL)
    return !!group && this.store.connections.every((connection) => connection.groupId === group.id)
  }

  /** What the on switch does: picks a connection if asked to, then connects. */
  async turnOn(): Promise<void> {
    if (!this.installed()) return this.setEnabled(true)
    const offs = this.offs
    if (this.deps.autoFastest()) await this.pickFastest()
    if (offs === this.offs) await this.setEnabled(true)
  }

  /** Within the current connection's group, as a free list can be huge and some groups are kept apart on purpose. */
  private async pickFastest(): Promise<void> {
    const active = this.store.connections.find((connection) => connection.id === this.store.activeId)
    const candidates = this.store.connections.filter((connection) => connection.groupId === (active?.groupId ?? null)).slice(0, FASTEST_LIMIT)
    if (candidates.length < 2) return
    this.connecting = true
    this.deps.onChange()
    const pings = await this.ping(candidates.map(({ id }) => id))
    const best = byPing(candidates, pings)[0]
    if (best && pings[best.id]) {
      this.store.activeId = best.id
      await this.save()
    }
  }

  /** Reads TOGGLE.md. If that fails or makes no sense, nothing changes, so a network problem can't take TUN away. */
  async checkTunToggle(): Promise<void> {
    const allowed = await this.deps.readToggle?.().catch(() => null)
    if (allowed === null || allowed === undefined) return
    const changed = this.tunOff === allowed
    this.tunOff = !allowed
    if (this.tunOff) await this.leaveTun()
    if (changed) this.deps.onChange()
  }

  /** Moves someone using TUN to the system proxy, and reconnects them if they were connected. */
  private async leaveTun(): Promise<void> {
    const { scope, method } = this.deps.route()
    if (method !== 'tun') return
    this.deps.setMethod?.('proxy')
    if (scope !== 'computer' || !this.enabled) return
    await this.applyEnabled(true)
    if (!this.error) this.error = TUN_SWITCHED_NOTE
  }

  /**
   * Once connected, checks whether the server still answers: every second, at once after a first
   * miss, and after a failover that found nowhere to go, later and later (`FAILOVER_BACKOFF_MAX_MS`).
   * Only with failover on.
   */
  private syncHealthTimer(): void {
    clearTimeout(this.healthTimer)
    this.healthTimer = undefined
    this.healthMisses = 0
    this.failoverBackoff = 0
    const round = ++this.healthRound
    if (!this.enabled || !this.deps.failover?.()) return
    const next = (delay: number) => {
      this.healthTimer = setTimeout(() => {
        void this.checkHealth().then((wait) => {
          if (round === this.healthRound && this.enabled) next(wait)
        })
      }, delay)
      this.healthTimer.unref?.()
    }
    next(HEALTH_EVERY_MS)
  }

  /** For the setting changing while connected: checking starts or stops at once. */
  failoverChanged(): void {
    this.syncHealthTimer()
  }

  private activeConnection() {
    return this.store.connections.find((connection) => connection.id === this.store.activeId)
  }

  /** Checks the server once, failing over if it's gone, and says how long to wait before the next check. */
  private async checkHealth(): Promise<number> {
    const parsed = this.enabled && !this.connecting && !this.failingOver && this.activeConnection() ? parseVpnLink(this.activeConnection()!.link) : null
    if (!parsed) return HEALTH_EVERY_MS
    if ((await pingHost(parsed.host, parsed.port, HEALTH_TIMEOUT_MS)) !== null) {
      this.healthMisses = 0
      this.failoverBackoff = 0
      if (this.failoverNote && this.error === this.failoverNote) {
        this.error = null
        this.deps.onChange()
      }
      this.failoverNote = null
      return HEALTH_EVERY_MS
    }
    // A first miss is looked at again at once, so a dead server is noticed within a few seconds.
    if (++this.healthMisses < HEALTH_MISSES) return 0
    if ((await this.failOver()) !== 'nowhere') {
      this.failoverBackoff = 0
      return HEALTH_EVERY_MS
    }
    this.failoverBackoff = Math.min(FAILOVER_BACKOFF_MAX_MS, Math.max(HEALTH_EVERY_MS * 2, this.failoverBackoff * 2))
    return this.failoverBackoff
  }

  /** A failover's error, told to the pages only when it says something new. */
  private sayError(message: string): void {
    this.failoverNote = message
    if (this.error === message) return
    this.error = message
    this.deps.onChange()
  }

  /**
   * Moves to the quickest answering server in the same group: all are asked at once, and the first
   * to answer is used, so a move takes about as long as that one answer. If it doesn't start, the
   * next quickest are tried. If none answers, stays closed and says so. A whole-computer connection
   * that would ask for a password to start again stays where it is and says so instead, as nobody
   * asked for that prompt. 'moved' or 'back' (the server answered after all) mean things work;
   * 'nowhere' that they don't, and the next look waits.
   */
  async failOver(): Promise<'moved' | 'back' | 'nowhere'> {
    const dead = this.activeConnection()
    if (!dead || this.failingOver || this.connecting || !this.deps.failover?.()) return 'back'
    this.failingOver = true
    this.healthMisses = 0
    const offs = this.offs
    try {
      const { scope, method } = this.deps.route()
      if (scope === 'computer' && method === 'tun' && (await this.deps.tun?.asks?.().catch(() => true))) {
        const parsed = parseVpnLink(dead.link)
        if (parsed && (await pingHost(parsed.host, parsed.port, FAILOVER_TIMEOUT_MS)) !== null) return 'back'
        this.sayError(`${dead.name} stopped answering. Moving to another server would ask for your password, so scTerra waited: pick another server, or turn on Remember admin rights in Settings › About to let it move by itself.`)
        return 'nowhere'
      }
      const others = this.store.connections.filter((connection) => connection.id !== dead.id && connection.groupId === dead.groupId).slice(0, FAILOVER_LIMIT)
      const answers = others.map((connection) => {
        const parsed = parseVpnLink(connection.link)
        return (parsed ? pingHost(parsed.host, parsed.port, FAILOVER_TIMEOUT_MS) : Promise.resolve(null)).then((ms) => ({ connection, ms }))
      })
      const first = await firstAnswer(answers)
      const tried = new Set<string>()
      for (let attempt = 0; attempt < FAILOVER_TRIES; attempt++) {
        const best =
          attempt === 0
            ? first?.connection
            : (await Promise.all(answers))
                .filter((answer) => answer.ms !== null && !tried.has(answer.connection.id))
                .sort((a, b) => a.ms! - b.ms!)[0]?.connection
        // Turned off while it looked for another server: it stays off.
        if (offs !== this.offs) return 'back'
        if (!best) break
        tried.add(best.id)
        this.store.activeId = best.id
        await this.save()
        if (offs !== this.offs) return 'back'
        await this.applyEnabled(true, { stayClosed: true })
        if (this.enabled) {
          this.error = `${dead.name} stopped answering, so scTerra moved to ${best.name}.`
          this.deps.onChange()
          return 'moved'
        }
      }
      if (tried.size > 0) return 'nowhere'
      // A blip on this computer's own connection reaches every server, so the one in use gets one more look.
      const parsed = parseVpnLink(dead.link)
      if (this.enabled && parsed && (await pingHost(parsed.host, parsed.port, FAILOVER_TIMEOUT_MS)) !== null) return 'back'
      this.sayError(`${dead.name} stopped answering, and no other server in its group did either.`)
      return 'nowhere'
    } finally {
      this.failingOver = false
    }
  }

  private syncToggleTimer(): void {
    this.syncHealthTimer()
    if (!this.enabled) {
      clearInterval(this.toggleTimer)
      this.toggleTimer = undefined
    } else if (!this.toggleTimer) {
      this.toggleTimer = setInterval(() => {
        if (this.enabled) void this.checkTunToggle()
        else this.syncToggleTimer()
      }, TUN_TOGGLE_EVERY_MS)
      this.toggleTimer.unref?.()
    }
  }

  /** Looks at TOGGLE.md once when turning on. If that fails, it just carries on and connects. */
  async setEnabled(on: boolean): Promise<void> {
    if (!on) {
      this.offs++
      return this.applyEnabled(false)
    }
    if (!this.installed()) {
      this.error = VPN_REMOVED
      return this.deps.onChange()
    }
    this.connecting = true
    this.deps.onChange()
    const before = this.deps.route().method
    const offs = this.offs
    await this.checkTunToggle()
    if (offs !== this.offs) return
    const moved = before === 'tun' && this.deps.route().method !== 'tun'
    await this.applyEnabled(true)
    if (moved && !this.error) {
      this.error = TUN_SWITCHED_NOTE
      this.deps.onChange()
    }
  }

  private async applyEnabled(wanted: boolean, { stayClosed = false }: { stayClosed?: boolean } = {}): Promise<void> {
    // Nothing reaches Xray once the VPN is removed, failover included.
    const on = wanted && this.installed()
    const attempt = ++this.attempt
    /** Turned off, or another server picked, while this one was starting: what's running now is that one's. */
    const overtaken = () => attempt !== this.attempt
    this.error = null
    await this.stopEverything()
    if (overtaken()) return
    if (!on) {
      this.enabled = false
      this.connecting = false
      this.syncToggleTimer()
      await this.deps.applyProxy(null)
      this.deps.onChange()
      return
    }
    const active = this.store.connections.find((connection) => connection.id === this.store.activeId)
    const parsed = active && parseVpnLink(active.link)
    if (!parsed) {
      this.error = 'Choose a connection first.'
      this.connecting = false
      this.deps.onChange()
      return
    }
    this.connecting = true
    this.deps.onChange()
    try {
      const { scope, method } = this.deps.route()
      const rules =
        scope === 'computer'
          ? await (method === 'tun' ? this.startTunnel(parsed) : this.startSystemProxy(parsed))
          : isDirectProxy(parsed)
            ? proxyRule(parsed)
            : await this.startCore((port) => xrayConfig(parsed, port))
      if (overtaken()) return
      await this.deps.applyProxy(rules)
      if (!overtaken()) this.enabled = true
    } catch (error) {
      if (overtaken()) return
      await this.stopEverything()
      this.enabled = false
      // Nobody is at the controls during a failover, so a failure must not quietly go direct.
      await this.deps.applyProxy(stayClosed ? HOLD_RULE : null)
      this.error = error instanceof Error ? error.message : "That connection didn't start."
    } finally {
      if (!overtaken()) {
        this.connecting = false
        this.syncToggleTimer()
        this.deps.onChange()
      }
    }
  }

  /** The core carries every whole-computer connection, and has no way to speak SOCKS4. */
  private checkCoreCanCarry(link: ParsedLink): void {
    if (link.protocol === 'socks4') throw new Error("SOCKS4 servers can't cover the whole computer. Pick another connection, or use just the browser.")
    if (coreRefuses(link)) throw new Error("This connection can't cover the whole computer, because it has no encryption.")
    if (!existsSync(this.deps.corePath())) throw new Error('The VPN core is missing from this build.')
  }

  private async startSystemProxy(link: ParsedLink): Promise<string> {
    const proxy = this.deps.systemProxy
    if (!proxy) throw new Error(this.unavailable().proxy!)
    this.checkCoreCanCarry(link)
    const httpPort = await freePort()
    const cancelled = this.startRun
    const rules = await this.startCore((socksPort) => xrayComputerConfig(link, { socksPort, httpPort }))
    if (cancelled !== this.startRun) throw new Error('Cancelled.')
    const ports: ProxyPorts = { host: '127.0.0.1', httpPort, socksPort: Number(rules.split(':').at(-1)) }
    // Saved first, so that a crash part way through can still be put right. One left from a putting back that
    // failed is still the person's own: what's set now would be scTerra's, on a port that's gone.
    const before = this.savedProxy()?.before ?? proxy.read()
    this.deps.kv.set(RESTORE_KEY, JSON.stringify({ before, applied: '' } satisfies SavedProxy))
    proxy.apply(ports)
    this.deps.kv.set(RESTORE_KEY, JSON.stringify({ before, applied: proxy.read() } satisfies SavedProxy))
    this.proxyWatcher = proxy.watchForCrash(before)
    return rules
  }

  /** Puts the system proxy back as it was found. Runs at shutdown too, so it can't wait. */
  private releaseSystemProxy(): void {
    // With no watcher nothing of ours is on, unless starting or an earlier putting back failed part way.
    if (!this.proxyWatcher) return this.recoverSystemProxy()
    this.proxyWatcher.stop()
    this.proxyWatcher = null
    const saved = this.savedProxy()
    if (saved) this.putBack(saved.before)
  }

  private savedProxy(): SavedProxy | null {
    const saved = this.deps.kv.get(RESTORE_KEY)
    if (typeof saved !== 'string') return null
    try {
      return JSON.parse(saved) as SavedProxy
    } catch {
      return null
    }
  }

  /** What was saved stays until it's really back, so the next try (or the next start) can still do it. */
  private putBack(before: string): void {
    const { kv, systemProxy } = this.deps
    try {
      systemProxy?.restore(before)
    } catch {
      this.error = "Your system proxy couldn't be put back, so check it in your network settings."
      try {
        // Some of it may be back already, so this is how to tell it's still what scTerra left.
        if (systemProxy) return kv.set(RESTORE_KEY, JSON.stringify({ before, applied: systemProxy.read() } satisfies SavedProxy))
      } catch {
        // It can't even be read, so there's nothing to go by later.
      }
    }
    kv.delete(RESTORE_KEY)
  }

  /** After a crash or a putting back that failed, only undoes our own change: the person may have set something else since. */
  private recoverSystemProxy(): void {
    const saved = this.savedProxy()
    if (!saved) return this.deps.kv.delete(RESTORE_KEY)
    try {
      const current = this.deps.systemProxy?.read()
      if (current !== undefined && (saved.applied === '' || current === saved.applied)) return this.putBack(saved.before)
    } catch {
      // Nothing more can be done, and it shouldn't stop the browser starting.
    }
    this.deps.kv.delete(RESTORE_KEY)
  }

  private async startTunnel(link: ParsedLink): Promise<string> {
    const tun = this.deps.tun
    if (!tun || this.tunOff) throw new Error(this.unavailable().tun!)
    this.checkCoreCanCarry(link)
    const socksPort = await freePort()
    const cancelled = this.startRun
    // Looked up now, as DNS itself goes through the connection once the routes change. The
    // address the internet sees is asked for now too, to compare with once TUN is up.
    const before = this.deps.traceIp ? this.deps.traceIp().catch(() => null) : Promise.resolve(null)
    const serverAddress = await tun.resolve(link.host)
    if (cancelled !== this.startRun) throw new Error('Cancelled.')
    const handle = await tun.start({
      corePath: this.deps.corePath(),
      config: (device) => xrayComputerConfig(link, { socksPort, tun: { ...device, serverAddress } }),
      onExit: () => {
        if (this.tunnel !== handle) return
        this.tunnel = null
        this.error = 'The connection stopped. Other apps are back on your normal connection, and pages won’t load in scTerra until you turn the VPN off or pick another connection.'
        this.deps.onChange()
      },
      isCancelled: () => cancelled !== this.startRun
    })
    this.tunnel = handle
    this.tunCheck = this.deps.traceIp ? { state: 'checking' } : null
    if (this.deps.traceIp) void this.checkTunnel(handle, await before)
    return `socks5://127.0.0.1:${socksPort}`
  }

  /** Sees whether the address other apps show the internet changed once TUN came up. */
  private async checkTunnel(handle: TunnelHandle, before: string | null): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, TUN_CHECK_DELAY_MS))
    const after = await this.deps.traceIp!().catch(() => null)
    if (this.tunnel !== handle) return
    this.tunCheck = !after ? { state: 'unknown' } : before && before === after ? { state: 'leaking', ip: after } : before ? { state: 'through', ip: after } : { state: 'unknown' }
    this.deps.onChange()
  }

  private async startCore(config: (port: number) => unknown): Promise<string> {
    const path = this.deps.corePath()
    if (!existsSync(path)) throw new Error('The VPN core is missing from this build, so only plain proxies work.')
    const cancelled = this.startRun
    const port = await freePort()
    if (cancelled !== this.startRun) throw new Error('Cancelled.')
    const core = spawn(path, ['run', '-c', 'stdin:'], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.core = core
    if (core.pid) this.deps.kv.set(CORE_KEY, core.pid)
    let output = ''
    // Xray reports a refused config on stdout.
    const collect = (data: Buffer) => (output = (output + data.toString()).slice(-400))
    core.stdout?.on('data', collect)
    core.stderr?.on('data', collect)
    core.on('error', () => undefined)
    core.on('exit', () => {
      if (this.core !== core) return
      this.core = null
      this.deps.kv.delete(CORE_KEY)
      // The browser's proxy stays pointed at the closed port, so pages fail rather than leaking
      // out directly. Other apps go back to normal, as they'd otherwise lose the internet.
      const covered = this.proxyWatcher !== null
      this.releaseSystemProxy()
      this.error = covered
        ? 'The connection stopped. Other apps are back on your normal connection, and pages won’t load in scTerra until you turn the VPN off or pick another connection.'
        : 'The connection stopped. Pages won’t load until you turn the VPN off or pick another connection.'
      this.deps.onChange()
      void this.failOver()
    })
    core.stdin?.on('error', () => undefined)
    core.stdin?.end(JSON.stringify(config(port)))
    const deadline = Date.now() + CORE_START_MS
    while (Date.now() < deadline) {
      if (this.core !== core) throw new Error(`That connection didn't start. ${coreReason(output)}`.trim())
      const answers = (await pingHost('127.0.0.1', port, 300)) !== null
      if (answers && this.core === core) return `socks5://127.0.0.1:${port}`
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
    throw new Error("That connection didn't start in time.")
  }

  private stopCore(): void {
    const core = this.core
    this.core = null
    if (!core) return
    core.kill()
    this.deps.kv.delete(CORE_KEY)
  }

  private async stopEverything(): Promise<void> {
    this.startRun++
    this.releaseSystemProxy()
    this.stopCore()
    const tunnel = this.tunnel
    this.tunnel = null
    await tunnel?.stop()
  }

  /** Closes everything with the browser, so nothing is left listening or pointing at a closed port. */
  stop(): void {
    clearInterval(this.toggleTimer)
    clearTimeout(this.healthTimer)
    this.healthRound++
    this.stopped = true
    this.releaseSystemProxy()
    this.stopCore()
    // A check under way would otherwise leave its core running after the browser has gone, still
    // listening and still signed in to the servers it was checking.
    this.pingRun++
    for (const core of this.checking) core.kill()
    this.checking.clear()
    // The tunnel removes its own routes once this end of its pipe closes.
    void this.tunnel?.stop()
  }
}

/** The bundled core, or the one fetched for development. */
export function xrayPath(resourcesPath: string, appPath: string, packaged: boolean): string {
  if (process.env.SCB_XRAY) return process.env.SCB_XRAY
  const name = process.platform === 'win32' ? 'xray.exe' : 'xray'
  return packaged ? join(resourcesPath, 'xray', name) : join(appPath, 'resources', 'xray', name)
}

/** Someone with connections of their own gets theirs turned on; anyone else gets the starting one. */
export async function useVpnForAi(vpn: VpnService): Promise<VpnSummary> {
  await vpn.ready
  if (!vpn.installed()) return { ...vpn.summary(), error: VPN_REMOVED }
  if (!vpn.summary().enabled) {
    if (vpn.summary().available && !vpn.onlyDefault()) await vpn.turnOn()
    else await vpn.useDefault()
  }
  return vpn.summary()
}
