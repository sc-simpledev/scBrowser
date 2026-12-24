import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { changeSummary, commit, committable } from './coderGit'

// Commit failed outright once any one of a session's files couldn't be added: after `git mv` or `git rm`,
// with a file the project ignores, or one that came and went. And picking some files took every staged one.

let root = ''
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const last = () => git('show', '--name-status', '--no-renames', '--format=').split('\n').map((line) => line.replace('\t', ' ')).sort()
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'coder-git-'))
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('config', 'core.autocrlf', 'false')
  for (const [name, text] of [['a.txt', 'a\n'], ['b.txt', 'b\n'], ['.gitignore', '.env\n']]) await writeFile(join(root, name!), text!)
  git('add', '-A')
  git('commit', '-qm', 'Start')
})
afterEach(() => rm(root, { recursive: true, force: true }))

it('commits files git moved or removed itself', async () => {
  git('mv', 'a.txt', 'c.txt')
  git('rm', '-q', 'b.txt')
  expect(await commit(root, 'Tidy', ['c.txt', 'a.txt', 'b.txt'], null)).toContain('Tidy')
  expect(last()).toEqual(['A c.txt', 'D a.txt', 'D b.txt'])
  expect(git('status', '--porcelain')).toBe('')
})

it('leaves out what git can’t take, and says so when that’s everything', async () => {
  await writeFile(join(root, '.env'), 'PORT=1\n')
  await writeFile(join(root, 'b.txt'), 'changed\n')
  const paths = ['.env', 'gone.txt', '../outside.txt', 'b.txt']
  expect(await committable(root, paths)).toEqual({ add: ['b.txt'], all: ['b.txt'] })
  await commit(root, 'Change b', paths, null)
  expect(last()).toEqual(['M b.txt'])
  await expect(commit(root, 'Nothing', ['.env', 'gone.txt'], null)).rejects.toThrow('nothing here for git to commit')
})

it('commits only the files picked, whatever else is staged', async () => {
  await writeFile(join(root, 'a.txt'), 'changed\n')
  await writeFile(join(root, 'b.txt'), 'changed\n')
  git('add', '-A')
  await commit(root, 'Just b', ['b.txt'], null)
  expect(last()).toEqual(['M b.txt'])
  expect(git('status', '--porcelain')).toBe('M  a.txt')
})

it('takes names as they are, brackets and all', async () => {
  await mkdir(join(root, 'app', '[id]'), { recursive: true })
  await mkdir(join(root, 'app', 'i'))
  await writeFile(join(root, 'app', '[id]', 'page.tsx'), 'one\n')
  await writeFile(join(root, 'app', 'i', 'page.tsx'), 'two\n')
  await commit(root, 'Page', ['app/[id]/page.tsx'], null)
  expect(last()).toEqual(['A app/[id]/page.tsx'])
})

it('finishes a merge whole, which git doesn’t allow in parts', async () => {
  git('switch', '-qc', 'other')
  await writeFile(join(root, 'a.txt'), 'theirs\n')
  await writeFile(join(root, 'b.txt'), 'theirs\n')
  git('commit', '-qam', 'Theirs')
  git('switch', '-q', '-')
  await writeFile(join(root, 'a.txt'), 'ours\n')
  git('commit', '-qam', 'Ours')
  expect(() => execFileSync('git', ['merge', 'other'], { cwd: root, stdio: 'pipe' })).toThrow()
  await writeFile(join(root, 'a.txt'), 'both\n')
  await commit(root, 'Merge other', ['a.txt'], null)
  expect(git('status', '--porcelain')).toBe('')
  expect(git('log', '-1', '--format=%P').split(' ')).toHaveLength(2)
  expect(await readFile(join(root, 'b.txt'), 'utf8')).toBe('theirs\n')
})

it('shows a commit message’s writer what’s in new files, in new folders and with any name', async () => {
  await mkdir(join(root, 'src', '[id]'), { recursive: true })
  await mkdir(join(root, 'src', 'i'))
  await writeFile(join(root, 'src', '[id]', 'page.ts'), 'export const page = 1\n')
  await writeFile(join(root, 'src', 'i', 'page.ts'), 'export const other = 1\n')
  await writeFile(join(root, 'résumé.md'), 'Ten years of baking\n')
  await writeFile(join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0, 0, 1]))
  await writeFile(join(root, 'a.txt'), 'changed\n')
  const all = await changeSummary(root, null)
  for (const part of ['export const page', 'New file résumé.md:\nTen years of baking', '+changed', 'logo.png']) expect(all).toContain(part)
  expect(all).not.toContain('New file logo.png')
  const some = await changeSummary(root, ['src/[id]/page.ts'])
  expect(some).toContain('export const page')
  expect(some).not.toContain('export const other')
  expect(some).not.toContain('+changed')
})
