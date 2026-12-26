import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Resources } from '@ghostery/adblocker'
import { BLOCKING_LANGUAGES, type BlockingLanguage } from '@scbrowser/shared'
import { buildRules, packRules, rulesFromOldFile, RULES_VERSION, unpackRules, type Rules } from './rules'

/** The lists as uBlock Origin serves them, made again each day, then where else they're found. */
const UBLOCK = ['https://raw.githubusercontent.com/uBlockOrigin/uAssetsCDN/main/', 'https://cdn.jsdelivr.net/gh/uBlockOrigin/uAssetsCDN@main/']
const GHOSTERY = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/'
const ADGUARD = ['https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/', 'https://filters.adtidy.org/extension/ublock/filters/']

export interface ListFile {
  /** Its name in the folder. */
  name: string
  addresses: string[]
  /** One of uBlock Origin's own, whose scriptlets may do anything. */
  mayTrust: boolean
}

/** `older` is the library's own copy of it, months behind, for when the others can't be reached. */
const ublock = (path: string, mayTrust: boolean, older?: string): ListFile => ({
  name: path.replace(/^.*\//, '').replace(/(\.min)?\.txt$/, '.txt'),
  addresses: [...UBLOCK.map((base) => base + path), ...(older ? [GHOSTERY + older] : [])],
  mayTrust
})

/** Adverts, trackers, and the fixes for sites these would break. */
const STANDARD: ListFile[] = [
  ublock('filters/filters.min.txt', true),
  ublock('filters/badware.min.txt', true, 'ublock-origin/badware.txt'),
  ublock('filters/privacy.min.txt', true, 'ublock-origin/privacy.txt'),
  ublock('filters/quick-fixes.min.txt', true, 'ublock-origin/quick-fixes.txt'),
  ublock('filters/unbreak.min.txt', true, 'ublock-origin/unbreak.txt'),
  ublock('filters/privacy-removeparam.txt', false),
  ublock('thirdparties/easylist.txt', false, 'easylist/easylist.txt'),
  ublock('thirdparties/easyprivacy.txt', false, 'easylist/easyprivacy.txt'),
  { name: 'peter-lowe.txt', addresses: [`${GHOSTERY}peter-lowe/serverlist.txt`], mayTrust: false }
]

/** What Strict adds: cookie notices, newsletter boxes, requests to send notifications and other clutter. */
const STRICT: ListFile[] = [
  ublock('filters/annoyances-cookies.txt', true, 'ublock-origin/annoyances-cookies.txt'),
  ublock('filters/annoyances.min.txt', true, 'ublock-origin/annoyances-others.txt'),
  ublock('thirdparties/easylist-cookies.txt', false, 'easylist/easylist-cookie.txt'),
  ublock('thirdparties/easylist-annoyances.txt', false),
  ublock('thirdparties/easylist-newsletters.txt', false),
  ublock('thirdparties/easylist-notifications.txt', false)
]

/**
 * The scriptlets and stand-ins that rules name, as the library's own version has them. Their code runs
 * on every website, so it's this one file and no other: whatever comes from the address, or is found
 * in the folder, is only used if its bytes have this sum. It isn't part of scTerra (it's GPL).
 * To move it: with a new version of @ghostery/adblocker, put its tag in the address, look through what
 * changed in the file, and take the sum of the new one (`curl <address> | sha256sum`).
 */
export const RESOURCES = {
  name: 'resources.json',
  address: 'https://raw.githubusercontent.com/ghostery/adblocker/v2.20.3/packages/adblocker/assets/ublock-origin/resources.json',
  sha256: '5ce0ce483f0e5514308ccb0240960a9dd7bfeab417debeef96960dce2c95f690'
}

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')

export interface Wanted {
  level: 'standard' | 'strict'
  languages: readonly BlockingLanguage[]
  /** The person's own rules. */
  own: string
}

export function listsFor({ level, languages }: Pick<Wanted, 'level' | 'languages'>): ListFile[] {
  const regional = BLOCKING_LANGUAGES.filter(({ id }) => languages.includes(id)).map(({ id, list }) => ({ name: `language-${id}.txt`, addresses: ADGUARD.map((base) => `${base}${list}.txt`), mayTrust: false }))
  return [...STANDARD, ...(level === 'strict' ? STRICT : []), ...regional]
}

/** Without these there's nothing worth calling a blocker, so a first try that misses them is made again soon. */
const NEEDED = ['easylist.txt', 'filters.txt']

/** Sites change how they show adverts all the time, and the lists follow. This is how often the usual blockers fetch theirs. */
export const LISTS_LAST_MS = 4 * 86_400_000
const FETCH_MS = 60_000
/** The longest list is about 2 MB. */
const MAX_LIST_BYTES = 20_000_000
const BUILT = 'rules.bin'
const NOTES = 'fetched.json'

/** What a build is asked to do, by the process that does it (listWorker.ts). */
export interface BuildJob {
  folder: string
  files: { name: string; mayTrust: boolean }[]
  /** The sum the scriptlets' file must have, or null to build without them. */
  resources: string | null
  own: string
  key: string
  builtAt: number
  into: string
}

/** Does a build. The scriptlets are checked again here, on the very bytes that are used. */
export async function buildLists({ folder, files, resources, own, key, builtAt, into }: BuildJob): Promise<void> {
  const sources = await Promise.all(files.map(async ({ name, mayTrust }) => ({ text: await readFile(join(folder, name), 'utf8'), mayTrust })))
  const scripts = resources === null ? null : await readFile(join(folder, RESOURCES.name))
  if (scripts && sha256(scripts) !== resources) throw new Error('The scriptlets aren’t the ones scTerra knows')
  // The sum is kept with them, so rules built with other scriptlets are known as such at the next start.
  await writeFile(into, packRules(buildRules([...sources, { text: own, mayTrust: false }], scripts?.toString('utf8') ?? null, key, builtAt, resources ?? '')))
}

interface Options {
  folder: string
  fetch: typeof fetch
  build: (job: BuildJob) => Promise<void>
  /** The main profile's folder, for a private window to start from rather than fetch everything again. */
  from?: string
  /** Where versions before 1.2.3 kept one file for each level. */
  oldFiles?: string
  /** The sum of the scriptlets a test makes up. */
  resourcesSum?: string
}

/** An error page, or a login page of a hotel's Wi-Fi, isn't a list. */
const isList = (text: string) => text.length > 200 && !/^\s*</.test(text) && /^(!|\[Adblock)/m.test(text)

/** Fetches lists of rules, keeps them, and has them built. One at a time: a change while it works is taken up after. */
export class RuleLists {
  private queue: Promise<unknown> = Promise.resolve()
  private readonly resourcesSum: string

  constructor(private readonly options: Options) {
    this.resourcesSum = options.resourcesSum ?? RESOURCES.sha256
  }

  private path = (name: string) => join(this.options.folder, name)

  /**
   * What was built last time, whatever it was made of: old rules are better than none while new ones
   * are made. Not so the scriptlets built into them, which only run if they're the ones scTerra knows.
   */
  async kept(level: Wanted['level']): Promise<Rules | null> {
    const rules = await this.readKept(level)
    if (rules && rules.main.resources.checksum !== this.resourcesSum) rules.main.resources = new Resources()
    return rules
  }

  private async readKept(level: Wanted['level']): Promise<Rules | null> {
    const { folder, from, oldFiles } = this.options
    if (from) {
      await mkdir(folder, { recursive: true }).catch(() => undefined)
      for (const name of await readdir(from).catch(() => [])) await copyFile(join(from, name), this.path(name)).catch(() => undefined)
    }
    try {
      return unpackRules(new Uint8Array(await readFile(this.path(BUILT))))
    } catch {
      if (!oldFiles) return null
      return readFile(join(oldFiles, `filters-${level}.bin`))
        .then((kept) => rulesFromOldFile(new Uint8Array(kept)))
        .catch(() => null)
    }
  }

  /**
   * Fetches what's missing or old and builds the rules again if anything is different from `current`.
   * Null means there's nothing new. `complete` is whether everything asked for could be had.
   */
  update(wanted: Wanted, current: string | undefined, now = Date.now()): Promise<{ rules: Rules | null; complete: boolean }> {
    const next = this.queue.then(() => this.updateNow(wanted, current, now))
    this.queue = next.catch(() => undefined)
    return next
  }

  private async updateNow(wanted: Wanted, current: string | undefined, now: number): Promise<{ rules: Rules | null; complete: boolean }> {
    await mkdir(this.options.folder, { recursive: true })
    const notes = await this.notes()
    const files = listsFor(wanted)
    const [scripts, ...fetched] = await Promise.all([this.fetchResources(), ...files.map((file) => this.fetchList(file, notes, now))])
    await writeFile(this.path(NOTES), JSON.stringify(notes)).catch(() => undefined)
    const complete = !!scripts && fetched.every(Boolean)
    const have = files.filter(({ name }) => notes[name]?.hash)
    if (NEEDED.some((name) => !have.some((file) => file.name === name))) return { rules: null, complete: false }
    const key = sha256(JSON.stringify([RULES_VERSION, have.map(({ name }) => [name, notes[name]!.hash]), scripts, wanted.own]))
    if (key === current) return { rules: null, complete }
    const into = this.path(`${BUILT}.new`)
    await this.options.build({ folder: this.options.folder, files: have.map(({ name, mayTrust }) => ({ name, mayTrust })), resources: scripts, own: wanted.own, key, builtAt: now, into })
    // Read before it takes the old one's place, so one that can't be read never does.
    const rules = unpackRules(new Uint8Array(await readFile(into)))
    await rename(into, this.path(BUILT))
    void this.tidy(files.map(({ name }) => name))
    return { rules, complete }
  }

  /** When each list was last asked for, and what it was then. */
  private async notes(): Promise<Record<string, { etag?: string; hash: string }>> {
    try {
      const notes: unknown = JSON.parse(await readFile(this.path(NOTES), 'utf8'))
      return notes && typeof notes === 'object' && !Array.isArray(notes) ? { ...(notes as Record<string, { etag?: string; hash: string }>) } : {}
    } catch {
      return {}
    }
  }

  /**
   * The sum of the scriptlets once they're here, or null while they can't be had: rules are then built
   * without them, and they're asked for at the next update. What's at that address can't change, so
   * the right file is never asked for twice, and a wrong one (an older scTerra's) is put right.
   */
  private async fetchResources(): Promise<string | null> {
    const path = this.path(RESOURCES.name)
    const sum = this.resourcesSum
    const kept = await readFile(path).catch(() => null)
    if (kept && sha256(kept) === sum) return sum
    if (kept) await rm(path, { force: true })
    try {
      const response = await this.options.fetch(RESOURCES.address, { signal: AbortSignal.timeout(FETCH_MS) })
      const bytes = response.ok ? new Uint8Array(await response.arrayBuffer()) : null
      if (!bytes || sha256(bytes) !== sum) return null
      await writeFile(`${path}.new`, bytes)
      await rename(`${path}.new`, path)
      return sum
    } catch {
      return null
    }
  }

  /** Whether the list is there and new enough, fetching it if it wasn't. One that can't be fetched again stays as it is. */
  private async fetchList(file: ListFile, notes: Record<string, { etag?: string; hash: string }>, now: number): Promise<boolean> {
    const path = this.path(file.name)
    const kept = await stat(path).catch(() => null)
    if (!kept) delete notes[file.name]
    const note = notes[file.name]
    // A clock put back would otherwise leave a list "new" for years.
    if (kept && note && Math.abs(now - kept.mtimeMs) < LISTS_LAST_MS) return true
    for (const [index, address] of file.addresses.entries()) {
      try {
        const response = await this.options.fetch(address, { headers: index === 0 && note?.etag ? { 'if-none-match': note.etag } : {}, signal: AbortSignal.timeout(FETCH_MS) })
        if (response.status === 304 && kept) {
          await utimes(path, now / 1000, now / 1000)
          return true
        }
        if (!response.ok) continue
        const text = await response.text()
        if (text.length > MAX_LIST_BYTES || !isList(text)) continue
        await writeFile(`${path}.new`, text)
        await rename(`${path}.new`, path)
        await utimes(path, now / 1000, now / 1000)
        const etag = index === 0 ? response.headers.get('etag') : null
        notes[file.name] = { hash: sha256(text), ...(etag ? { etag } : {}) }
        return true
      } catch {
        // The next address may still have it.
      }
    }
    return false
  }

  /** Takes away lists nobody asks for any more, and what older versions kept. */
  private async tidy(names: string[]): Promise<void> {
    const { folder, oldFiles } = this.options
    const keep = new Set([...names, RESOURCES.name, BUILT, NOTES])
    for (const name of await readdir(folder).catch(() => [])) if (!keep.has(name)) await rm(join(folder, name), { force: true }).catch(() => undefined)
    if (oldFiles) for (const level of ['standard', 'strict']) await rm(join(oldFiles, `filters-${level}.bin`), { force: true }).catch(() => undefined)
  }
}
