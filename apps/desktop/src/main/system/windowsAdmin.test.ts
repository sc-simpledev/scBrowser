import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseVpnLink, xrayComputerConfig } from '@scbrowser/shared'
import { describe, expect, it } from 'vitest'
import { encodePowerShell, WINDOWS_TUN, windowsBootstrap } from '../vpn/tun'
import {
  HELPER_BUILD,
  helperFolder,
  helperRequest,
  readSid,
  taskName,
  windowsClientScript,
  windowsForgetScript,
  windowsHelperCurrent,
  windowsHelperInstalled,
  windowsHelperScript,
  windowsRemoveScript,
  windowsSetupScript
} from './windowsAdmin'

const SID = 'S-1-5-21-1004336348-1177238915-682003330-1001'

/** PowerShell, where there is one (GitHub's Windows and Linux runners have it), to run the scripts' own code. On Windows, the 5.1 the helper runs on. */
const pwsh = [process.env.SCB_PWSH, ...(process.platform === 'win32' ? ['powershell', 'pwsh'] : ['pwsh'])].find((candidate) => candidate && (existsSync(candidate) || spawnSync(candidate, ['-NoProfile', '-Command', 'exit 0']).status === 0))

/** Runs a script from a file, as -Command - would take it a line at a time, and with the input in an environment variable. */
const powershell = (script: string, input = '') => {
  const folder = mkdtempSync(join(tmpdir(), 'scb-ps-'))
  try {
    const file = join(folder, 'test.ps1')
    writeFileSync(file, script)
    return execFileSync(pwsh!, ['-NoProfile', '-NonInteractive', '-File', file], { encoding: 'utf8', env: { ...process.env, SCB_INPUT: input, TERM: 'dumb', NO_COLOR: '1' } })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

const LINKS = [
  'vless://11111111-2222-3333-4444-555555555555@v.example:443?security=reality&sni=www.example.com&pbk=abc&sid=12&fp=chrome&flow=xtls-rprx-vision&type=tcp#Reality',
  'vmess://' + Buffer.from(JSON.stringify({ v: '2', ps: 'Ws', add: 'm.example', port: '443', id: '11111111-2222-3333-4444-555555555555', aid: '0', net: 'ws', type: 'none', host: 'cdn.example', path: '/ray', tls: 'tls', sni: 'cdn.example' })).toString('base64'),
  'trojan://hunter2@t.example:443?sni=t.example&alpn=h2,http/1.1#Trojan',
  'ss://' + Buffer.from('chacha20-ietf-poly1305:pw').toString('base64') + '@s.example:8388#SS',
  'socks5://name:secret@p.example:1080#Socks',
  'http://name:secret@h.example:8080#Http',
  'vless://11111111-2222-3333-4444-555555555555@x.example:443?security=tls&type=xhttp&path=/x&host=x.example#Xhttp',
  'vless://11111111-2222-3333-4444-555555555555@g.example:443?security=tls&type=grpc&serviceName=svc#Grpc',
  'vmess://' + Buffer.from(JSON.stringify({ v: '2', ps: 'Tcp', add: 'c.example', port: '80', id: '11111111-2222-3333-4444-555555555555', aid: '0', net: 'tcp', type: 'http', host: 'a.example', path: '/' })).toString('base64')
]

const appConfig = (link: string, socksPort: number) => xrayComputerConfig(parseVpnLink(link)!, { socksPort, tun: { ...WINDOWS_TUN, serverAddress: '203.0.113.9' } })

describe('Windows admin rights: the app side', () => {
  it('reads the person’s SID from whoami, and only a person’s', () => {
    expect(readSid(`"desktop-1\\alex","${SID}"\r\n`)).toBe(SID)
    expect(readSid('"nt authority\\system","S-1-5-18"')).toBeNull()
    expect(readSid('"azuread\\alex","S-1-12-1-111-222-333-444"')).toBe('S-1-12-1-111-222-333-444')
    expect(readSid('nothing')).toBeNull()
  })

  it('asks the helper for only the socks port and the server, taken from the app’s own settings', () => {
    for (const link of LINKS) {
      const config = appConfig(link, 40123) as { outbounds: unknown[] }
      expect(helperRequest(config, 77)).toEqual({ socksPort: 40123, outbound: config.outbounds[0], appPid: 77 })
    }
  })

  it('names one task per person, and finds it only when both it and the helper are there', async () => {
    const programFiles = mkdtempSync(join(tmpdir(), 'scb-pf-'))
    try {
      const asked: string[][] = []
      const deps = {
        tmp: tmpdir,
        env: { ProgramFiles: programFiles },
        run: async (command: string, args: string[]) => {
          asked.push([command, ...args])
          return command === 'whoami.exe' ? { code: 0, stdout: `"pc\\alex","${SID}"`, stderr: '' } : { code: 0, stdout: '', stderr: '' }
        }
      }
      expect(await windowsHelperInstalled(deps)).toBe(false)
      mkdirSync(helperFolder(deps.env), { recursive: true })
      writeFileSync(join(helperFolder(deps.env), 'helper.ps1'), windowsHelperScript())
      expect(await windowsHelperInstalled(deps)).toBe(true)
      expect(asked.at(-1)).toEqual(['schtasks.exe', '/query', '/tn', taskName(SID)])
      expect(taskName(SID)).toBe(`\\scTerra\\Admin-${SID}`)
    } finally {
      rmSync(programFiles, { recursive: true, force: true })
    }
  })

  it('takes the helper as current only when its script, core and driver are this build’s', async () => {
    const root = mkdtempSync(join(tmpdir(), 'scb-cur-'))
    try {
      const env = { ProgramFiles: join(root, 'pf') }
      const own = join(root, 'app')
      mkdirSync(own)
      mkdirSync(helperFolder(env), { recursive: true })
      writeFileSync(join(own, 'xray.exe'), 'core-1')
      writeFileSync(join(own, 'wintun.dll'), 'driver-1')
      writeFileSync(join(helperFolder(env), 'xray.exe'), 'core-1')
      writeFileSync(join(helperFolder(env), 'wintun.dll'), 'driver-1')
      writeFileSync(join(helperFolder(env), 'helper.ps1'), windowsHelperScript())
      expect(await windowsHelperCurrent(join(own, 'xray.exe'), env)).toBe(true)
      writeFileSync(join(own, 'xray.exe'), 'core-2')
      expect(await windowsHelperCurrent(join(own, 'xray.exe'), env)).toBe(false)
      writeFileSync(join(own, 'xray.exe'), 'core-1')
      writeFileSync(join(helperFolder(env), 'helper.ps1'), windowsHelperScript() + '# older')
      expect(await windowsHelperCurrent(join(own, 'xray.exe'), env)).toBe(false)
      rmSync(join(helperFolder(env), 'wintun.dll'))
      expect(await windowsHelperCurrent(join(own, 'xray.exe'), env)).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('Windows admin rights: the scripts', () => {
  it.skipIf(!pwsh)('records a setup that failed as failed, when run the way the admin prompt runs it', () => {
    const control = mkdtempSync(join(tmpdir(), 'scb-setup-'))
    try {
      // SYSTEM's own SID isn't a person's, so the setup stops at once with 30.
      const script = windowsSetupScript({ control, sid: 'S-1-5-18', hashes: { 'xray.exe': 'aa', 'wintun.dll': 'bb', 'helper.ps1': 'cc' } })
      const file = join(control, 'setup.ps1')
      writeFileSync(file, script)
      const run = spawnSync(pwsh!, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePowerShell(windowsBootstrap(file, createHash('sha256').update(script, 'utf8').digest('hex')))], { encoding: 'utf8', env: { SystemRoot: control, ...process.env, TERM: 'dumb' } })
      expect(run.status).toBe(30)
      // Before 1.1.6's fix the script's record said 0, success, and scTerra believed it.
      expect(readFileSync(join(control, 'result'), 'utf8').trim()).toBe('30')
    } finally {
      rmSync(control, { recursive: true, force: true })
    }
  }, 30_000)

  it('runs the helper as SYSTEM, startable by this person alone, and changeable by nobody else', () => {
    const setup = windowsSetupScript({ control: "C:\\Users\\o'brien\\AppData\\Local\\Temp\\scterra-admin-1", sid: SID, hashes: { 'xray.exe': 'ab', 'wintun.dll': 'cd', 'helper.ps1': 'ef' } })
    expect(setup).toContain("'C:\\Users\\o''brien\\AppData\\Local\\Temp\\scterra-admin-1'")
    expect(setup).toContain("'S-1-5-18'")
    expect(setup).toContain('-LogonType ServiceAccount -RunLevel Highest')
    expect(setup).toContain("'(A;;GRGX;;;' + $sid + ')'")
    expect(setup).toContain("Join-Path $env:ProgramFiles 'scTerra Helper'")
    // Only administrators and SYSTEM may change what the task runs.
    expect(setup).toContain("/inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX'")
    expect(setup).toContain("'xray.exe' = 'AB'")
    expect(setup).toContain('-ExecutionTimeLimit ([TimeSpan]::Zero)')
  })

  it('keeps the helper to its own modules, the request out of the registry once read, and every end recorded', () => {
    const helper = windowsHelperScript()
    expect(helper.indexOf("$env:PSModulePath = Join-Path $env:SystemRoot")).toBeLessThan(helper.indexOf('Get-NetAdapter'))
    expect(helper.indexOf("$key.DeleteValue('Request', $false)")).toBeLessThan(helper.indexOf('ConvertFrom-Json ([Text.Encoding]'))
    expect(helper).toContain("Say 'Result' $code")
    expect(helper).toContain("[Microsoft.Win32.Registry]::Users.OpenSubKey($Sid + '\\Software\\scTerra\\AdminHelper', $true)")
    expect(helper).toContain("([string]$key.GetValue('Alive', '') -ceq $run)")
    // Nothing of the request names a file: the core's settings come from the helper's own template.
    expect(helper).not.toMatch(/certificateFile|log\.access|"access"/)
  })

  it('takes a run’s values away only while they are still that run’s', () => {
    const script = windowsForgetScript({ Alive: 'a'.repeat(32), Request: 'eyJydW4iOiJhIn0=' })
    expect(script).toContain(`if ([string]$key.GetValue('Alive', '') -ceq '${'a'.repeat(32)}') { $key.DeleteValue('Alive', $false) }`)
    expect(script).toContain(`if ([string]$key.GetValue('Request', '') -ceq 'eyJydW4iOiJhIn0=') { $key.DeleteValue('Request', $false) }`)
    expect(windowsForgetScript({ Alive: 'b' })).not.toContain('Request')
  })

  it.skipIf(!pwsh)('parses in PowerShell, every script', () => {
    const scripts = {
      helper: windowsHelperScript(),
      setup: windowsSetupScript({ control: 'C:\\t', sid: SID, hashes: { 'xray.exe': 'ab', 'wintun.dll': 'cd', 'helper.ps1': 'ef' } }),
      remove: windowsRemoveScript({ control: 'C:\\t', sid: SID }),
      client: windowsClientScript({ run: '0'.repeat(32), task: taskName(SID) }),
      forget: windowsForgetScript({ Alive: '0'.repeat(32), Request: 'eyJydW4iOiIwIn0=' })
    }
    const out = powershell(
      `$all = ConvertFrom-Json $env:SCB_INPUT
foreach ($p in $all.PSObject.Properties) {
  $errors = $null
  $null = [System.Management.Automation.Language.Parser]::ParseInput([string]$p.Value, [ref]$null, [ref]$errors)
  [Console]::Out.WriteLine($p.Name + ' ' + $errors.Count + ' ' + (($errors | ForEach-Object { $_.Message }) -join ' | '))
}`,
      JSON.stringify(scripts)
    )
    for (const name of Object.keys(scripts)) expect(out).toContain(`${name} 0 `)
  })

  it.skipIf(!pwsh)('builds exactly the settings the app would, for every kind of server', () => {
    const cases = LINKS.map((link, index) => {
      const port = 40000 + index
      const config = appConfig(link, port) as { outbounds: unknown[] }
      return { request: { socksPort: port, outbound: config.outbounds[0] }, expected: config }
    })
    const out = powershell(
      `${HELPER_BUILD}
foreach ($case in (ConvertFrom-Json $env:SCB_INPUT)) {
  $built = Build-Config $case.request
  if ($built) { [Console]::Out.WriteLine($built) } else { [Console]::Out.WriteLine('REFUSED') }
}`,
      JSON.stringify(cases)
    )
    const lines = out.trim().split(/\r?\n/)
    expect(lines).toHaveLength(cases.length)
    lines.forEach((line, index) => expect(JSON.parse(line)).toEqual(cases[index]!.expected))
  })

  it.skipIf(!pwsh)('refuses anything outside what the app sends: files, socket options, other kinds, odd ports', () => {
    const good = (appConfig(LINKS[2]!, 40000) as { outbounds: Record<string, unknown>[] }).outbounds[0]!
    const stream = good.streamSettings as Record<string, unknown>
    const bad = [
      { socksPort: 40000, outbound: { ...good, streamSettings: { ...stream, tlsSettings: { serverName: 't.example', certificates: [{ certificateFile: 'C:\\Windows\\System32\\config\\SAM' }] } } } },
      { socksPort: 40000, outbound: { ...good, streamSettings: { ...stream, sockopt: { mark: 1 } } } },
      { socksPort: 40000, outbound: { ...good, protocol: 'freedom' } },
      { socksPort: 40000, outbound: { ...good, protocol: 'Trojan' } },
      { socksPort: 80, outbound: good },
      { socksPort: '40000', outbound: good },
      { socksPort: 40000, outbound: [good] },
      { socksPort: 40000, outbound: 'trojan' },
      { socksPort: 40000, outbound: { ...good, settings: { servers: [{ address: 'a', port: 1, password: { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } } }] } } },
      { socksPort: 40000 }
    ]
    const out = powershell(
      `${HELPER_BUILD}
foreach ($request in (ConvertFrom-Json $env:SCB_INPUT)) {
  $built = Build-Config $request
  if ($built) { [Console]::Out.WriteLine('BUILT') } else { [Console]::Out.WriteLine('REFUSED') }
}`,
      JSON.stringify(bad)
    )
    expect(out.trim().split(/\r?\n/)).toEqual(bad.map(() => 'REFUSED'))
  })
})
