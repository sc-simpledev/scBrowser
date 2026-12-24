import type { WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { rewriteSelection } from './pageTools'
import type { AiService } from './service'

vi.mock('electron', () => ({ net: {} }))

it('keeps the space at the end of what’s rewritten, so the next word doesn’t join it', async () => {
  const typed: string[] = []
  const contents = { isDestroyed: () => false, executeJavaScript: async () => 'teh draft ', insertText: async (text: string) => void typed.push(text) } as unknown as WebContents
  const ai = { complete: async () => 'the draft\n' } as unknown as AiService
  expect(await rewriteSelection(contents, ai, 'teh draft ', 'proofread')).toBe(true)
  expect(typed).toEqual(['the draft '])
})
