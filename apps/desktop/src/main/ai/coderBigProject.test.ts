import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { globFiles, MAX_SEARCH_FILES, projectFiles, searchFiles } from './coderTools'

/** How many files the folder `a` seems to hold. Really writing them took a slow Mac over a minute. */
const pretend = vi.hoisted(() => ({ files: 0 }))
vi.mock('node:fs/promises', async (real) => {
  const fs = await real<typeof import('node:fs/promises')>()
  const isPretend = (path: unknown) => /[\\/]a[\\/]\d+\.txt$/.test(String(path))
  return {
    ...fs,
    readdir: async (path: string, ...rest: []) => (basename(path) === 'a' ? Array.from({ length: pretend.files }, (_, index) => `${index}.txt`) : fs.readdir(path, ...rest)),
    lstat: async (path: string) => (isPretend(path) ? { size: 1, isSymbolicLink: () => false, isDirectory: () => false } : fs.lstat(path)),
    readFile: async (path: string, ...rest: []) => (isPretend(path) ? Buffer.from('x') : fs.readFile(path, ...rest))
  }
})

it('looks through a big project, and says so when it couldn’t look at all of it', async () => {
  const big = await mkdtemp(join(tmpdir(), 'coder-big-'))
  await mkdir(join(big, 'a'))
  await mkdir(join(big, 'z'))
  await writeFile(join(big, 'z', 'last.txt'), 'the needle\n')
  pretend.files = 5000
  expect(await searchFiles(big, '.', 'needle')).toBe('z/last.txt:1: the needle')
  expect(await globFiles(big, '**/last.txt')).toBe('z/last.txt')
  expect(await projectFiles(big)).toHaveLength(5001)
  pretend.files = MAX_SEARCH_FILES + 10
  expect(await searchFiles(big, '.', 'needle')).toContain('some weren\'t looked at')
  expect(await searchFiles(big, 'z', 'needle')).toBe('z/last.txt:1: the needle')
  expect(await globFiles(big, '**/last.txt')).toContain('some weren\'t looked at')
  await rm(big, { recursive: true, force: true })
})
