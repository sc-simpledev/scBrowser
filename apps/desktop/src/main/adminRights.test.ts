import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { adminRelaunchArgs, adminSwitchFromArgv, adminUserFromArgv, rootCaller, HELPER_FEED, HELPER_PATH, HELPER_SCRIPT, HELPER_TUN, helperArgs, LISTED_DEB_SUMS, REMOVE_SCRIPT, SETUP_SCRIPT, TAKE_COPY } from './adminRights'

const bash = (script: string, args: string[] = [], env: Record<string, string> = {}, input = '') =>
  spawnSync('bash', ['-c', script, 'test', ...args], { env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env }, input, encoding: 'utf8' })

// The scripts are bash, run on Linux only.
describe.skipIf(process.platform === 'win32')('the admin helper', () => {
  it('is valid bash, and so are its setup and removal', () => {
    for (const script of [HELPER_SCRIPT, SETUP_SCRIPT, REMOVE_SCRIPT]) expect(bash(`bash -n <<'EOF'\n${script}\nEOF`).status).toBe(0)
  })

  it('only works through sudo, for a person, never root itself', () => {
    expect(bash(HELPER_SCRIPT, ['check']).status).toBe(2)
    expect(bash(HELPER_SCRIPT, ['check'], { SUDO_UID: '0', SUDO_GID: '0' }).status).toBe(2)
    expect(bash(HELPER_SCRIPT, ['check'], { SUDO_UID: '1000; rm -rf /', SUDO_GID: '1000' }).status).toBe(2)
    const asked = bash(HELPER_SCRIPT, ['check'], { SUDO_UID: '1000', SUDO_GID: '1000' })
    expect(asked.status).toBe(0)
    expect(asked.stdout).toMatch(/^scterra-helper \d+/)
  })

  it('does nothing it wasn’t written to do', () => {
    expect(bash(HELPER_SCRIPT, ['shell', '/bin/sh'], { SUDO_UID: '1000', SUDO_GID: '1000' }).status).toBe(2)
    // Running a command is scTerminal's sudo, which root's own file has to allow (scTerminal.test.ts).
    expect(bash(HELPER_SCRIPT.replace('dir=/usr/local/libexec/scterra', 'dir=/nonexistent'), ['run', '/', '/bin/sh'], { SUDO_UID: '1000', SUDO_GID: '1000' }).status).toBe(40)
  })

  it('checks updates against scTerra’s own feed, over HTTPS only, and has the TUN values fixed', () => {
    expect(HELPER_FEED).toBe('https://github.com/sc-simpledev/scTerra/releases/latest/download/latest-linux.yml')
    expect(HELPER_SCRIPT).toContain(`feed=${HELPER_FEED}`)
    expect(HELPER_SCRIPT).toContain("--proto '=https' --proto-redir '=https'")
    expect(HELPER_SCRIPT).toContain(`device=${HELPER_TUN.device} mark=${HELPER_TUN.mark} table=${HELPER_TUN.table}`)
    // The core runs as the person, with nothing but the right to manage networks.
    expect(HELPER_SCRIPT).toContain('--reuid "$caller"')
    expect(HELPER_SCRIPT).toContain('--ambient-caps +net_admin')
    // A path given for an update is read with the person's own rights.
    expect(HELPER_SCRIPT).toContain('as_caller cat -- ')
    // Root only reads the file as a package once its checksum is the release's.
    expect(HELPER_SCRIPT.indexOf('grep -qxF')).toBeLessThan(HELPER_SCRIPT.indexOf('dpkg-deb -f'))
  })

  it('reads the .deb checksums from the update feed, and only those', () => {
    const feed = [
      'version: 1.1.0',
      'files:',
      '  - url: scTerra-1.1.0.AppImage',
      '    sha512: APPIMAGE==',
      '    size: 1',
      '  - url: scterra_1.1.0_amd64.deb',
      '    sha512: DEB==',
      '    size: 2',
      'path: scTerra-1.1.0.AppImage',
      'sha512: APPIMAGE=='
    ].join('\n')
    expect(bash(`${LISTED_DEB_SUMS}\nlisted_sums`, [], {}, feed).stdout).toBe('DEB==\n')
  })

  it('copies an update so nothing of the person’s can still write into it once it’s been checked', () => {
    const folder = mkdtempSync(join(tmpdir(), 'helper-copy-'))
    writeFileSync(join(folder, 'given.deb'), 'GENUINE')
    // Stands in for a program of theirs that took over the reading process and left a child holding its output.
    const asCaller = `as_caller() { (sleep 0.3; printf LATE) & "$@"; }`
    const script = `${asCaller}\n${TAKE_COPY}\ntake_copy "$1" "$2" || exit 20\ncat "$2"; sleep 0.6; printf '|'; cat "$2"`
    const result = bash(script, [join(folder, 'given.deb'), join(folder, 'copy.deb')])
    expect(result.status).toBe(0)
    // What was there when the copy was taken (and checked) is what's there afterwards.
    const [checked, installed] = result.stdout.split('|')
    expect(installed).toBe(checked)
    // A file the person can't read isn't copied at all.
    expect(bash(`${asCaller}\n${TAKE_COPY}\ntake_copy "$1" "$2"`, [join(folder, 'missing.deb'), join(folder, 'none.deb')]).status).not.toBe(0)
  })

  it('sets up a rule for the account pkexec names, checked by visudo, and asks sudo never to prompt', () => {
    expect(SETUP_SCRIPT).toContain('caller=${PKEXEC_UID:-${SUDO_UID:-}}')
    expect(SETUP_SCRIPT).toContain(`NOPASSWD: ${HELPER_PATH}`)
    expect(SETUP_SCRIPT).toContain('visudo -cqf')
    expect(SETUP_SCRIPT).toContain('install -m 440 -o root -g root "$work/rule" "/etc/sudoers.d/scterra-$caller"')
    expect(bash(SETUP_SCRIPT, ['/nowhere', 'x']).status).toBe(30)
    expect(helperArgs('check')).toEqual(['-n', HELPER_PATH, 'check'])
  })
})

