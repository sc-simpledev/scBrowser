import { spawn, type ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { commandEnv, findProgram, killTree, startable, ToolError } from './coderTools'

/** A language server for some file extensions: the program, how to start it, and the language id it expects. */
interface ServerKind {
  id: string
  extensions: string[]
  language: (ext: string) => string
  programs: { name: string; args: string[] }[]
}

const KINDS: ServerKind[] = [
  {
    id: 'typescript',
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'],
    language: (ext) => (ext.startsWith('.t') || ext.startsWith('.mt') || ext.startsWith('.ct') ? (ext === '.tsx' ? 'typescriptreact' : 'typescript') : ext === '.jsx' ? 'javascriptreact' : 'javascript'),
    programs: [{ name: 'typescript-language-server', args: ['--stdio'] }]
  },
  { id: 'python', extensions: ['.py'], language: () => 'python', programs: [{ name: 'pyright-langserver', args: ['--stdio'] }, { name: 'basedpyright-langserver', args: ['--stdio'] }, { name: 'pylsp', args: [] }] },
  { id: 'go', extensions: ['.go'], language: () => 'go', programs: [{ name: 'gopls', args: [] }] },
  { id: 'rust', extensions: ['.rs'], language: () => 'rust', programs: [{ name: 'rust-analyzer', args: [] }] }
]

const REQUEST_MS = 30_000
const IDLE_MS = 10 * 60_000
const MAX_RESULTS = 60

/**
 * A file's address in one form. Servers write the same file their own way: VS Code's library escapes
 * more than Node does, as in `file:///c%3A/app/%28shop%29/page.ts` for `file:///C:/app/(shop)/page.ts`.
 */
export function sameUri(uri: string): string {
  try {
    return decodeURIComponent(uri).replace(/^file:\/\/\/([A-Za-z]):/, (_match, drive: string) => `file:///${drive.toLowerCase()}:`)
  } catch {
    return uri
  }
}

export type LspAction = 'definition' | 'references' | 'hover' | 'symbols'

/** One language server for one project, spoken to over JSON-RPC on its standard input and output. */
class Server {
  private readonly child: ChildProcess
  private buffer = Buffer.alloc(0)
  private next = 1
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private readonly opened = new Map<string, number>()
  /** The latest problems the server published for each file, and who's waiting to hear. */
  private readonly published = new Map<string, Diagnostic[]>()
  private readonly listeners = new Set<(uri: string) => void>()
  readonly ready: Promise<void>
  lastUsed = Date.now()
  dead = false

  constructor(
    readonly root: string,
    readonly kind: ServerKind,
    program: string,
    args: string[]
  ) {
    // On Windows a server from npm is a .cmd, which only cmd can start.
    const launch = startable(program, args)
    this.child = spawn(launch.file, launch.args, { cwd: root, env: commandEnv(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, windowsVerbatimArguments: launch.windowsVerbatimArguments })
    this.child.on('exit', () => this.fail('The language server stopped.'))
    this.child.on('error', () => this.fail('The language server couldn’t start.'))
    // Writing to a server that has just died fails with EPIPE, which unheard would crash the app.
    this.child.stdin!.on('error', () => this.fail('The language server stopped.'))
    this.child.stdout!.on('data', (chunk: Buffer) => this.read(chunk))
    this.ready = this.request('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'project' }],
      capabilities: { textDocument: { hover: { contentFormat: ['plaintext', 'markdown'] }, definition: {}, references: {}, documentSymbol: { hierarchicalDocumentSymbolSupport: true }, publishDiagnostics: {} } }
    }).then(
      () => this.notify('initialized', {}),
      (error: Error) => {
        // One that never got going is of no use to the next question, which starts another.
        this.stop()
        throw error
      }
    )
  }

  private fail(message: string): void {
    this.dead = true
    for (const waiting of this.pending.values()) waiting.reject(new ToolError(message))
    this.pending.clear()
  }

  private send(message: object): void {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }), 'utf8')
    this.child.stdin!.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body]))
  }

  private read(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    for (;;) {
      const end = this.buffer.indexOf('\r\n\r\n')
      if (end === -1) return
      const length = Number(/Content-Length: *(\d+)/i.exec(this.buffer.subarray(0, end).toString('ascii'))?.[1] ?? NaN)
      if (!Number.isFinite(length)) {
        // A header without a length can never be read past: drop it, or every answer after it
        // would wait here until its request timed out.
        this.buffer = this.buffer.subarray(end + 4)
        continue
      }
      if (this.buffer.length < end + 4 + length) return
      const body = this.buffer.subarray(end + 4, end + 4 + length).toString('utf8')
      this.buffer = this.buffer.subarray(end + 4 + length)
      let message: { id?: number; method?: string; params?: { uri?: string; diagnostics?: Diagnostic[] }; result?: unknown; error?: { message?: string } }
      try {
        message = JSON.parse(body)
      } catch {
        continue
      }
      // Requests from the server (configuration, progress) get an empty answer so it carries on.
      if (message.method && message.id !== undefined) {
        this.send({ id: message.id, result: message.method === 'workspace/configuration' ? [] : null })
        continue
      }
      if (message.method === 'textDocument/publishDiagnostics' && typeof message.params?.uri === 'string') {
        const about = sameUri(message.params.uri)
        this.published.set(about, Array.isArray(message.params.diagnostics) ? message.params.diagnostics : [])
        for (const listener of this.listeners) listener(about)
        continue
      }
      const waiting = message.id !== undefined ? this.pending.get(message.id) : undefined
      if (!waiting) continue
      this.pending.delete(message.id!)
      if (message.error) waiting.reject(new ToolError(message.error.message ?? 'The language server refused that.'))
      else waiting.resolve(message.result)
    }
  }

  request<T = unknown>(method: string, params: object): Promise<T> {
    if (this.dead) return Promise.reject(new ToolError('The language server stopped.'))
    const id = this.next++
    this.lastUsed = Date.now()
    return new Promise<T>((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new ToolError('The language server took too long.'))
      }, REQUEST_MS)
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolvePromise(value as T)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        }
      })
      this.send({ id, method, params })
    })
  }

  notify(method: string, params: object): void {
    if (!this.dead) this.send({ method, params })
  }

  /** Tells the server about a file as it is on disk now, so answers match what the model last wrote. */
  async open(full: string): Promise<string> {
    const uri = pathToFileURL(full).href
    const text = await readFile(full, 'utf8')
    const version = (this.opened.get(uri) ?? 0) + 1
    if (version === 1) this.notify('textDocument/didOpen', { textDocument: { uri, languageId: this.kind.language(extname(full)), version, text } })
    else this.notify('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] })
    this.opened.set(uri, version)
    return uri
  }

  /**
   * The file as it is on disk now, and what the server finds wrong with it: it publishes when it
   * likes, so this waits for word on the file, then a moment more for a later, fuller report.
   */
  async problems(full: string, waitMs: number): Promise<Diagnostic[]> {
    let heard: () => void = () => undefined
    const arrived = new Promise<void>((done) => (heard = done))
    const uri = sameUri(pathToFileURL(full).href)
    const listener = (from: string) => from === uri && heard()
    this.listeners.add(listener)
    try {
      this.published.delete(uri)
      await this.open(full)
      await Promise.race([arrived, new Promise((done) => setTimeout(done, waitMs))])
      if (this.published.has(uri)) await new Promise((done) => setTimeout(done, 400))
      return this.published.get(uri) ?? []
    } finally {
      this.listeners.delete(listener)
    }
  }

  stop(): void {
    this.dead = true
    // Behind cmd, killing the child alone would leave the server itself running.
    if (process.platform === 'win32') killTree(this.child)
    else this.child.kill()
  }
}

