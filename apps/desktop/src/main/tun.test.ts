import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { xrayComputerConfig } from '@scbrowser/shared'
import { MAC_TUN_SCRIPT, refusedReason, TUN_SCRIPT, WINDOWS_TUN, windowsBootstrap, windowsExitReason, windowsTunScript } from './tun'

describe('TUN on Linux', () => {
  it('never runs the core from /run, which is usually mounted noexec', () => {
    expect(TUN_SCRIPT).not.toMatch(/mktemp -d \/run/)
    expect(TUN_SCRIPT).toContain('mktemp -d /var/lib/')
  })
  it('says why polkit refused', () => {
    expect(refusedReason('Error executing command as another user: Not authorized', false)).toContain("isn't an administrator")
    expect(refusedReason('Error executing command as another user: Not authorized', true)).toContain("didn't accept that password")
    expect(refusedReason('Error executing command as another user: No authentication agent found.', true)).toContain('nothing on this desktop can ask')
  })
})

// The Mac script, run here with stand-ins for the core and macOS's tools, as root's own folder and
// shasum aren't on Linux. What matters is what it does with the folder anything of this account's can change.
describe.skipIf(process.platform === 'win32')('TUN on macOS', () => {
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
  const run = (plant: (control: string) => void) => {
    const root = mkdtempSync(join(tmpdir(), 'mac-tun-'))
    const bin = join(root, 'bin')
    const runDir = join(root, 'run')
    const control = join(root, 'control')
    for (const folder of [bin, runDir, control]) mkdirSync(folder)
    const tool = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
      chmodSync(join(bin, name), 0o755)
    }
    // A Mac has shasum and no sha256sum, Linux the other way round: the release's Mac builds run this too.
    tool('shasum', 'if [ -x /usr/bin/shasum ]; then exec /usr/bin/shasum "$@"; fi; shift 2; sha256sum "$@"')
    tool('ifconfig', `[ -e ${join(root, 'up')} ]`)
    tool('xray', `cat > ${join(root, 'seen')}; touch ${join(root, 'up')}; sleep 5`)
    writeFileSync(join(control, 'xray'), readFileSync(join(bin, 'xray')))
    chmodSync(join(control, 'xray'), 0o755)
    writeFileSync(join(control, 'config'), 'SETTINGS')
    writeFileSync(join(control, 'alive'), '')
    plant(control)
    const script = MAC_TUN_SCRIPT.replace('PATH=/usr/sbin:/usr/bin:/sbin:/bin', `PATH=${bin}:/usr/bin:/bin`).replace('/var/run/scterra-', `${runDir}/scterra-`)
    // An app that has already gone, so it stops as soon as it's up.
    const args = [join(control, 'xray'), sha256(readFileSync(join(bin, 'xray'), 'utf8')), control, '999999', 'utun77', sha256('SETTINGS')]
    const { status } = spawnSync('sh', ['-c', script, 'scterra-tun', ...args], { encoding: 'utf8', timeout: 10_000 })
    const seen = existsSync(join(root, 'seen')) ? readFileSync(join(root, 'seen'), 'utf8') : null
    return { status, seen, root, control }
  }

  it('starts the core with the settings scTerra wrote, and says so with a folder', () => {
    const { status, seen, control } = run(() => undefined)
    expect(status).toBe(0)
    expect(seen).toBe('SETTINGS')
    expect(statSync(join(control, 'ready')).isDirectory()).toBe(true)
  })

  it('won’t take settings another program swapped in', () => {
    const { status, seen } = run((control) => writeFileSync(join(control, 'config'), '{"log":{"access":"/etc/zshrc"}}'))
    expect(status).toBe(12)
    expect(seen).toBeNull()
  })

  it('never writes through a link another program left in the folder', () => {
    let victims: string[] = []
    const { root } = run((control) => {
      victims = ['status', 'ready'].map((name) => {
        const victim = join(dirname(control), `victim-${name}`)
        writeFileSync(victim, 'KEEP')
        symlinkSync(victim, join(control, name))
        return victim
      })
    })
    expect(existsSync(root)).toBe(true)
    for (const victim of victims) expect(readFileSync(victim, 'utf8')).toBe('KEEP')
  })
})

describe('TUN on Windows', () => {
  const script = windowsTunScript({ control: "C:\\Users\\o'brien\\AppData\\Local\\Temp\\scterra-tun-1", xrayHash: 'ab', wintunHash: 'cd', configHash: 'ef', appPid: 42, device: 'scTerra' })

  it('locks the core into a folder under Windows\\Temp, with quotes in paths escaped', () => {
    // A lone backslash in the template used to vanish, which made the folder C:\Windows\Tempscterra-….
    expect(script).toContain("'Temp\\scterra-'")
    expect(script).toContain("'C:\\Users\\o''brien\\AppData\\Local\\Temp\\scterra-tun-1'")
    expect(script).toContain("-ne 'AB'")
  })

  it('records why it stopped, as an elevated exit code can be lost', () => {
    expect(script).toContain("(Join-Path $control 'result') -Value $code")
    expect(script).toContain('-RedirectStandardOutput $out')
  })

  it('gives the adapter addresses, DNS and routes more specific than the default', () => {
    const config = xrayComputerConfig({ protocol: 'socks', host: 'h', port: 1, name: 'n' } as never, { socksPort: 1080, tun: { ...WINDOWS_TUN, serverAddress: '1.2.3.4' } }) as { inbounds: { protocol: string; settings: Record<string, unknown> }[] }
    expect(config.inbounds.find((inbound) => inbound.protocol === 'tun')?.settings).toMatchObject({
      name: 'scTerra',
      gateway: ['172.19.0.1/30', 'fd7a:5c7e::1/126'],
      dns: ['1.1.1.1'],
      autoSystemRoutingTable: ['0.0.0.0/1', '128.0.0.0/1', '::/1', '8000::/1'],
      autoOutboundsInterface: 'auto'
    })
  })

  it('takes the settings from the person’s folder only if they’re what scTerra wrote, and deletes nothing there', () => {
    // Anything running as the person can change that folder, and these run as an administrator.
    expect(script).toContain("Get-FileHash -LiteralPath $config -Algorithm SHA256).Hash -ne 'EF') { Quit 12 'config' }")
    expect(script.indexOf("-ne 'EF')")).toBeLessThan(script.indexOf('Start-Process'))
    expect(script).not.toMatch(/Remove-Item -LiteralPath \(Join-Path \$control/)
  })

  it('runs the script only if it matches its hash', () => {
    const boot = windowsBootstrap('C:\\t\\tun.ps1', 'ff')
    expect(boot).toContain("ReadAllText('C:\\t\\tun.ps1')")
    expect(boot).toContain("-ne 'FF') { exit 12 }")
  })

  it('reads the reason the script left behind', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'tun-'))
    writeFileSync(join(folder, 'result'), '13\r\n')
    writeFileSync(join(folder, 'error'), 'Failed to start: unknown protocol\r\n')
    expect(await windowsExitReason(folder, null)).toBe("That connection didn't start. Its settings may not work with TUN. Windows said: Failed to start: unknown protocol")
    expect(await windowsExitReason(mkdtempSync(join(tmpdir(), 'tun-')), 126)).toContain('cancelled')
  })
})
