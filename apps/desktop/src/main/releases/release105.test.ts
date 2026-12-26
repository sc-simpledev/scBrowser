import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '@scbrowser/shared'

describe('the version', () => {
  it('builds as the version What’s New leads with', () => {
    const desktop = JSON.parse(readFileSync(join(__dirname, '../../../package.json'), 'utf8')) as { version: string }
    expect(desktop.version).toBe(WHATS_NEW[0]!.version)
  })
})