describe('admin rights from a terminal', () => {
  it('reads --admin-rights on and off, in either spelling, and nothing else', () => {
    expect(adminSwitchFromArgv(['scterra', '--admin-rights', 'on'])).toBe('on')
    expect(adminSwitchFromArgv(['scterra', '--no-sandbox', '--admin-rights=off'])).toBe('off')
    expect(adminSwitchFromArgv(['scterra', '--admin-rights', 'maybe'])).toBeNull()
    expect(adminSwitchFromArgv(['scterra', '--admin-rights'])).toBeNull()
    expect(adminSwitchFromArgv(['scterra', 'code', '-p', '--admin-rights on'])).toBeNull()
  })

  it('starts again with no display, no GPU and, as root, no sandbox, unless the launcher already did', () => {
    // A root terminal has no DISPLAY, and Chromium quit looking for one before the switch ran.
    expect(adminRelaunchArgs(['--no-sandbox', '--admin-rights', 'on', '--user', 'antonio'], true)).toEqual(['--ozone-platform=headless', '--disable-gpu', '--log-level=3', '--no-sandbox', '--admin-rights', 'on', '--user', 'antonio'])
    expect(adminRelaunchArgs(['--admin-rights', 'on'], true)).toEqual(['--no-sandbox', '--ozone-platform=headless', '--disable-gpu', '--log-level=3', '--admin-rights', 'on'])
    expect(adminRelaunchArgs(['.', '--admin-rights=off'], false)).toEqual(['--ozone-platform=headless', '--disable-gpu', '--log-level=3', '.', '--admin-rights=off'])
    // Already started that way, so it never starts itself over and over.
    expect(adminRelaunchArgs(['--ozone-platform=headless', '--admin-rights', 'on'], true)).toBeNull()
  })

  it('from a root terminal, takes the account from --user, or from how root was reached, and never root', async () => {
    expect(adminUserFromArgv(['scterra', '--no-sandbox', '--admin-rights', 'on', '--user', 'alex'])).toBe('alex')
    expect(adminUserFromArgv(['scterra', '--user=alex'])).toBe('alex')
    expect(adminUserFromArgv(['scterra', '--admin-rights', 'on'])).toBeNull()
    const uidOf = async (name: string) => ({ alex: 1000, root: 0 })[name] ?? null
    expect(await rootCaller('alex', {}, uidOf)).toBe(1000)
    // A name given wins over how root was reached.
    expect(await rootCaller('alex', { SUDO_UID: '1001' }, uidOf)).toBe(1000)
    expect(await rootCaller('root', {}, uidOf)).toBeNull()
    expect(await rootCaller('nobody-here', {}, uidOf)).toBeNull()
    // Nothing odd reaches `id`.
    expect(await rootCaller('alex; rm -rf /', {}, uidOf)).toBeNull()
    expect(await rootCaller('-u', {}, uidOf)).toBeNull()
    expect(await rootCaller(null, { SUDO_UID: '1000' }, uidOf)).toBe(1000)
    expect(await rootCaller(null, { PKEXEC_UID: '1002', SUDO_UID: '1000' }, uidOf)).toBe(1002)
    expect(await rootCaller(null, { SUDO_UID: '0' }, uidOf)).toBeNull()
    expect(await rootCaller(null, {}, uidOf)).toBeNull()
  })

  // The scripts are bash, run on Linux only.
  it.skipIf(process.platform === 'win32')('names the account that ran sudo, and pkexec’s caller when there is one', () => {
    // Only the lines that work out who asked: the rest needs root.
    const callerOf = (script: string, env: Record<string, string>) => {
      const head = script.split('\n').filter((line) => /^(PATH|caller)=|^case "\$caller"/.test(line)).join('\n')
      const result = spawnSync('/bin/bash', ['-c', `${head}\necho "$caller"`], { env: { PATH: '/usr/bin:/bin', ...env }, encoding: 'utf8' })
      return { code: result.status, caller: result.stdout.trim() }
    }
    for (const script of [SETUP_SCRIPT, REMOVE_SCRIPT]) {
      expect(callerOf(script, { SUDO_UID: '1000' })).toEqual({ code: 0, caller: '1000' })
      expect(callerOf(script, { PKEXEC_UID: '1001', SUDO_UID: '1000' })).toEqual({ code: 0, caller: '1001' })
      // Root itself, or nobody said: it stops rather than write a rule for root.
      expect(callerOf(script, { SUDO_UID: '0' }).code).toBe(30)
      expect(callerOf(script, {}).code).toBe(30)
    }
  })
})
