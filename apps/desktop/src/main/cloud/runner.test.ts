import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'rolldown'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CloudTask } from '../ai/coderCloud'

/**
 * The runner as a GitHub Actions job starts it, bundled the same way, in a repository whose origin
 * takes no pushes. GitHub and the model are stand-ins inside the process: nothing leaves this computer.
 */
let dir = ''
let runner = ''
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cloud-runner-'))
  runner = join(dir, 'runner.mjs')
  await build({
    input: resolve(import.meta.dirname, 'runner.ts'),
    platform: 'node',
    logLevel: 'silent',
    output: { file: runner, format: 'esm', codeSplitting: false, banner: "import { createRequire as __scterraRequire } from 'node:module'; const require = __scterraRequire(import.meta.url);" }
  })
  writeFileSync(
    join(dir, 'fakes.mjs'),
    `import { appendFileSync } from 'node:fs'
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('https://api.github.com/')) {
    appendFileSync(process.env.CALLS, JSON.stringify({ method: init.method, path: new URL(url).pathname, body: JSON.parse(init.body ?? 'null') }) + '\\n')
    return Response.json({ id: 55 })
  }
  if (process.env.MODEL === 'silent') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('stopped'))))
  return new Response('data: {"choices":[{"delta":{"content":"Nothing needed doing."}}]}\\n\\ndata: [DONE]\\n\\n')
}
// A pending request alone doesn't keep Node running, as a real one would.
setInterval(() => undefined, 1000)
`
  )
}, 60_000)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

interface Call {
  method: string
  path: string
  body: { status?: string; conclusion?: string; output?: { summary?: string } }
}

function start(name: string, model: 'answers' | 'silent') {
  const root = join(dir, name)
  mkdirSync(root)
  const calls = join(dir, `${name}.calls`)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: root })
  git('init', '-q')
  git('commit', '-q', '--allow-empty', '-m', 'Start')
  git('remote', 'add', 'origin', join(dir, 'nowhere'))
  const task: CloudTask = { id: 'r1', task: 'Look around', repo: 'me/p', base: 'main', branch: 'scterra/look-r1', trigger: '', pr: false, model: { protocol: 'openai', baseUrl: 'https://model.test/v1', model: 'm', needsKey: true, firstParty: false }, effort: null, title: 'Look around' }
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(task))
  const child = spawn(process.execPath, ['--import', join(dir, 'fakes.mjs'), runner, join(dir, `${name}.json`)], { cwd: root, env: { ...process.env, CALLS: calls, MODEL: model, SCTERRA_AI_KEY: 'k', GITHUB_TOKEN: 'job-token', GITHUB_SHA: 'abc123' }, stdio: 'ignore' })
  const read = (): Call[] => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Call) : [])
  return { child, calls: read, over: new Promise<number | null>((done) => child.once('exit', done)) }
}

describe.skipIf(process.platform === 'win32')('the check a cloud run keeps on GitHub while it works', () => {
  it('ends as failed when the run breaks off, rather than staying in progress for good', async () => {
    const run = start('broken', 'answers')
    expect(await run.over).toBe(1)
    const [opened, ...rest] = run.calls()
    expect(opened).toMatchObject({ method: 'POST', path: '/repos/me/p/check-runs', body: { status: 'in_progress' } })
    expect(rest.at(-1)).toMatchObject({ method: 'PATCH', path: '/repos/me/p/check-runs/55', body: { status: 'completed', conclusion: 'failure', output: { summary: expect.stringContaining('GitHub didn’t take the work') } } })
  }, 30_000)

  it('ends as cancelled when the job is stopped', async () => {
    const run = start('stopped', 'silent')
    for (let tries = 0; run.calls().length === 0 && tries < 200; tries++) await new Promise((done) => setTimeout(done, 50))
    // Once it's opened, a moment for the answer to be read.
    await new Promise((done) => setTimeout(done, 300))
    run.child.kill('SIGTERM')
    expect(await run.over).toBe(1)
    expect(run.calls().at(-1)).toMatchObject({ method: 'PATCH', body: { status: 'completed', conclusion: 'cancelled' } })
  }, 30_000)
})
