import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { xrayComputerConfig, type AdminRights } from '@scbrowser/shared'
import { copyCore, run } from './adminRights'
import { psQuote, REASONS, runElevated, WINDOWS_TUN, type Tunnel, type TunnelHandle, type TunnelStart } from '../vpn/tun'

/**
 * "Remember admin rights" on Windows. scTerra installs for one person without administrator rights,
 * so the only thing that needs them is the whole-computer VPN (TUN), which otherwise shows Windows'
 * prompt at every start. Turning this on shows that prompt once, to put three files somewhere only
 * administrators can change (Program Files) and a scheduled task that runs the helper as SYSTEM.
 * The task's own permissions let just this person start it, and nobody but administrators change it.
 *
 * The task can't be handed anything, so the person's request goes into their own part of the
 * registry, which other accounts can't read (it holds the server's password, and is taken out as
 * soon as it's read). The helper builds the core's settings itself from a fixed template and takes
 * only the server's part of the request, refusing any setting it doesn't know, so nothing in it can
 * name a file for the core to read or write. Anything running as this person can still start or
 * stop the VPN, which is why it's off unless chosen.
 */
export const WINDOWS_HELPER_VERSION = 1
export const HELPER_FOLDER_NAME = 'scTerra Helper'
/** Under the person's HKCU, which the helper reaches as HKEY_USERS\<their SID>. */
export const REQUEST_KEY = 'Software\\scTerra\\AdminHelper'
export const taskName = (sid: string) => `\\scTerra\\Admin-${sid}`
/** Local and Microsoft accounts (S-1-5-21) and Entra ID ones (S-1-12-1). Nothing else is a person. */
export const PERSON_SID = /^S-1-(5-21|12-1)(-[0-9]{1,10}){4}$/
const READY_MS = 30_000
const STOP_MS = 10_000

export const helperFolder = (env: Record<string, string | undefined> = process.env) => join(env.ProgramFiles || 'C:\\Program Files', HELPER_FOLDER_NAME)

/** Every key an outbound from `xrayComputerConfig` may hold. Anything else is refused. */
export const OUTBOUND_KEYS = [
  'protocol', 'settings', 'vnext', 'servers', 'address', 'port', 'users', 'id', 'encryption', 'flow', 'security', 'password', 'method', 'user', 'pass',
  'streamSettings', 'network', 'tlsSettings', 'serverName', 'alpn', 'fingerprint', 'realitySettings', 'publicKey', 'shortId', 'spiderX',
  'wsSettings', 'path', 'host', 'grpcSettings', 'serviceName', 'httpupgradeSettings', 'xhttpSettings', 'tcpSettings', 'header', 'type', 'request', 'headers'
] as const
export const OUTBOUND_PROTOCOLS = ['vless', 'vmess', 'trojan', 'shadowsocks', 'http', 'socks'] as const

/**
 * The settings the helper starts the core with, but for the socks port and the server's outbound,
 * which it fills in. Made from the same function the app uses, so the two can't drift apart.
 */
export function helperTemplate(): string {
  const config = xrayComputerConfig({ protocol: 'socks5', host: '0.0.0.0', port: 1, username: '', password: '', name: '', params: {} }, { socksPort: 1, tun: { ...WINDOWS_TUN, serverAddress: '0.0.0.0' } }) as { inbounds: { port: number }[]; outbounds: unknown[] }
  config.inbounds[0]!.port = 0
  config.outbounds[0] = null
  return JSON.stringify(config)
}

