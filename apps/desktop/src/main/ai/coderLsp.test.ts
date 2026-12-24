import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { CoderLsp } from './coderLsp'

/** A language server that says no the first time it's started, as one does before `npm install` or while its cache is locked. */
const SERVER = `#!/usr/bin/env node
const fs = require('fs')
const count = __dirname + '/starts'
const starts = Number(fs.existsSync(count) ? fs.readFileSync(count, 'utf8') : 0) + 1
fs.writeFileSync(count, String(starts))
let buffer = ''
const answer = (message) => {
  const body = JSON.stringify({ jsonrpc: '2.0', ...message })
  process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
}
process.stdin.on('data', (chunk) => {
  buffer += chunk
  for (;;) {
    const match = /^Content-Length: (\\d+)\\r\\n\\r\\n/.exec(buffer)
    if (!match || buffer.length < match[0].length + Number(match[1])) return
    const message = JSON.parse(buffer.slice(match[0].length, match[0].length + Number(match[1])))
    buffer = buffer.slice(match[0].length + Number(match[1]))
    if (message.method === 'initialize') answer(starts === 1 ? { id: message.id, error: { message: 'No tsserver found.' } } : { id: message.id, result: {} })
    else if (message.id !== undefined) answer({ id: message.id, result: { contents: 'const one: number' } })
  }
})
`

let root = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'coder-lsp-'))
  const bin = join(root, 'node_modules', '.bin')
  await mkdir(bin, { recursive: true })
  await writeFile(join(bin, 'typescript-language-server'), SERVER)
  await chmod(join(bin, 'typescript-language-server'), 0o755)
  await writeFile(join(root, 'a.ts'), 'const one = 1\n')
})
afterEach(() => rm(root, { recursive: true, force: true }))

it.skipIf(process.platform === 'win32')('starts a language server again after one that wouldn’t start', async () => {
  const lsp = new CoderLsp()
  try {
    await expect(lsp.run(root, 'hover', 'a.ts', 1, 7)).rejects.toThrow('No tsserver found.')
    expect(await lsp.run(root, 'hover', 'a.ts', 1, 7)).toBe('const one: number')
  } finally {
    lsp.dispose()
  }
})
