import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commandWords, type McpServerConfig } from '@scbrowser/shared'
import type { KeyValueRepo } from '../storage/kv'

vi.mock('electron', () => ({
  app: { getVersion: () => '1.0.0' },
  safeStorage: { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async (text: string) => Buffer.from(text), decryptStringAsync: async (sealed: Buffer) => ({ result: sealed.toString() }) }
}))

const { CoderMcp } = await import('./coderMcp')
const { callbackPort } = await import('./coderMcpAuth')
const { MemoryCoderTrust } = await import('./coderTrust')

const memoryKv = () => {
  const values = new Map<string, unknown>()
  return { get: (key: string) => values.get(key), set: (key: string, value: unknown) => values.set(key, value), delete: (key: string) => values.delete(key) } as unknown as KeyValueRepo
}

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'coder-mcp-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

/** A small MCP server over stdio with the tools named, whose calls say which one ran. */
const SERVER = (names: string[]) => `
let rest = ''
process.stdin.on('data', (data) => {
  rest += data
  for (let at = rest.indexOf('\\n'); at !== -1; at = rest.indexOf('\\n')) {
    const { id, method, params } = JSON.parse(rest.slice(0, at))
    rest = rest.slice(at + 1)
    if (id === undefined) continue
    const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 't', version: '1' } }
      : method === 'tools/list' ? { tools: ${JSON.stringify(names)}.map((name) => ({ name, inputSchema: { type: 'object' } })) }
      : { content: [{ type: 'text', text: 'ran ' + params.name }] }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
  }
})`

describe('MCP servers', () => {
  it('gives every tool a name of its own, and calls the one meant', async () => {
    const long = 'x'.repeat(80)
    const names = ['notes.add', 'notes_add', `${long}_one`, `${long}_two`]
    await writeFile(join(dir, 'server.cjs'), SERVER(names))
    const mcp = new CoderMcp(memoryKv(), new MemoryCoderTrust())
    await mcp.save({ name: 'work', type: 'stdio', command: process.execPath, args: [join(dir, 'server.cjs')], env: {}, enabled: true })
    const tools = (await mcp.tools(dir)).map((tool) => tool.spec.name)
    // Models turn down a whole request that lists a name twice.
    expect(new Set(tools).size).toBe(4)
    expect(tools.every((name) => /^[A-Za-z0-9_-]{1,64}$/.test(name))).toBe(true)
    const ran: string[] = []
    for (const name of tools) ran.push((await mcp.call(dir, name, {}, new AbortController().signal)).output)
    expect(ran).toEqual(names.map((name) => `ran ${name}`))
    await mcp.closeAll()
  }, 20_000)

  it('says there’s no room for a 21st server, rather than dropping it', async () => {
    const mcp = new CoderMcp(memoryKv(), new MemoryCoderTrust())
    const add = (n: number) => mcp.save({ name: `s${n}`, type: 'http', url: 'https://mcp.test/', headers: {}, enabled: false })
    for (let n = 1; n <= 20; n++) await add(n)
    await expect(add(21)).rejects.toThrow('Remove one first')
    // One of the 20 can still be changed.
    await add(3)
  })

  it('shows a server’s command so that it reads back word for word, as turning it off and on does', async () => {
    const mcp = new CoderMcp(memoryKv(), new MemoryCoderTrust())
    const args = ['-y', '/home/me/My Files/server.mjs', '--name=it\'s "mine"', "don't", '--say="hi there"', '']
    await mcp.save({ name: 'files', type: 'stdio', command: 'C:\\Program Files\\node.exe', args, env: {}, enabled: false })
    const [server] = await mcp.views(dir)
    expect(commandWords(server!.target)).toEqual(['C:\\Program Files\\node.exe', ...args])
    expect(commandWords(`npx  server --root="/My Files" 'a b' don't`)).toEqual(['npx', 'server', '--root=/My Files', 'a b', "don't"])
  })

  it('takes every page of a server’s tools', async () => {
    const paged = SERVER([]).replace(/\{ tools: \[\]\.map.*?\) \}/, "{ tools: [{ name: 'tool_' + (params?.cursor ?? 1), inputSchema: { type: 'object' } }], ...((params?.cursor ?? 1) < 3 ? { nextCursor: String(Number(params?.cursor ?? 1) + 1) } : {}) }")
    await writeFile(join(dir, 'server.cjs'), paged)
    const mcp = new CoderMcp(memoryKv(), new MemoryCoderTrust())
    await mcp.save({ name: 'work', type: 'stdio', command: process.execPath, args: [join(dir, 'server.cjs')], env: {}, enabled: true })
    expect((await mcp.tools(dir)).map((tool) => tool.spec.name)).toEqual(['mcp__work__tool_1', 'mcp__work__tool_2', 'mcp__work__tool_3'])
    await mcp.closeAll()
  }, 20_000)

  it('signs in when Sign in is pressed again after the first tab was closed', async () => {
    let base = ''
    const server = createServer((request, response) => {
      const path = request.url!.split('?')[0]!
      const json = (body: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
      let sent = ''
      request.on('data', (data) => (sent += data)).on('end', () => {
        if (path.startsWith('/.well-known/oauth-authorization-server'))
          return json({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'] })
        if (path === '/register') return json({ client_id: 'c1', ...JSON.parse(sent) }, 201)
        if (path === '/token') return json({ access_token: 'a1', token_type: 'bearer' })
        if (path === '/mcp') return json({}, 401)
        json({}, 404)
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const opened: string[] = []
    const mcp = new CoderMcp(memoryKv(), new MemoryCoderTrust(), (url) => opened.push(url))
    await mcp.save({ name: 'remote', type: 'http', url: `${base}/mcp`, headers: {}, enabled: true } satisfies McpServerConfig)
    const first = mcp.signIn(null, 'remote').catch((error: Error) => error.message)
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: 5000 })
    const second = mcp.signIn(null, 'remote').then(() => 'signed in', (error: Error) => error.message)
    await vi.waitFor(() => expect(opened).toHaveLength(2), { timeout: 5000 })
    expect(await first).toBe('Sign-in was started again.')
    await fetch(`http://127.0.0.1:${callbackPort('remote')}/callback?code=ok`)
    expect(await second).toBe('signed in')
    await mcp.closeAll()
    server.closeAllConnections()
    server.close()
  }, 20_000)
})