/** The part of the helper that checks a request and builds the core's settings. Kept apart so it can be tested. */
export const HELPER_BUILD = `$template = ${psQuote(helperTemplate())}
$allowedKeys = @(${OUTBOUND_KEYS.map(psQuote).join(', ')})
$protocols = @(${OUTBOUND_PROTOCOLS.map(psQuote).join(', ')})
function Test-Plain($value, [int]$depth) {
  if ($depth -gt 10) { return $false }
  if ($null -eq $value -or $value -is [string] -or $value -is [bool] -or $value -is [int] -or $value -is [long] -or $value -is [double] -or $value -is [decimal]) { return $true }
  if ($value -is [array]) {
    foreach ($item in $value) { if (-not (Test-Plain $item ($depth + 1))) { return $false } }
    return $true
  }
  if ($value -is [System.Management.Automation.PSCustomObject]) {
    foreach ($property in $value.PSObject.Properties) {
      if ($allowedKeys -notcontains $property.Name) { return $false }
      if (-not (Test-Plain $property.Value ($depth + 1))) { return $false }
    }
    return $true
  }
  return $false
}
function Build-Config($request) {
  $port = $request.socksPort
  if (-not ($port -is [int] -or $port -is [long]) -or $port -lt 1024 -or $port -gt 65535) { return $null }
  $outbound = $request.outbound
  if (-not ($outbound -is [System.Management.Automation.PSCustomObject])) { return $null }
  if ($protocols -cnotcontains [string]$outbound.protocol) { return $null }
  if (-not (Test-Plain $outbound 0)) { return $null }
  $config = ConvertFrom-Json $template
  $config.inbounds[0].port = [int]$port
  $config.outbounds[0] = $outbound
  return (ConvertTo-Json $config -Depth 20 -Compress)
}`

/**
 * The helper. Task Scheduler runs it as SYSTEM, for the one person named in the task, with no
 * prompt, so it trusts nothing it reads. SYSTEM's own environment and modules are used, never
 * the person's.
 */
export const windowsHelperScript = (device = WINDOWS_TUN.device) => `param([string]$Sid)
# scTerra's helper, put here when someone chose to let scTerra keep administrator rights.
# Task Scheduler runs it as SYSTEM when that person asks, without Windows' prompt, so it does only
# two things: the whole-computer VPN (TUN), with settings it builds itself, and taking itself away.
# Turning the option off in scTerra, or removing scTerra, takes it away. Version ${WINDOWS_HELPER_VERSION}.
$ErrorActionPreference = 'Stop'
$env:PSModulePath = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\Modules'
if ($Sid -notmatch ${psQuote(PERSON_SID.source)}) { exit 2 }
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$key = [Microsoft.Win32.Registry]::Users.OpenSubKey($Sid + ${psQuote(`\\${REQUEST_KEY}`)}, $true)
if (-not $key) { exit 3 }
$text = [string]$key.GetValue('Request', '')
$key.DeleteValue('Request', $false)
$run = ''
$code = 0
function Say([string]$name, [string]$value) { try { $key.SetValue($name, ($run + ' ' + $value)) } catch { } }
function Quit([int]$n, [string]$why) {
  $script:code = $n
  if ($why) { Say 'Error' $why.Substring(0, [Math]::Min(400, $why.Length)) }
  exit $n
}
${HELPER_BUILD}
try { $request = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($text))) } catch { exit 4 }
if (-not $request -or [string]$request.run -cnotmatch '^[0-9a-f]{32}$') { exit 4 }
$run = [string]$request.run
if ($request.verb -ceq 'remove') {
  # The folder first and this task last, in case Windows ends a task's running copy as the task goes.
  $others = @(Get-ScheduledTask -TaskPath '\\scTerra\\' -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like 'Admin-*' -and $_.TaskName -cne ('Admin-' + $Sid) })
  if ($others.Count -eq 0) { Remove-Item -LiteralPath $here -Recurse -Force -ErrorAction SilentlyContinue }
  try { Unregister-ScheduledTask -TaskName ('Admin-' + $Sid) -TaskPath '\\scTerra\\' -Confirm:$false } catch { Say 'Result' 50; exit 50 }
  Say 'Result' 0
  exit 0
}
if ($request.verb -cne 'tun') { Say 'Result' 2; exit 2 }
$core = $null
$dir = $null
try {
  $settings = Build-Config $request
  if (-not $settings) { Quit 19 '' }
  $appPid = [int]$request.appPid
  # An earlier run is told to stop by the new one's Alive, and takes the adapter with it.
  $tries = 0
  while (Get-NetAdapter -Name ${psQuote(device)} -ErrorAction SilentlyContinue) {
    $tries++
    if ($tries -gt 50) { Quit 17 '' }
    Start-Sleep -Milliseconds 100
  }
  $dir = Join-Path $env:SystemRoot ('Temp\\scterra-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $dir | Out-Null
  & icacls.exe $dir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) { Quit 10 'icacls failed' }
  # It holds the server's password, so it's behind the locked folder and gone once the core has read it.
  $config = Join-Path $dir 'config.json'
  [IO.File]::WriteAllText($config, $settings)
  $out = Join-Path $dir 'out.txt'
  $err = Join-Path $dir 'err.txt'
  $core = Start-Process -FilePath (Join-Path $here 'xray.exe') -ArgumentList 'run', '-c', ('"' + $config + '"') -WorkingDirectory $dir -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $tries = 0
  while (-not (Get-NetAdapter -Name ${psQuote(device)} -ErrorAction SilentlyContinue)) {
    if ($core.HasExited) {
      $said = ((Get-Content -LiteralPath $out, $err -ErrorAction SilentlyContinue) -join ' ')
      Quit 13 ($said.Substring([Math]::Max(0, $said.Length - 400)))
    }
    $tries++
    if ($tries -gt 150) { Quit 14 '' }
    Start-Sleep -Milliseconds 100
  }
  Remove-Item -LiteralPath $config -Force -ErrorAction SilentlyContinue
  Say 'Status' 'READY'
  while (-not $core.HasExited -and (Get-Process -Id $appPid -ErrorAction SilentlyContinue) -and ([string]$key.GetValue('Alive', '') -ceq $run)) { Start-Sleep -Milliseconds 500 }
  exit 0
} catch {
  $code = 11
  Say 'Error' $_.Exception.Message
  exit 11
} finally {
  if ($core -and -not $core.HasExited) { Stop-Process -Id $core.Id -Force -ErrorAction SilentlyContinue; $core.WaitForExit(3000) | Out-Null }
  if ($dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
  Say 'Result' $code
}
`

