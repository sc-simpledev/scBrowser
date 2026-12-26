import { expect, it } from 'vitest'
import { READ_ALOUD } from './readAloud'

/** What a page with these words has said aloud, piece by piece. */
async function spoken(text: string): Promise<string[]> {
  const said: string[] = []
  const speech = { speaking: false, getVoices: () => [{}], cancel: () => undefined, speak: (one: { text: string }) => said.push(one.text) }
  const page = { querySelector: () => null, body: { innerText: text, nodeType: 1 }, createTreeWalker: () => ({ nextNode: () => null }) }
  class Utterance {
    constructor(readonly text: string) {}
  }
  const run = new Function('window', 'document', 'getSelection', 'NodeFilter', 'CSS', 'SpeechSynthesisUtterance', 'addEventListener', `return ${READ_ALOUD}`)
  expect(await run({ speechSynthesis: speech }, page, () => null, { SHOW_TEXT: 4 }, {}, Utterance, () => undefined)).toBe('speaking')
  return said
}

it('reads numbers, addresses and long sentences without breaking them', async () => {
  expect(await spoken('It costs 3.5 million. See example.com!\nNext')).toEqual(['It costs 3.5 million.', 'See example.com!', 'Next'])
  const long = Array.from({ length: 80 }, (_, index) => `word${index}`).join(' ')
  expect((await spoken(long)).join(' ')).toBe(long)
})
