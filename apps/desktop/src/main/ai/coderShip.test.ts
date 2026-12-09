import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { push, scanOutgoing } from './coderShip'

let root = ''
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'coder-ship-')))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' }).trim()
const KEY = `sk-ant-${'a1B2c3D4'.repeat(5)}`

/** A project with a key in its only commit, linked to an empty remote it has never pushed to. */
async function linkedProject(): Promise<{ project: string; remote: string }> {
  const project = join(root, 'project')
  const remote = join(root, 'remote.git')
  await mkdir(project)
  git(root, 'init', '--bare', remote)
  git(project, 'init')
  await writeFile(join(project, 'config.ts'), `export const key = '${KEY}'\n`)
  git(project, 'add', '.')
  git(project, 'commit', '-m', 'First')
  git(project, 'remote', 'add', 'origin', `file://${remote}`)
  return { project, remote }
}

describe('pushing', () => {
  it.skipIf(process.platform === 'win32')('checks the first push of a newly linked project for keys, though origin has no branches yet', async () => {
    const { project, remote } = await linkedProject()
    await expect(push(project, null)).rejects.toThrow(/Possible secret.*config\.ts:1/)
    expect(git(remote, 'branch', '--list')).toBe('')
    // A new repository's own first push is checked the same way.
    await expect(scanOutgoing(project, null)).rejects.toThrow(/Possible secret/)
    // Told to go ahead, it does.
    await push(project, null, true)
    expect(git(remote, 'log', '--format=%s', 'main')).toBe('First')
  })

  it.skipIf(process.platform === 'win32')('checks only what origin hasn’t got once the branch is there', async () => {
    const { project } = await linkedProject()
    await push(project, null, true)
    await writeFile(join(project, 'b.ts'), 'export const b = 1\n')
    git(project, 'add', '.')
    git(project, 'commit', '-m', 'Second')
    expect(await push(project, null)).toMatch(/Pushed a commit/)
  })
  // Each test runs real git, up to 3 s on a Mac runner.
}, 30_000)