/**
 * Run once as an administrator, after Windows' prompt: puts the helper, the core and the wintun
 * driver in Program Files (checked against the hashes scTerra worked out), and registers the task.
 * Run again whenever scTerra's own copies have changed, as after an update.
 */
export const windowsSetupScript = ({ control, sid, hashes }: { control: string; sid: string; hashes: Record<'xray.exe' | 'wintun.dll' | 'helper.ps1', string> }) => `
$ErrorActionPreference = 'Stop'
$env:PSModulePath = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\Modules'
$control = ${psQuote(control)}
$sid = ${psQuote(sid)}
$code = 0
function Quit([int]$n, [string]$why) {
  $script:code = $n
  if ($why) { Set-Content -LiteralPath (Join-Path $control 'error') -Value $why -ErrorAction SilentlyContinue }
  exit $n
}
try {
  if ($sid -notmatch ${psQuote(PERSON_SID.source)}) { Quit 30 '' }
  # Names in the person's language, and a check that the account is on this computer.
  $null = (New-Object System.Security.Principal.SecurityIdentifier $sid).Translate([System.Security.Principal.NTAccount])
  $system = (New-Object System.Security.Principal.SecurityIdentifier 'S-1-5-18').Translate([System.Security.Principal.NTAccount]).Value
  $folder = Join-Path $env:ProgramFiles ${psQuote(HELPER_FOLDER_NAME)}
  if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
  & icacls.exe $folder /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
  if ($LASTEXITCODE -ne 0) { Quit 10 'icacls failed' }
  $hashes = @{ ${Object.entries(hashes).map(([name, hash]) => `${psQuote(name)} = ${psQuote(hash.toUpperCase())}`).join('; ')} }
  foreach ($name in $hashes.Keys) {
    $new = Join-Path $folder ($name + '.new')
    Copy-Item -LiteralPath (Join-Path $control $name) -Destination $new -Force
    if ((Get-FileHash -LiteralPath $new -Algorithm SHA256).Hash -ne $hashes[$name]) { Remove-Item -LiteralPath $new -Force; Quit 12 $name }
  }
  foreach ($name in $hashes.Keys) { Move-Item -LiteralPath (Join-Path $folder ($name + '.new')) -Destination (Join-Path $folder $name) -Force }
  $powershell = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  $action = New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $folder 'helper.ps1') + '" -Sid ' + $sid)
  $principal = New-ScheduledTaskPrincipal -UserId $system -LogonType ServiceAccount -RunLevel Highest
  # No time limit, on battery too, and at normal priority, as the core carries all the computer's traffic.
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances Parallel -Priority 4
  Register-ScheduledTask -TaskName ('Admin-' + $sid) -TaskPath '\\scTerra\\' -Action $action -Principal $principal -Settings $settings -Force | Out-Null
  # Only this person may start it (administrators already can). Nobody else may change it.
  $service = New-Object -ComObject 'Schedule.Service'
  $service.Connect()
  $task = $service.GetFolder('\\scTerra').GetTask('Admin-' + $sid)
  $sd = $task.GetSecurityDescriptor(4)
  if ($sd -notlike ('*;;;' + $sid + ')*')) { $task.SetSecurityDescriptor($sd + '(A;;GRGX;;;' + $sid + ')', 0) }
  exit 0
} catch {
  $code = 11
  Set-Content -LiteralPath (Join-Path $control 'error') -Value $_.Exception.Message -ErrorAction SilentlyContinue
  exit 11
} finally {
  Set-Content -LiteralPath (Join-Path $control 'result') -Value $code -ErrorAction SilentlyContinue
}
`