interface Diagnostic {
  range: { start: { line: number; character: number } }
  /** 1 error, 2 warning, 3 information, 4 hint. */
  severity?: number
  message: string
}

/** How long the first word on a file may take: a server reads the whole project when it starts. */
const FIRST_PROBLEMS_MS = 12_000
const PROBLEMS_MS = 4_000
const MAX_PROBLEMS = 20

type Location = { uri: string; range: { start: { line: number; character: number } } }

/** The language servers installed for a project, by name, for /doctor. */
export function installedServers(root: string): { language: string; program: string | null; wanted: string }[] {
  return KINDS.map((kind) => ({ language: kind.id, program: kind.programs.map((program) => (findProgram(program.name, root) ? program.name : null)).find(Boolean) ?? null, wanted: kind.programs[0]!.name }))
}

/**
 * Language servers for Terra Code: go to a definition, find references, read a symbol's type and
 * docs, or list a file's symbols, the way an editor does. Only servers already installed (in the
 * project or on PATH) are used; nothing is downloaded. Each starts on first use and stops when idle.
 */
export class CoderLsp {
  private readonly servers = new Map<string, Server>()
  private readonly timer = setInterval(() => this.sweep(), 60_000)

  constructor() {
    this.timer.unref?.()
  }

  /** The kinds of file this project has a server for, by extension, such as ['.ts', '.tsx'] . */
  available(root: string): string[] {
    return KINDS.filter((kind) => kind.programs.some((program) => findProgram(program.name, root))).flatMap((kind) => kind.extensions)
  }

  /** Whether the server for this file would be a program inside the project, such as its node_modules/.bin, rather than one the person installed. */
  ownProgram(root: string, file: string): boolean {
    const kind = KINDS.find((candidate) => candidate.extensions.includes(extname(file).toLowerCase()))
    const path = kind?.programs.map((program) => findProgram(program.name, root)).find(Boolean)
    const where = path ? relative(root, path) : '..'
    return !where.startsWith('..') && !isAbsolute(where)
  }

