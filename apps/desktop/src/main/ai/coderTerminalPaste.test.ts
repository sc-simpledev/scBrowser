import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { CoderTerminals } from './coderTerminal'
import { findProgram } from './coderTools'

it.skipIf(process.platform === 'win32' || !findProgram('python3'))('takes a long paste into a running program, and still answers after it', async () => {
  let shown = ''
  const owner = Object.assign(new EventEmitter(), { isDestroyed: () => false, send: (_channel: string, event: { type: string; data?: string }) => void (shown += event.data ?? '') })
  const terminals = new CoderTerminals()
  // With no echo, which a busy terminal may leave parts of out, what shows is what the program was given.
  const { id } = terminals.start(owner as never, tmpdir(), 80, 24, { args: () => ['-c', 'stty -echo; echo ready; cat; echo still-$((1+1))-here'] })
  const soon = (words: string) => vi.waitFor(() => expect(shown).toContain(words), { timeout: 15_000, interval: 20 })
  try {
    await soon('ready')
    terminals.write(owner as never, id, `${`${'x'.repeat(99)}\r`.repeat(2000)}the end\r`)
    await soon('the end')
    expect(shown.match(/x/g)).toHaveLength(99 * 2000)
    terminals.write(owner as never, id, '\x04')
    await soon('still-2-here')
  } finally {
    terminals.stop(id)
  }
}, 30_000)