/** For when the helper can't take itself away: the same, after Windows' prompt. */
export const windowsRemoveScript = ({ control, sid }: { control: string; sid: string }) => `
$ErrorActionPreference = 'Stop'
$env:PSModulePath = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\Modules'
$control = ${psQuote(control)}
$sid = ${psQuote(sid)}
$code = 0
try {
  if ($sid -notmatch ${psQuote(PERSON_SID.source)}) { $code = 30; exit 30 }
  Unregister-ScheduledTask -TaskName ('Admin-' + $sid) -TaskPath '\\scTerra\\' -Confirm:$false -ErrorAction SilentlyContinue
  $left = @(Get-ScheduledTask -TaskPath '\\scTerra\\' -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like 'Admin-*' })
  if ($left.Count -eq 0) { Remove-Item -LiteralPath (Join-Path $env:ProgramFiles ${psQuote(HELPER_FOLDER_NAME)}) -Recurse -Force -ErrorAction SilentlyContinue }
  exit 0
} catch {
  $code = 11
  Set-Content -LiteralPath (Join-Path $control 'error') -Value $_.Exception.Message -ErrorAction SilentlyContinue
  exit 11
} finally {
  Set-Content -LiteralPath (Join-Path $control 'result') -Value $code -ErrorAction SilentlyContinue
}
`

/**
 * Runs as the person, for as long as one run of the helper lasts: puts the request (from stdin, never
 * the command line) and its Alive mark in their registry, starts the task, and says READY once the
 * helper has, then RESULT with its exit code once it ends.
 */
export const windowsClientScript = ({ run, task }: { run: string; task: string }) => `
$ErrorActionPreference = 'Stop'
$run = ${psQuote(run)}
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey(${psQuote(REQUEST_KEY)})
foreach ($name in 'Status', 'Result', 'Error') { $key.DeleteValue($name, $false) }
$key.SetValue('Alive', $run)
$key.SetValue('Request', [Console]::In.ReadLine())
& schtasks.exe /run /tn ${psQuote(task)} | Out-Null
if ($LASTEXITCODE -ne 0) {
  $key.DeleteValue('Request', $false)
  [Console]::Out.WriteLine('RESULT 51')
  exit 0
}
$ready = $false
while ($true) {
  $result = [string]$key.GetValue('Result', '')
  if (-not $ready -and [string]$key.GetValue('Status', '') -ceq ($run + ' READY')) {
    [Console]::Out.WriteLine('READY')
    $ready = $true
  }
  if ($result.StartsWith($run + ' ')) {
    $why = [string]$key.GetValue('Error', '')
    if ($why.StartsWith($run + ' ')) { [Console]::Out.WriteLine('ERROR ' + ($why.Substring($run.Length + 1) -replace '[\\r\\n]+', ' ')) }
    [Console]::Out.WriteLine('RESULT ' + $result.Substring($run.Length + 1))
    exit 0
  }
  Start-Sleep -Milliseconds 150
}
`

/**
 * Takes this run's values out of the person's key, and only if they're still this run's: a run that
 * was given up on mustn't stop, or take the request from, the one that followed it (1.1.6).
 */
