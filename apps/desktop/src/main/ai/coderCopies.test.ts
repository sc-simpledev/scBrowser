import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, dialog: {}, shell: {}, clipboard: {}, nativeImage: {}, Notification: class {}, session: {}, safeStorage: {}, webContents: {}, BrowserWindow: class {} }))
const { coderHandlers } = await import('./coderIpc')

it('keeps a separate copy while a session copied from the one leaving it still works there', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'coder-copies-')))
  const project = join(root, 'project')
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: root })
  git('init', '-q', project)
  git('-C', project, 'commit', '-q', '--allow-empty', '-m', 'Start')

  const kept = new Map<string, unknown>()
  const saved = new Map([['code-one', { folder: project, data: '{}' }]])
  const handlers = coderHandlers({
    home: join(root, 'home'),
    settings: { get: () => ({ coderFolder: project, saveChats: true }), set: () => undefined },
    kv: { get: (key: string) => structuredClone(kept.get(key)), set: (key: string, value: unknown) => void kept.set(key, value) },
    chats: { getCode: (id: string) => saved.get(id) ?? null, saveCode: (id: string, _title: string, folder: string, data: string) => void saved.set(id, { folder, data }) },
    ai: { coder: { runningSessions: () => [], fork: async () => true, reset: () => undefined } },
    coderOnly: () => ({})
  } as never)

  const copy = (await handlers['coder:worktree']('code-one')) as { path: string }
  const fork = (await handlers['coder:fork']('code-one')) as string
  await writeFile(join(copy.path, 'unsaved.txt'), 'work not committed yet')

  expect(await handlers['coder:worktree-remove']('code-one')).toBe(false)
  expect(existsSync(join(copy.path, 'unsaved.txt'))).toBe(true)
  expect(await handlers['coder:worktree-info']('code-one')).toBeNull()
  expect(await handlers['coder:worktree-info'](fork)).toMatchObject({ path: copy.path })

  // The last one out takes the folder with it.
  expect(await handlers['coder:worktree-remove'](fork)).toBe(true)
  expect(existsSync(copy.path)).toBe(false)
  await rm(root, { recursive: true, force: true })
})

it('finds files and adds notes in the copy a session works in, not in the project', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'coder-copies-')))
  const project = join(root, 'project')
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: root })
  git('init', '-q', project)
  git('-C', project, 'commit', '-q', '--allow-empty', '-m', 'Start')
  // More than the first few hundred, by name.
  await Promise.all(Array.from({ length: 400 }, (_, index) => writeFile(join(project, `a${index}.txt`), 'x')))
  await writeFile(join(project, 'workspace.ts'), 'x')
  const kept = new Map<string, unknown>()
  const handlers = coderHandlers({
    home: join(root, 'home'),
    settings: { get: () => ({ coderFolder: project, saveChats: true }), set: () => undefined },
    kv: { get: (key: string) => structuredClone(kept.get(key)), set: (key: string, value: unknown) => void kept.set(key, value) },
    coderOnly: () => ({})
  } as never)
  expect(await handlers['coder:files']('code-one', 'workspace')).toEqual(['workspace.ts'])

  const copy = (await handlers['coder:worktree']('code-one')) as { path: string }
  await writeFile(join(copy.path, 'made-here.ts'), 'x')
  expect(await handlers['coder:files']('code-one', 'made-here')).toEqual(['made-here.ts'])
  await handlers['coder:remember']('code-one', 'tests need the database')
  expect([existsSync(join(copy.path, 'TERRA.md')), existsSync(join(project, 'TERRA.md'))]).toEqual([true, false])
  await rm(root, { recursive: true, force: true })
})
