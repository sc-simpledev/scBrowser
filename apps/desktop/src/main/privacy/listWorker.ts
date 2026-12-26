import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { RESOURCES, type BuildJob } from './lists'
import { buildRules, packRules } from './rules'

/** Builds the rules for pages and requests from the lists, in a process of its own: it takes about a second of steady work. */
process.parentPort.once('message', ({ data }: { data: BuildJob }) => {
  void (async () => {
    try {
      const sources = await Promise.all(data.files.map(async ({ name, mayTrust }) => ({ text: await readFile(join(data.folder, name), 'utf8'), mayTrust })))
      const resources = await readFile(join(data.folder, RESOURCES.name), 'utf8').catch(() => null)
      await writeFile(data.into, packRules(buildRules([...sources, { text: data.own, mayTrust: false }], resources, data.key, data.builtAt)))
      process.parentPort.postMessage({ ok: true })
    } catch (error) {
      process.parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  })()
})
