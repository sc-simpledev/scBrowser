import { expect, it } from 'vitest'
import { StandIns } from './standIns'

const script = { contentType: 'application/javascript', body: 'window.ads = []' }
const ask = (url: string, origin?: string) => new Request(url.replace('sc-stand-in:', 'https:'), { headers: origin ? { origin } : {} })
const from = (standIns: StandIns, url: string, origin?: string) => standIns.answer({ url, headers: ask(url, origin).headers })

it('answers at an address of its own each time, for a minute', async () => {
  let now = 1000
  const standIns = new StandIns(() => now)
  const one = standIns.addressFor(script, 'script')!
  expect(standIns.addressFor(script, 'script')).not.toBe(one)
  const answer = from(standIns, one, 'https://shop.example')
  expect([answer.status, answer.headers.get('content-type'), answer.headers.get('access-control-allow-origin'), await answer.text()]).toEqual([200, 'application/javascript', 'https://shop.example', script.body])
  now += 60_001
  expect(from(standIns, one).status).toBe(404)
})

it('tells a page that guesses nothing', () => {
  const standIns = new StandIns()
  standIns.addressFor(script, 'script')
  for (const url of ['sc-stand-in://noop.js/', 'sc-stand-in://constructor/', 'nonsense']) expect(standIns.answer({ url, headers: new Headers() }).status).toBe(404)
})

it('gives pictures as bytes, and only stops what a page can do without', async () => {
  const standIns = new StandIns()
  const picture = standIns.addressFor({ contentType: 'image/gif;base64', body: 'R0lGODlhAQAB' }, 'image')!
  expect(Buffer.from(await from(standIns, picture).arrayBuffer()).toString('latin1')).toBe('GIF89a\u0001\u0000\u0001')
  for (const kind of ['webSocket', 'ping', 'cspReport', 'font']) expect(standIns.addressFor(script, kind)).toBeNull()
})

it('forgets the oldest once there are very many', () => {
  const standIns = new StandIns()
  const first = standIns.addressFor(script, 'script')!
  for (let i = 0; i < 600; i++) standIns.addressFor(script, 'script')
  expect(from(standIns, first).status).toBe(404)
})