  private server(root: string, file: string): Server {
    const kind = KINDS.find((candidate) => candidate.extensions.includes(extname(file).toLowerCase()))
    if (!kind) throw new ToolError(`There's no language server for ${extname(file) || 'this kind of file'}.`)
    const key = `${root}\n${kind.id}`
    const existing = this.servers.get(key)
    if (existing && !existing.dead) return existing
    const found = kind.programs.map((program) => ({ ...program, path: findProgram(program.name, root) })).find((program) => program.path)
    if (!found) throw new ToolError(`No ${kind.id} language server is installed (such as ${kind.programs[0]!.name}).`)
    const server = new Server(root, kind, found.path!, found.args)
    this.servers.set(key, server)
    return server
  }

  async run(root: string, action: LspAction, path: string, line: number, column: number): Promise<string> {
    const full = resolve(root, path)
    if (relative(root, full).startsWith('..')) throw new ToolError('Only files inside the project folder.')
    const server = this.server(root, full)
    await server.ready
    const uri = await server.open(full)
    const position = { line: Math.max(0, line - 1), character: Math.max(0, column - 1) }
    const shown = async (locations: Location[]) => {
      if (locations.length === 0) return 'Nothing found.'
      const lines = await Promise.all(
        locations.slice(0, MAX_RESULTS).map(async (location) => {
          const file = fileURLToPath(location.uri)
          const text = await readFile(file, 'utf8').catch(() => '')
          const at = location.range.start
          return `${relative(root, file) || file}:${at.line + 1}:${at.character + 1}: ${(text.split('\n')[at.line] ?? '').trim().slice(0, 200)}`
        })
      )
      return `${lines.join('\n')}${locations.length > MAX_RESULTS ? `\n…and ${locations.length - MAX_RESULTS} more` : ''}`
    }
    const asList = (value: unknown): Location[] => (Array.isArray(value) ? value : value ? [value] : []).map((one: { uri?: string; targetUri?: string; range?: Location['range']; targetSelectionRange?: Location['range'] }) => ({ uri: one.uri ?? one.targetUri ?? '', range: one.range ?? one.targetSelectionRange! })).filter((one) => one.uri && one.range)
    if (action === 'definition') return shown(asList(await server.request('textDocument/definition', { textDocument: { uri }, position })))
    if (action === 'references') return shown(asList(await server.request('textDocument/references', { textDocument: { uri }, position, context: { includeDeclaration: false } })))
    if (action === 'hover') {
      const hover = await server.request<{ contents?: unknown } | null>('textDocument/hover', { textDocument: { uri }, position })
      const contents = hover?.contents
      const text = typeof contents === 'string' ? contents : Array.isArray(contents) ? contents.map((part) => (typeof part === 'string' ? part : (part as { value?: string }).value ?? '')).join('\n') : ((contents as { value?: string } | undefined)?.value ?? '')
      return text.trim() || 'Nothing known about that spot.'
    }
    const symbols = await server.request<{ name: string; kind: number; range?: Location['range']; location?: Location; children?: unknown[] }[] | null>('textDocument/documentSymbol', { textDocument: { uri } })
    const lines: string[] = []
    const walk = (list: typeof symbols, depth: number) => {
      for (const symbol of list ?? []) {
        if (lines.length >= 200) return
        const at = symbol.range?.start ?? symbol.location?.range.start
        lines.push(`${'  '.repeat(depth)}${symbol.name}${at ? ` (line ${at.line + 1})` : ''}`)
        walk(symbol.children as typeof symbols, depth + 1)
      }
    }
    walk(symbols, 0)
    return lines.join('\n') || 'No symbols.'
  }

  /**
   * Errors the language server sees in a file just written, as lines for the model, or '' when
   * there are none, no server for it, or it doesn't answer in time. Never throws.
   */
  async problems(root: string, path: string): Promise<string> {
    const full = resolve(root, path)
    if (relative(root, full).startsWith('..')) return ''
    try {
      const fresh = !this.servers.has(`${root}\n${KINDS.find((kind) => kind.extensions.includes(extname(full).toLowerCase()))?.id}`)
      const server = this.server(root, full)
      await server.ready
      const found = (await server.problems(full, fresh ? FIRST_PROBLEMS_MS : PROBLEMS_MS)).filter((one) => (one.severity ?? 1) === 1)
      if (!found.length) return ''
      const name = relative(root, full) || full
      const lines = found.slice(0, MAX_PROBLEMS).map((one) => `${name}:${one.range.start.line + 1}:${one.range.start.character + 1}: ${one.message.split('\n')[0]!.slice(0, 300)}`)
      return `${lines.join('\n')}${found.length > MAX_PROBLEMS ? `\n…and ${found.length - MAX_PROBLEMS} more` : ''}`
    } catch {
      return ''
    }
  }

  private sweep(): void {
    for (const [key, server] of this.servers) {
      if (server.dead || Date.now() - server.lastUsed > IDLE_MS) {
        server.stop()
        this.servers.delete(key)
      }
    }
  }

  dispose(): void {
    clearInterval(this.timer)
    for (const server of this.servers.values()) server.stop()
    this.servers.clear()
  }
}
