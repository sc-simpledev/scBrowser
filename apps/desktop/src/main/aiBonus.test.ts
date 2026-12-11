import { describe, expect, it, vi } from 'vitest'
import { bonusMultiplier, boostHeader, discordInviteOpen, DISCORD_INVITE } from '@scbrowser/shared'

vi.mock('electron', () => ({ app: {}, shell: {} }))
const { AiBonus, regValue, windowsIsDefault, windowsRegistration, registerOnWindows, WINDOWS_URL_PROGID } = await import('./aiBonus')

function memoryKv() {
  const values = new Map<string, unknown>()
  return { get: (key: string) => values.get(key), set: (key: string, value: unknown) => void values.set(key, value), values }
}

function bonusOn(platform: NodeJS.Platform, options: { isDefault?: boolean; packaged?: boolean; now?: number; userChoice?: string } = {}) {
  let isDefault = options.isDefault ?? false
  const commands: string[][] = []
  const opened: string[] = []
  const kv = memoryKv()
  let now = options.now ?? new Date(2026, 11, 11).getTime()
  const changes: number[] = []
  const bonus = new AiBonus(
    kv,
    (state) => changes.push(state.multiplier),
    {
      platform,
      packaged: options.packaged ?? true,
      isProtocolDefault: () => isDefault,
      setProtocolDefault: () => void (isDefault = true),
      openSettings: async (url) => void opened.push(url),
      runCommand: async (file, args) => {
        commands.push([file, ...args])
        if (args[0] === 'query' && args[1]?.endsWith('UserChoice')) {
          if (!options.userChoice) throw new Error('not found')
          return `\r\nHKEY_CURRENT_USER\\...\\UserChoice\r\n    ProgId    REG_SZ    ${options.userChoice}\r\n`
        }
        if (args[0] === 'query') throw new Error('not found')
        return ''
      },
      exe: 'C:\\Users\\me\\AppData\\Local\\Programs\\scTerra\\scTerra.exe'
    },
    () => now
  )
  return { bonus, kv, commands, opened, changes, setDefault: (value: boolean) => (isDefault = value), later: (ms: number) => (now += ms) }
}

