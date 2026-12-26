import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Request } from '@ghostery/adblocker'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LISTS_LAST_MS, listsFor, RESOURCES, RuleLists, type BuildJob, type Wanted } from './lists'
import { buildRules, packRules, type Rules } from './rules'

let folder: string
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'scb-lists-'))))
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const filler = `! Title: A list\n${'! words\n'.repeat(40)}`
/** What the server has just now, by the end of its address. Null is offline, a number an error. */
let serve: (address: string) => string | number | null
let asked: { address: string; etag: string | null }[] = []
const fetcher = (async (address: string, { headers = {} }: { headers?: Record<string, string> } = {}) => {
  asked.push({ address, etag: headers['if-none-match'] ?? null })
  const found = serve(address)
  if (found === null) throw new Error('offline')
  if (typeof found === 'number') return new Response('429: Too Many Requests', { status: found })
  const etag = `"${found.length}-${found.slice(-12)}"`
  return headers['if-none-match'] === JSON.stringify(etag) || headers['if-none-match'] === etag.replace(/[^\x20-\x7e]/g, '') ? new Response(null, { status: 304 }) : new Response(found, { headers: { etag: etag.replace(/[^\x20-\x7e]/g, '') } })
}) as unknown as typeof fetch

/** The build without a process of its own. */
let builds = 0
const build = async (job: BuildJob) => {
  builds++
  const sources = await Promise.all(job.files.map(async ({ name, mayTrust }) => ({ text: await readFile(join(job.folder, name), 'utf8'), mayTrust })))
  await writeFile(job.into, packRules(buildRules([...sources, { text: job.own, mayTrust: false }], await readFile(join(job.folder, RESOURCES.name), 'utf8').catch(() => null), job.key, job.builtAt)))
}

const standard: Wanted = { level: 'standard', languages: [], own: '' }
const all = (rule: string) => (address: string) => (address.endsWith('.json') ? '{"scriptlets":[],"redirects":[]}' : address.endsWith('easylist.txt') ? `${filler}${rule}\n` : filler)
const blocks = (rules: Rules | null, host: string) => !!rules?.main.match(Request.fromRawDetails({ url: `https://${host}/a.js`, sourceUrl: 'https://site.example/', type: 'script' })).match
const lists = (more: Partial<ConstructorParameters<typeof RuleLists>[0]> = {}) => new RuleLists({ folder: join(folder, 'blocking'), fetch: fetcher, build, ...more })

beforeEach(() => {
  asked = []
  builds = 0
  serve = all('||first.example^')
})

it('fetches the lists once, and builds again only when something changed', async () => {
  const { rules, complete } = await lists().update(standard, undefined)
  expect([blocks(rules, 'first.example'), complete, builds]).toEqual([true, true, 1])
  expect(asked).toHaveLength(listsFor(standard).length + 1)

  // The next start.
  const later = lists()
  const kept = await later.kept('standard')
  expect(blocks(kept, 'first.example')).toBe(true)
  expect(await later.update(standard, kept!.key)).toEqual({ rules: null, complete: true })
  expect([asked.length, builds]).toEqual([listsFor(standard).length + 1, 1])

  // Days later the lists are asked for again, with what they were: nothing new, so nothing is built.
  asked = []
  await later.update(standard, kept!.key, Date.now() + LISTS_LAST_MS + 1000)
  expect(asked.filter(({ etag }) => etag)).toHaveLength(listsFor(standard).length + 1)
  expect(builds).toBe(1)

  serve = all('||second.example^')
  const next = await later.update(standard, kept!.key, Date.now() + 2 * LISTS_LAST_MS + 5000)
  expect([blocks(next.rules, 'second.example'), blocks(next.rules, 'first.example')]).toEqual([true, false])
})

it('takes in the person’s own rules without fetching anything again', async () => {
  const one = lists()
  const first = await one.update(standard, undefined)
  asked = []
  const { rules } = await one.update({ ...standard, own: '||mine.example^\n@@||first.example^' }, first.rules!.key)
  expect([blocks(rules, 'mine.example'), blocks(rules, 'first.example'), asked.length]).toEqual([true, false, 0])
})

it('adds what Strict and other languages need, and takes away the files once nobody wants them', async () => {
  const one = lists()
  const first = await one.update(standard, undefined)
  asked = []
  const more = await one.update({ level: 'strict', languages: ['de', 'fr'], own: '' }, first.rules!.key)
  expect(asked.some(({ address }) => address.endsWith('/filters/6.txt'))).toBe(true)
  expect(asked).toHaveLength(listsFor({ level: 'strict', languages: ['de', 'fr'] }).length - listsFor(standard).length)
  await one.update(standard, more.rules!.key)
  await expect.poll(() => readdirSync(join(folder, 'blocking')).some((name) => name.startsWith('language-'))).toBe(false)
})

it('goes to the next place when one fails, and never takes an error page for a list', async () => {
  serve = (address) => (address.includes('raw.githubusercontent.com/uBlockOrigin') ? 429 : address.includes('jsdelivr') ? '<!doctype html><title>Sign in to the Wi-Fi</title>'.padEnd(400) : all('||mirror.example^')(address))
  const { rules, complete } = await lists().update(standard, undefined)
  // The uBlock lists that only it has are missing, so there's no blocker worth the name yet.
  expect([rules, complete]).toEqual([null, false])

  serve = (address) => (address.includes('raw.githubusercontent.com/uBlockOrigin') ? 429 : all('||mirror.example^')(address))
  const second = await lists().update(standard, undefined)
  expect([blocks(second.rules, 'mirror.example'), second.complete]).toEqual([true, true])
})

it('keeps the lists it has when they can’t be fetched, and says so', async () => {
  const one = lists()
  const { rules } = await one.update(standard, undefined)
  serve = () => null
  expect(await one.update(standard, rules!.key, Date.now() + LISTS_LAST_MS + 1000)).toEqual({ rules: null, complete: false })
  expect(blocks(await lists().kept('standard'), 'first.example')).toBe(true)
})

it('keeps the old rules when a build fails', async () => {
  const { rules } = await lists().update(standard, undefined)
  const failing = lists({ build: async ({ into }) => writeFileSync(into, 'half a file') })
  await expect(failing.update({ ...standard, own: '||mine.example^' }, rules!.key)).rejects.toThrow()
  expect((await lists().kept('standard'))?.key).toBe(rules!.key)
})

it('uses what an older version kept until it has its own, then clears it away', async () => {
  const old = buildRules([{ text: '||old.example^', mayTrust: false }], null).main.serialize()
  writeFileSync(join(folder, 'filters-standard.bin'), old)
  const one = lists({ oldFiles: folder })
  expect(blocks(await one.kept('standard'), 'old.example')).toBe(true)
  expect(await one.kept('strict')).toBeNull()
  await one.update(standard, '')
  await expect.poll(() => existsSync(join(folder, 'filters-standard.bin'))).toBe(false)
  writeFileSync(join(folder, 'blocking', 'rules.bin'), readFileSync(join(folder, 'blocking', 'rules.bin')).subarray(0, 500))
  expect(await one.kept('standard')).toBeNull()
})

it('starts a private window with the main one’s lists', async () => {
  await lists().update(standard, undefined)
  asked = []
  const own = lists({ folder: join(folder, 'private'), from: join(folder, 'blocking') })
  const kept = await own.kept('standard')
  expect(blocks(kept, 'first.example')).toBe(true)
  await own.update(standard, kept!.key)
  expect(asked).toEqual([])
})
