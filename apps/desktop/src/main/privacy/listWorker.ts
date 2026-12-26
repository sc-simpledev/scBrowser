import { buildLists, type BuildJob } from './lists'

/** Builds the rules for pages and requests from the lists, in a process of its own: it takes about a second of steady work. */
process.parentPort.once('message', ({ data }: { data: BuildJob }) => {
  buildLists(data)
    .then(() => process.parentPort.postMessage({ ok: true }))
    .catch((error: unknown) => process.parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) }))
})
