import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unifiedPatch } from '@scbrowser/shared'

describe('a Terra Code session’s patch', () => {
  // git is on every CI runner; the check is that real `git apply` takes what was written. Windows runners turn
  // line endings into CRLF on the way out unless told not to, which is git's doing, not the patch's.
  it('applies cleanly with git apply', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scb-patch-'))
    try {
      const before = { 'a.txt': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n', 'gone.txt': 'remove me\n', 'tail.txt': 'no newline' }
      const after = { 'a.txt': 'one\n2\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven\n', 'made.txt': 'brand new\n', 'tail.txt': 'no newline\nnow there is\n' }
      for (const [name, text] of Object.entries(before)) writeFileSync(join(dir, name), text)
      const patch = [unifiedPatch('a.txt', before['a.txt'], after['a.txt']), unifiedPatch('gone.txt', before['gone.txt'], null), unifiedPatch('made.txt', null, after['made.txt']), unifiedPatch('tail.txt', before['tail.txt'], after['tail.txt'])].join('')
      writeFileSync(join(dir, 'changes.patch'), patch)
      execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'apply', '--unsafe-paths', '--directory=.', 'changes.patch'], { cwd: dir, stdio: 'pipe' })
      for (const [name, text] of Object.entries(after)) expect(readFileSync(join(dir, name), 'utf8')).toBe(text)
      expect(() => readFileSync(join(dir, 'gone.txt'))).toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
