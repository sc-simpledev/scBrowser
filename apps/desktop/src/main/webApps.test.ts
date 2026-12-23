import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ folder: '', writes: true }))
vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => electron.folder },
  nativeImage: {},
  shell: {
    // As Electron's own: it overwrites one that's there, and answers false rather than throwing.
    writeShortcutLink: (path: string, { target, args }: { target: string; args: string }) => {
      if (electron.writes) writeFileSync(path, `${target} ${args}`)
      return electron.writes
    }
  }
}))
vi.mock('./profiles', () => ({ currentProfile: () => 'Default', DEFAULT_PROFILE: 'Default' }))

const { desktopEntry, desktopExec, WebApps, webAppUrlFromArgv } = await import('./webApps')

describe('webAppUrlFromArgv', () => {
  it('only takes web addresses', () => {
    expect(webAppUrlFromArgv(['app', '--sc-app=https://a.example/x'])).toBe('https://a.example/x')
    expect(webAppUrlFromArgv(['app', '--sc-app=file:///etc/passwd'])).toBeNull()
    expect(webAppUrlFromArgv(['app', '--sc-app=sc://settings'])).toBeNull()
    expect(webAppUrlFromArgv(['app', 'https://a.example/'])).toBeNull()
  })
})

describe('desktop entries', () => {
  it("escapes paths like this repo's, and field codes in addresses", () => {
    expect(desktopExec(["/home/a/Alex's Folder/app", '--sc-app=https://a.example/?q=100%'])).toBe(`"/home/a/Alex's Folder/app" "--sc-app=https://a.example/?q=100%%"`)
    expect(desktopExec(['a"b$c`d'])).toBe('"a\\\\"b\\\\$c\\\\`d"')
  })

  it("can't be given extra lines by a page's title", () => {
    const entry = desktopEntry('Evil\nExec=rm -rf', ['/bin/app'], 'icon')
    expect(entry.match(/^Exec=/gm)).toHaveLength(1)
    expect(entry).toContain('Name=Evil Exec=rm -rf')
  })
})

describe('shortcuts on Windows', () => {
  const real = process.platform
  const programs = () => join(electron.folder, 'Microsoft/Windows/Start Menu/Programs')
  beforeEach(() => {
    electron.folder = mkdtempSync(join(tmpdir(), 'scb-webapps-'))
    electron.writes = true
    mkdirSync(programs(), { recursive: true })
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  })
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: real, configurable: true })
    rmSync(electron.folder, { recursive: true, force: true })
  })
  const store = () => {
    const kept = new Map<string, unknown>()
    return { get: (key: string) => kept.get(key), set: (key: string, value: unknown) => void kept.set(key, value) } as unknown as ConstructorParameters<typeof WebApps>[0]
  }

  it('leave a program’s own of the same name alone, installing and removing', () => {
    const spotify = join(programs(), 'Spotify.lnk')
    writeFileSync(spotify, 'the real Spotify')
    const apps = new WebApps(store())
    const site = apps.install('Spotify', 'https://open.spotify.com/', null)
    expect(readFileSync(spotify, 'utf8')).toBe('the real Spotify')
    expect(readFileSync(join(programs(), 'Spotify (scTerra).lnk'), 'utf8')).toContain('"--sc-app=https://open.spotify.com/"')
    const other = apps.install('Spotify', 'https://spotify.example/', null)
    // Again, it takes its own place back rather than another.
    apps.install('Spotify', 'https://open.spotify.com/', null)
    expect(existsSync(join(programs(), 'Spotify (scTerra 3).lnk'))).toBe(false)
    apps.remove(site.id)
    expect(readFileSync(join(programs(), 'Spotify (scTerra 2).lnk'), 'utf8')).toContain('spotify.example')
    apps.remove(other.id)
    expect(readFileSync(spotify, 'utf8')).toBe('the real Spotify')
    expect(existsSync(join(programs(), 'Spotify (scTerra 2).lnk'))).toBe(false)
  })

  it('that Windows wouldn’t make aren’t said to be installed', () => {
    electron.writes = false
    const apps = new WebApps(store())
    expect(() => apps.install('Site', 'https://a.example/', null)).toThrow()
    expect(apps.list()).toEqual([])
  })
})
