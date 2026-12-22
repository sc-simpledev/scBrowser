import { describe, expect, it } from 'vitest'
import { downloadLine, shortBytes } from './downloadText'

describe('how a download reads', () => {
  it('gives sizes in two figures', () => {
    expect(shortBytes(512)).toBe('512 B')
    expect(shortBytes(1536)).toBe('1.5 KB')
    expect(shortBytes(4_000_000)).toBe('3.8 MB')
    expect(shortBytes(250 * 1024 * 1024)).toBe('250 MB')
  })

  it('gives a slow or stalling speed in whole bytes', () => {
    expect(shortBytes(332.8)).toBe('333 B')
    expect(downloadLine({ state: 'progressing', receivedBytes: 1024, totalBytes: 4096, speed: 91.3952 })).toBe('1.0 KB of 4.0 KB · 91 B/s · 34 s left')
  })

  it('says how far, how fast and how long while it runs, and how it ended after', () => {
    expect(downloadLine({ state: 'progressing', receivedBytes: 1024 * 1024, totalBytes: 4 * 1024 * 1024, speed: 512 * 1024 })).toBe('1.0 MB of 4.0 MB · 512 KB/s · 6 s left')
    expect(downloadLine({ state: 'progressing', receivedBytes: 2048, totalBytes: 0 })).toBe('2.0 KB')
    expect(downloadLine({ state: 'paused', receivedBytes: 1024, totalBytes: 4096 })).toBe('1.0 KB of 4.0 KB · Paused')
    expect(downloadLine({ state: 'completed', receivedBytes: 240_000, totalBytes: 240_000 })).toBe('234 KB · Done')
    expect(downloadLine({ state: 'cancelled', receivedBytes: 0, totalBytes: 0 })).toBe('Cancelled')
    expect(downloadLine({ state: 'interrupted', receivedBytes: 0, totalBytes: 0, url: 'https://example.com/a.zip' })).toBe('Failed')
    expect(downloadLine({ state: 'interrupted', receivedBytes: 0, totalBytes: 0, url: 'blob:https://example.com/1' })).toBe('Failed. Try again from the page.')
    expect(downloadLine({ state: 'progressing', receivedBytes: 0, totalBytes: 3600 * 1024 * 10, speed: 10 })).toContain('h left')
  })
})