export const windowsForgetScript = (values: Record<'Alive' | 'Request', string> | Partial<Record<'Alive' | 'Request', string>>) => `
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(${psQuote(REQUEST_KEY)}, $true)
if ($key) {
${Object.entries(values)
  .map(([name, value]) => `  if ([string]$key.GetValue(${psQuote(name)}, '') -ceq ${psQuote(value!)}) { $key.DeleteValue(${psQuote(name)}, $false) }`)
  .join('\n')}
}
`

const forget = (values: Partial<Record<'Alive' | 'Request', string>>) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(windowsForgetScript(values), 'utf16le').toString('base64')], '', 10_000)

export const HELPER_REASONS: Record<number, string> = {
  ...REASONS,
  2: "scTerra's helper was asked for something it doesn't do.",
  3: "scTerra's helper couldn't read the request from your account.",
  4: "scTerra's helper couldn't read the request from your account.",
  17: "The VPN's network adapter from before was still there. Try again in a few seconds.",
  19: "This connection has settings the admin helper doesn't take, so TUN needs Windows' prompt for it. Turn off Remember admin rights to use it with TUN.",
  30: 'This Windows account isn’t one the helper can be set up for.',
  50: "scTerra's helper couldn't take itself away.",
  51: "scTerra's helper didn't start. Turn Remember admin rights off and on again in Settings › About."
}

export interface WindowsDeps {
  run: typeof run
  /** The person's own folder for temporary files. */
  tmp: () => string
  env: Record<string, string | undefined>
}

const defaultDeps: WindowsDeps = { run, tmp: tmpdir, env: process.env }

/** The person's SID, from `whoami /user`. Asked once. */
let cachedSid: string | null = null
export async function personSid(deps: WindowsDeps = defaultDeps): Promise<string | null> {
  if (cachedSid) return cachedSid
  const { code, stdout } = await deps.run('whoami.exe', ['/user', '/fo', 'csv', '/nh'], '', 10_000)
  const sid = code === 0 ? readSid(stdout) : null
  if (sid && deps === defaultDeps) cachedSid = sid
  return sid
}

/** `"pc\\name","S-1-5-21-…"` → the SID, if it's a person's. */
export function readSid(output: string): string | null {
  const sid = /"(S-1-[0-9-]+)"/.exec(output)?.[1] ?? null
  return sid && PERSON_SID.test(sid) ? sid : null
}

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/** Whether the task and its helper are there for this person. */
export async function windowsHelperInstalled(deps: WindowsDeps = defaultDeps): Promise<boolean> {
  const sid = await personSid(deps)
  if (!sid || !existsSync(join(helperFolder(deps.env), 'helper.ps1'))) return false
  return (await deps.run('schtasks.exe', ['/query', '/tn', taskName(sid)], '', 10_000)).code === 0
}

/**
 * Whether the helper's copies are this build's: its script, the core and the driver. After an update
 * that changed any of them, the helper is set up again (one prompt) before it's used, so it never
 * runs an older core with settings made for a newer one.
 */
export async function windowsHelperCurrent(corePath: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const folder = helperFolder(env)
  try {
    const [script, xray, wintun, ownXray, ownWintun] = await Promise.all([
      readFile(join(folder, 'helper.ps1'), 'utf8'),
      readFile(join(folder, 'xray.exe')),
      readFile(join(folder, 'wintun.dll')),
      readFile(corePath),
      readFile(join(dirname(corePath), 'wintun.dll'))
    ])
    return script === windowsHelperScript() && sha256(xray) === sha256(ownXray) && sha256(wintun) === sha256(ownWintun)
  } catch {
    return false
  }
}

export async function windowsAdminRights(deps: WindowsDeps = defaultDeps): Promise<AdminRights> {
  return { supported: true, enabled: await windowsHelperInstalled(deps), platform: 'windows' }
}

