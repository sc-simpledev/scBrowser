import { getEventListeners } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoderJobs } from './coderJobs'

let root = ''
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'coder-jobs-'))
})
afterAll(() => rm(root, { recursive: true, force: true }))

describe('background jobs', () => {
  it.skipIf(process.platform === 'win32')('leave nothing listening on the reply once each wait for output is over', async () => {
    const jobs = new CoderJobs()
    const reply = new AbortController()
    try {
      const job = jobs.start('s', root, 'sleep 5')
      for (let look = 0; look < 3; look++) expect(await jobs.output('s', job.id, 0.05, reply.signal)).toContain('still running')
      expect(getEventListeners(reply.signal, 'abort')).toHaveLength(0)
    } finally {
      jobs.stopAll()
    }
  })
})