describe('the default-browser bonus (1.1.6)', () => {
  it('is 5 times as the default browser, and 10 with the Discord on top; the Discord alone earns nothing', () => {
    expect(bonusMultiplier(false, false)).toBe(1)
    expect(bonusMultiplier(true, false)).toBe(5)
    expect(bonusMultiplier(true, true)).toBe(10)
    expect(bonusMultiplier(false, true)).toBe(1)
    expect(boostHeader(false, true)).toBeNull()
    expect(boostHeader(true, false)).toBe('default')
    expect(boostHeader(true, true)).toBe('default, discord')
  })

  it('offers the invitation until 1 January 2027, the person’s own midnight', () => {
    expect(discordInviteOpen(new Date(2026, 11, 31, 23, 59))).toBe(true)
    expect(discordInviteOpen(new Date(2027, 0, 1, 0, 0))).toBe(false)
  })

  it('sends the header with scTerra AI’s requests only while scTerra is the default, checked again every ten minutes', async () => {
    const { bonus, setDefault, later, changes } = bonusOn('linux')
    expect(bonus.headers()).toEqual({})
    setDefault(true)
    await bonus.refresh()
    expect(bonus.headers()).toEqual({ 'x-scterra-boost': 'default' })
    expect(changes).toEqual([5])
    // Changed back in the system's settings: the next check after ten minutes takes it away.
    setDefault(false)
    later(5 * 60_000)
    bonus.headers()
    await Promise.resolve()
    expect(bonus.state().isDefault).toBe(true)
    later(6 * 60_000)
    bonus.headers()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(bonus.state().isDefault).toBe(false)
    expect(bonus.headers()).toEqual({})
  })

  it('counts the Discord once its invitation is opened, and opens nothing after it ends', async () => {
    const { bonus, kv, setDefault } = bonusOn('darwin')
    setDefault(true)
    await bonus.refresh()
    expect(bonus.joinDiscord()).toBe(DISCORD_INVITE)
    expect(bonus.state()).toMatchObject({ isDefault: true, discord: true, multiplier: 10 })
    expect(bonus.headers()).toEqual({ 'x-scterra-boost': 'default, discord' })
    expect(typeof kv.values.get('ai-bonus:discord')).toBe('number')

    const late = bonusOn('linux', { now: new Date(2027, 0, 2).getTime() })
    expect(late.bonus.joinDiscord()).toBeNull()
    expect(late.bonus.state()).toMatchObject({ discord: false, discordOpen: false })
  })

  it('sets itself as the default on Linux and Macs, but never from a development build', async () => {
    const dev = bonusOn('linux', { packaged: false })
    expect((await dev.bonus.makeDefault()).isDefault).toBe(false)
    expect(dev.bonus.state().canSetDefault).toBe(false)
    const { bonus } = bonusOn('linux')
    expect((await bonus.makeDefault()).isDefault).toBe(true)
  })

  it('on Windows, lists scTerra as a browser and opens its page in Default apps, and reads the person’s own choice', async () => {
    const { bonus, commands, opened } = bonusOn('win32')
    await bonus.makeDefault()
    expect(opened).toEqual(['ms-settings:defaultapps?registeredAppUser=scTerra'])
    const added = commands.filter((command) => command[1] === 'add').map((command) => command.slice(2).join(' '))
    expect(added).toContain(`HKCU\\Software\\Classes\\${WINDOWS_URL_PROGID}\\shell\\open\\command /ve /t REG_SZ /d "C:\\Users\\me\\AppData\\Local\\Programs\\scTerra\\scTerra.exe" "%1" /f`)
    expect(added).toContain('HKCU\\Software\\RegisteredApplications /v scTerra /t REG_SZ /d Software\\Clients\\StartMenuInternet\\scTerra\\Capabilities /f')
    expect(added.some((line) => line.includes('URLAssociations /v https /t REG_SZ /d scTerraURL'))).toBe(true)
    // Writing those keys isn't being the default: only Windows' own record of the choice counts.
    expect(bonus.state().isDefault).toBe(false)
    const chosen = bonusOn('win32', { userChoice: 'scTerraURL' })
    expect((await chosen.bonus.refresh()).isDefault).toBe(true)
    const other = bonusOn('win32', { userChoice: 'ChromeHTML' })
    expect((await other.bonus.refresh()).isDefault).toBe(false)
  })

  it('writes the Windows keys only when they are missing or point at another copy', async () => {
    const exe = 'C:\\scTerra\\scTerra.exe'
    const written: string[][] = []
    const present = async (_file: string, args: string[]) => {
      written.push(args)
      if (args[1]?.endsWith('command')) return `    (Default)    REG_SZ    "${exe}" "%1"`
      if (args[1]?.endsWith('RegisteredApplications')) return '    scTerra    REG_SZ    Software\\Clients\\StartMenuInternet\\scTerra\\Capabilities'
      return ''
    }
    await registerOnWindows(exe, present)
    expect(written.filter((args) => args[0] === 'add')).toEqual([])
    await registerOnWindows('D:\\Other\\scTerra.exe', present)
    expect(written.filter((args) => args[0] === 'add')).toHaveLength(windowsRegistration('D:\\Other\\scTerra.exe').length)
  })

  it('reads reg’s output', async () => {
    expect(regValue('\r\nHKEY_CURRENT_USER\\x\r\n    ProgId    REG_SZ    scTerraURL\r\n')).toBe('scTerraURL')
    expect(regValue('')).toBe('')
    expect(await windowsIsDefault(async () => Promise.reject(new Error('no key')))).toBe(false)
  })

  it('announces itself once, on the first start after an update, unless there is nothing left to offer', async () => {
    const fresh = bonusOn('linux')
    expect(await fresh.bonus.announceAfterUpdate(false)).toBe(false)
    expect(await fresh.bonus.announceAfterUpdate(true)).toBe(true)
    expect(await fresh.bonus.announceAfterUpdate(true)).toBe(false)

    const done = bonusOn('linux', { isDefault: true })
    done.bonus.joinDiscord()
    expect(await done.bonus.announceAfterUpdate(true)).toBe(false)

    const welcomed = bonusOn('linux')
    welcomed.bonus.markAnnounced()
    expect(await welcomed.bonus.announceAfterUpdate(true)).toBe(false)
  })
})