/** Runs one of the two administrator scripts after Windows' prompt, and says why it failed, if it did. */
async function elevated(make: (control: string) => string, { files = {}, texts = {} }: { files?: Record<string, string>; texts?: Record<string, string> } = {}): Promise<string | null> {
  const control = await mkdtemp(join(tmpdir(), 'scterra-admin-'))
  try {
    for (const [name, from] of Object.entries(files)) await copyCore(from, join(control, name))
    for (const [name, text] of Object.entries(texts)) await writeFile(join(control, name), text, 'utf8')
    const script = make(control)
    const scriptPath = join(control, 'admin.ps1')
    await writeFile(scriptPath, script, 'utf8')
    const code = await runElevated(scriptPath, script)
    const recorded = Number.parseInt(await readFile(join(control, 'result'), 'utf8').catch(() => ''), 10)
    const known = Number.isNaN(recorded) ? code : recorded
    if (known === 0) return null
    const detail = (await readFile(join(control, 'error'), 'utf8').catch(() => '')).trim()
    const reason = HELPER_REASONS[known ?? -1] ?? "The helper couldn't be set up."
    return detail && known === 11 ? `${reason} Windows said: ${detail.slice(0, 300)}` : reason
  } finally {
    await rm(control, { recursive: true, force: true })
  }
}

/** Shows Windows' prompt once and puts the helper and its task in place, or brings them up to date. */
export async function enableWindowsAdmin(corePath: string): Promise<AdminRights> {
  const sid = await personSid()
  if (!sid) return { supported: true, enabled: false, platform: 'windows', reason: HELPER_REASONS[30] }
  if ((await windowsHelperInstalled()) && (await windowsHelperCurrent(corePath))) return { supported: true, enabled: true, platform: 'windows' }
  const driver = join(dirname(corePath), 'wintun.dll')
  if (!existsSync(corePath) || !existsSync(driver)) return { supported: true, enabled: false, platform: 'windows', reason: "This copy of scTerra doesn't include the VPN core and wintun driver the helper needs." }
  const helper = windowsHelperScript()
  const hashes = { 'xray.exe': sha256(await readFile(corePath)), 'wintun.dll': sha256(await readFile(driver)), 'helper.ps1': sha256(Buffer.from(helper, 'utf8')) }
  const failed = await elevated((control) => windowsSetupScript({ control, sid, hashes }), { files: { 'xray.exe': corePath, 'wintun.dll': driver }, texts: { 'helper.ps1': helper } }).catch((error: unknown) => (error instanceof Error ? error.message : "The helper couldn't be set up."))
  if (failed) return { supported: true, enabled: await windowsHelperInstalled(), platform: 'windows', reason: failed }
  // For removing scTerra: its uninstaller asks the task to take itself away.
  await run('reg.exe', ['add', `HKCU\\${REQUEST_KEY}`, '/v', 'Task', '/t', 'REG_SZ', '/d', taskName(sid), '/f'], '', 10_000)
  const enabled = await windowsHelperInstalled()
  return enabled ? { supported: true, enabled, platform: 'windows' } : { supported: true, enabled, platform: 'windows', reason: "The helper was put in place, but its task isn't there. Windows' own settings may say otherwise." }
}

/** Takes the rights away: the helper does it itself, with no prompt; if it can't, Windows' prompt. */
export async function disableWindowsAdmin(): Promise<AdminRights> {
  const sid = await personSid()
  if (!sid || !(await windowsHelperInstalled())) return { supported: true, enabled: false, platform: 'windows' }
  const result = await helperRun({ verb: 'remove' }, sid).catch(() => null)
  if (result?.code !== 0 || (await windowsHelperInstalled())) {
    const failed = await elevated((control) => windowsRemoveScript({ control, sid })).catch(() => "The rights couldn't be taken away.")
    if (failed) return { supported: true, enabled: await windowsHelperInstalled(), platform: 'windows', reason: failed }
  }
  await run('reg.exe', ['delete', `HKCU\\${REQUEST_KEY}`, '/v', 'Task', '/f'], '', 10_000)
  return { supported: true, enabled: await windowsHelperInstalled(), platform: 'windows' }
}

/** What the helper is asked to start: the socks port and the server's outbound from the app's own settings. */
export function helperRequest(config: unknown, appPid: number): { socksPort: number; outbound: unknown; appPid: number } {
  const { inbounds, outbounds } = config as { inbounds: { port: number; protocol: string }[]; outbounds: unknown[] }
  const socks = inbounds.find((inbound) => inbound.protocol === 'socks')
  if (!socks || !outbounds[0]) throw new Error("That connection didn't start.")
  return { socksPort: socks.port, outbound: outbounds[0], appPid }
}

