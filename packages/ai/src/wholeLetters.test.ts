import { describe, expect, it } from 'vitest'
import { createProvider } from './index'

/** A page cut right after the first half of an emoji, and words that only look like the escape for one. */
const CUT = `${'a'.repeat(20)}😀`.slice(0, -1)
const TYPED = String.raw`The escape \ud83d, as typed, and \\ud83d`

for (const protocol of ['openai', 'anthropic'] as const) {
  describe(`what's sent in the ${protocol} format`, () => {
    it('never holds half a letter, which servers turn down as invalid JSON, and changes nothing else', async () => {
      let body = ''
      const provider = createProvider({
        config: { id: 'p', name: 'Fake', protocol, baseUrl: 'https://ai.test/v1', models: [], firstParty: false },
        secret: { apiKey: 'k', headers: {} },
        fetch: (async (_url: unknown, init: RequestInit) => ((body = init.body as string), new Response('no', { status: 400 }))) as typeof fetch
      })
      const asking = provider.chat({ model: 'm', system: 's', messages: [{ role: 'user', content: `${CUT} ${TYPED} 😀` }], maxTokens: 10 })
      await expect(asking[Symbol.asyncIterator]().next()).rejects.toThrow()
      expect(body).not.toMatch(/(?<!\\)\\ud83d/)
      const sent = JSON.parse(body) as { messages: { content: string }[] }
      expect(sent.messages.at(-1)!.content).toBe(`${'a'.repeat(20)}\uFFFD ${TYPED} 😀`)
    })
  })
}
