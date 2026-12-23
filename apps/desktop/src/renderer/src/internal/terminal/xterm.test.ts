import type { Terminal } from '@xterm/xterm'
import { describe, expect, it } from 'vitest'
import { pipeLineEditor } from './xterm'

describe('typing into a shell over plain pipes (Windows)', () => {
  const typed = (keys: string[], shellEchoes: boolean) => {
    const sent: string[] = []
    let shown = ''
    const type = pipeLineEditor({ write: (text: string) => void (shown += text) } as unknown as Terminal, (data) => void sent.push(data), shellEchoes)
    keys.forEach(type)
    return { sent, shown }
  }

  it('sends a line at a time, as it stood at Enter', () => {
    expect(typed(['d', 'i', 'x', '\x7f', 'r', '\r'], false)).toEqual({ sent: ['dir\r'], shown: 'dix\b \br\r\n' })
    expect(typed(['cd a\rdir\r'], true).sent).toEqual(['cd a\r', 'dir\r'])
  })

  it('drops the line at Ctrl C and sends nothing, which cmd would read as part of the next command', () => {
    expect(typed(['r', 'd', '\x03', 'dir', '\r'], true)).toMatchObject({ sent: ['dir\r'], shown: expect.stringContaining('rd^C\r\n') })
  })
})