interface HelperRun {
  ready: Promise<boolean>
  ended: Promise<{ code: number; error: string }>
  stop: () => Promise<void>
}

/** One run of the helper, through the client script. */
function helperStart(request: Record<string, unknown>, sid: string): HelperRun {
  const runId = randomBytes(16).toString('hex')
  const script = windowsClientScript({ run: runId, task: taskName(sid) })
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  let markReady: (ready: boolean) => void = () => undefined
  const ready = new Promise<boolean>((resolve) => (markReady = resolve))
  let error = ''
  let buffered = ''
  const ended = new Promise<{ code: number; error: string }>((resolve) => {
    child.stdout.on('data', (data: Buffer) => {
      buffered += data.toString()
      const lines = buffered.split(/\r?\n/)
      buffered = lines.pop() ?? ''
      for (const line of lines) {
        if (line === 'READY') markReady(true)
        else if (line.startsWith('ERROR ')) error = line.slice('ERROR '.length)
        else if (line.startsWith('RESULT ')) resolve({ code: Number.parseInt(line.slice('RESULT '.length), 10), error })
      }
    })
    // After the output has been read to its end, so a RESULT it held is never lost.
    child.once('close', () => resolve({ code: 127, error }))
    child.once('error', () => resolve({ code: 127, error }))
  })
  void ended.then(() => markReady(false))
  child.stdin.on('error', () => undefined)
  const encoded = Buffer.from(JSON.stringify({ ...request, run: runId }), 'utf8').toString('base64')
  child.stdin.end(`${encoded}\n`)
  const stop = async () => {
    // Taking Alive away tells the helper to stop; it says so in Result, which the client passes on.
    // Only while it's still this run's: a newer run has written its own.
    await forget({ Alive: runId })
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, STOP_MS))])
    child.kill()
    // A request the helper never read still holds the server's password.
    await forget({ Request: encoded })
  }
  return { ready, ended, stop }
}

async function helperRun(request: Record<string, unknown>, sid: string): Promise<{ code: number; error: string }> {
  const started = helperStart(request, sid)
  return Promise.race([started.ended, new Promise<{ code: number; error: string }>((resolve) => setTimeout(() => resolve({ code: -1, error: '' }), READY_MS))]).finally(() => void started.stop())
}

const reasonFor = ({ code, error }: { code: number; error: string }) => {
  const reason = HELPER_REASONS[code] ?? "TUN didn't start."
  return error && code !== 12 && code !== 14 ? `${reason} Windows said: ${error.slice(0, 300)}` : reason
}

/** TUN through the helper, with no prompt. Its copies are brought up to date first if an update changed them. */
async function startThroughHelper(options: TunnelStart, sid: string): Promise<TunnelHandle> {
  if (!(await windowsHelperCurrent(options.corePath))) {
    const refreshed = await enableWindowsAdmin(options.corePath)
    if (!refreshed.enabled || refreshed.reason) throw new Error(refreshed.reason ?? "scTerra's helper couldn't be brought up to date.")
  }
  const started = helperStart({ verb: 'tun', ...helperRequest(options.config(WINDOWS_TUN), process.pid) }, sid)
  const timer = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), READY_MS))
  const ready = await Promise.race([started.ready, timer])
  if (!ready) {
    // Ended already when the helper said why; otherwise it never answered in time.
    const result = await Promise.race([started.ended, Promise.resolve({ code: 14, error: '' })])
    await started.stop()
    throw new Error(reasonFor(result))
  }
  if (options.isCancelled()) {
    await started.stop()
    throw new Error('Cancelled.')
  }
  void started.ended.then(() => options.onExit())
  return { stop: started.stop }
}

/** Windows' tunnel: through the helper once it's set up, otherwise Windows' prompt each time, as before. */
export function windowsTunnel(base: Tunnel): Tunnel {
  return {
    resolve: base.resolve,
    asks: async () => !(await windowsHelperInstalled()),
    start: async (options) => {
      const sid = (await windowsHelperInstalled()) ? await personSid() : null
      return sid ? startThroughHelper(options, sid) : base.start(options)
    }
  }
}
