import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'

/** A program that can't be started: Node reports an error, and no exit, as it never ran. */
vi.mock('node:child_process', () => ({
  spawn: () => {
    const child = Object.assign(new EventEmitter(), { pid: undefined, stdout: new PassThrough(), stderr: new PassThrough(), stdin: Object.assign(new EventEmitter(), { end: () => undefined }), stdio: [], kill: () => true })
    setTimeout(() => child.emit('error', Object.assign(new Error('spawn script ENOENT'), { code: 'ENOENT' })), 0)
    return child
  }
}))
vi.mock('./coderTools', () => ({ commandEnv: () => ({}), findProgram: () => null, killTree: () => undefined, windowsCommand: (line: string) => ({ file: 'cmd.exe', args: [line] }) }))

const { CoderTerminals } = await import('./coderTerminal')

describe('CoderTerminals', () => {
  it('tells the page a terminal that never started has ended, and lets go of the page', async () => {
    const sent: { type: string }[] = []
    const owner = Object.assign(new EventEmitter(), { isDestroyed: () => false, send: (_channel: string, event: { type: string }) => void sent.push(event) })
    const terminals = new CoderTerminals()
    terminals.start(owner as never, '/tmp', 80, 24)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(sent.map((event) => event.type)).toEqual(['data', 'exit'])
    expect(owner.listenerCount('destroyed') + owner.listenerCount('did-navigate')).toBe(0)
  })
})
