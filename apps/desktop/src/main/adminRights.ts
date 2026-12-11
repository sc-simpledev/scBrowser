import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AdminRights, TerminalSudoHelper } from '@scbrowser/shared'

/**
 * "Remember admin rights": the person gives an administrator's password once, and from then on
 * updates (.deb) and whole-computer TUN start without asking. Linux only. It works through a small
 * root-owned helper and a sudoers rule that lets this one account run that one program without a
 * password. The helper does three fixed things and checks each, so the rule gives no more than they
 * need: it installs only a .deb whose checksum GitHub lists for scTerra's latest release, and it
 * runs its own copy of the VPN core as the person, with only the right to manage networks.
 *
 * Anything running as this account can then do those things too, which is why it's off unless chosen.
 *
 * scTerminal's sudo is a further step, chosen apart with the password again: root's own file
 * (terminal-<uid>) then lets the helper run what the person types after sudo in scTerminal, as root,
 * asking as that file says (not at all, y/N, or a password of scTerminal's own). Without the file the
 * helper runs nothing; with it at "don't ask", anything running as this account can be root.
 */
export const HELPER_DIR = '/usr/local/libexec/scterra'
export const HELPER_PATH = `${HELPER_DIR}/scterra-helper`
export const HELPER_VERSION = 2
/** The feed the helper checks updates against. Fixed in the helper, so nobody can point it elsewhere. */
export const HELPER_FEED = 'https://github.com/sc-simpledev/scTerra/releases/latest/download/latest-linux.yml'
/** Where the .deb puts the VPN core, which the helper takes a fresh copy of after an update. */
const DEB_CORE = '/opt/scTerra/resources/xray/xray'

/** The same values `tun.ts` uses: the helper has them fixed rather than taking them from the caller. */
export const HELPER_TUN = { device: 'scterra0', mark: 0x5c7e, table: 5342 } as const

/** Reads the update feed's checksums of .deb files, one per line. Kept apart so it can be tested. */
export const LISTED_DEB_SUMS = `listed_sums() {
  awk '/url:/ { deb = ($0 ~ /\\.deb[[:space:]]*$/); next } deb && /sha512:/ { sub(/.*sha512:[[:space:]]*/, ""); sub(/[[:space:]]+$/, ""); print; deb = 0 }'
}`

/**
 * Copies the file the person named ($1) into root's own folder ($2), read with their rights so
 * the path can't reach anything of root's. Through a pipe, not straight into the file: the reading
 * runs as them, so a program of theirs could take it over and leave a process holding the file open,
 * to write into it after the checksum was checked and before dpkg reads it. A pipe it holds only
 * keeps this waiting, and everything it sends is in the copy before the check. The cap keeps root
 * from writing more than any release could be. Kept apart so it can be tested.
 */
export const TAKE_COPY = `take_copy() {
  (set -o pipefail; as_caller cat -- "$1" 2>/dev/null | head -c 1000000000 > "$2")
}`

/** The helper itself. Root runs it with no password, so it trusts nothing it's handed. */
export const HELPER_SCRIPT = `#!/bin/bash
# scTerra's helper, put here when someone chose to let scTerra keep administrator rights.
# sudo runs it as root without a password for them, so it does only these few things, each
# checked here. Turning the option off in scTerra (or removing scTerra's .deb) takes it away.
# It runs commands as root only for someone who also turned on scTerminal's sudo, which needs
# the password again and leaves root's own file saying how to ask.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
dir=${HELPER_DIR}
version=${HELPER_VERSION}
feed=${HELPER_FEED}
device=${HELPER_TUN.device} mark=${HELPER_TUN.mark} table=${HELPER_TUN.table}
caller=\${SUDO_UID:-} group=\${SUDO_GID:-}
case "$caller" in ''|0|*[!0-9]*) echo "scTerra's helper runs through sudo, for the person who set it up." >&2; exit 2;; esac
case "$group" in ''|*[!0-9]*) exit 2;; esac
# Runs a command as the person who asked, with their own rights.
as_caller() { setpriv --reuid "$caller" --regid "$group" --init-groups -- "$@"; }
${LISTED_DEB_SUMS}
${TAKE_COPY}
# scTerminal's sudo: there only when the person turned it on, with the password. Root's alone, so
# nothing running as them can raise it.
terminal="$dir/terminal-$caller"

tun() {
  rules() {
    for family in -4 -6; do
      ip $family rule $1 not fwmark $mark table $table priority 9000
      ip $family rule $1 table main suppress_prefixlength 0 priority 8999
    done
  } 2>/dev/null
  down() {
    rules del
    ip -4 route flush table $table 2>/dev/null
    ip -6 route flush table $table 2>/dev/null
    [ -n "\${pid:-}" ] && kill "$pid" 2>/dev/null
    [ -n "\${holder:-}" ] && kill "$holder" 2>/dev/null
  }
  trap down EXIT
  trap 'exit 0' HUP INT TERM
  # The core opens the device as the person, which most systems allow and leave to the capability.
  [ $(( 0$(stat -c %a /dev/net/tun 2>/dev/null || echo 0) & 06 )) = 6 ] || exit 16
  rules del
  IFS= read -r config || exit 0
  # The core runs as the person, holding only the right to manage networks, so its settings (which
  # can name files to write, say) reach no further than they could themselves.
  printf %s "$config" | base64 -d | env -i PATH=/usr/bin:/bin setpriv --reuid "$caller" --regid "$group" --init-groups --inh-caps +net_admin --ambient-caps +net_admin -- "$dir/xray" run -c stdin: >/dev/null 2>&1 &
  pid=$!
  tries=0
  until ip link show "$device" >/dev/null 2>&1; do
    kill -0 "$pid" 2>/dev/null || exit 13
    tries=$((tries + 1))
    [ "$tries" -gt 100 ] && exit 14
    sleep 0.1
  done
  ip addr add 172.19.0.1/30 dev "$device"
  ip -6 addr add fd7a:5c7e::1/126 dev "$device" 2>/dev/null
  ip link set "$device" up
  ip -4 route add default dev "$device" table $table || exit 15
  ip -6 route add default dev "$device" table $table 2>/dev/null
  rules add
  echo READY
  exec 3<&0
  ( while IFS= read -r _; do :; done; kill "$pid" 2>/dev/null ) <&3 &
  holder=$!
  wait "$pid"
}

update() {
  work=$(mktemp -d /var/lib/scterra-update-XXXXXX) || exit 21
  trap 'rm -rf "$work"' EXIT
  # Read with the person's own rights, so the path they give can't reach anything of root's.
  take_copy "\${1:-}" "$work/update.deb" || exit 20
  listed=$(set -o pipefail; curl -fsSL --proto '=https' --proto-redir '=https' --max-time 60 "$feed" | listed_sums) || exit 24
  have=$(openssl dgst -sha512 -binary "$work/update.deb" | base64 -w0) || exit 25
  # Only scTerra's latest release as GitHub lists it: anything else asks for a password as before.
  printf '%s\\n' "$listed" | grep -qxF -- "$have" || exit 25
  # Only read as a package once it's known to be the release, so root never parses a file from anywhere else.
  [ "$(dpkg-deb -f "$work/update.deb" Package 2>/dev/null)" = scterra ] || exit 23
  dpkg -i "$work/update.deb" >/dev/null 2>&1 || apt-get install -f -y >/dev/null 2>&1 || exit 26
  # The package just checked brings its own copy of the VPN core, which replaces the helper's.
  if [ -x ${DEB_CORE} ]; then
    install -m 755 -o root -g root ${DEB_CORE} "$dir/xray.new" && mv -f "$dir/xray.new" "$dir/xray"
  fi
  exit 0
}

remove() {
  rm -f "/etc/sudoers.d/scterra-$caller" "$terminal"
  # Someone else on this computer may still use it.
  ls /etc/sudoers.d/scterra-* >/dev/null 2>&1 || rm -rf "$dir"
  exit 0
}

terminal_level() {
  level=off
  [ -f "$terminal" ] && read -r level _ < "$terminal"
  echo "$level"
  exit 0
}

# Runs a command as root for scTerminal's sudo ($1 the folder it was typed in, then the command),
# asking first on the terminal itself if root's file says to.
run() {
  [ -f "$terminal" ] || { echo "scTerminal's sudo isn't turned on." >&2; exit 40; }
  read -r level hash < "$terminal" || exit 40
  folder=\${1:-}
  [ $# -gt 1 ] || exit 2
  shift
  name=$(getent passwd "$caller" | cut -d: -f1)
  home=$(getent passwd "$caller" | cut -d: -f6)
  case "$level" in
    allow) ;;
    ask)
      printf 'scTerminal: run this as root?  %s\\n[y/N] ' "$*" 2>/dev/null >/dev/tty || { echo "scTerminal's sudo asks in a terminal, and there isn't one." >&2; exit 41; }
      IFS= read -r answer </dev/tty || exit 41
      case "$answer" in y|Y|yes|Yes|YES) ;; *) echo 'Not run.' >/dev/tty; exit 1 ;; esac
      ;;
    password)
      salt=\${hash#\\$6\\$}
      salt=\${salt%%\\$*}
      # Nothing typed shows, from before the question until after the last try, typed ahead or not.
      trap 'stty echo </dev/tty 2>/dev/null; exit 1' HUP INT TERM
      stty -echo </dev/tty 2>/dev/null
      for try in 1 2 3; do
        printf '[scTerminal] password for root: ' 2>/dev/null >/dev/tty || { echo "scTerminal's sudo asks in a terminal, and there isn't one." >&2; exit 41; }
        IFS= read -r given </dev/tty
        got=$?
        printf '\\n' >/dev/tty
        [ $got = 0 ] || { stty echo </dev/tty 2>/dev/null; exit 41; }
        [ "$(printf %s "$given" | openssl passwd -6 -salt "$salt" -stdin 2>/dev/null)" = "$hash" ] && break
        sleep 2
        [ $try = 3 ] && { stty echo </dev/tty 2>/dev/null; echo 'Wrong password three times, so nothing ran.' >/dev/tty; exit 1; }
        echo 'Sorry, try again.' >/dev/tty
      done
      stty echo </dev/tty 2>/dev/null
      trap - HUP INT TERM
      ;;
    *) exit 40 ;;
  esac
  # Where it was typed, as sudo does, or their home folder if root can't go there; HOME is theirs.
  cd -- "$folder" 2>/dev/null || cd -- "$home" 2>/dev/null || cd /
  exec env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME="\${home:-/root}" USER=root LOGNAME=root SHELL=/bin/bash TERM="\${TERM:-xterm-256color}" LANG="\${LANG:-C.UTF-8}" SUDO_USER="$name" SUDO_UID="$caller" SUDO_GID="$group" "$@"
}

case "\${1:-}" in
  check) echo "scterra-helper $version"; exit 0 ;;
  tun) tun ;;
  update) update "\${2:-}" ;;
  remove) remove ;;
  run) shift; run "$@" ;;
  terminal-level) terminal_level ;;
  terminal-off) rm -f "$terminal"; exit 0 ;;
  *) exit 2 ;;
esac
`

/**
 * Run once through pkexec, as root, with the helper on stdin. pkexec says who asked (PKEXEC_UID),
 * so the rule names that account and no other; `--admin-rights on` in a terminal runs it through
 * sudo instead, which says so in SUDO_UID. Every folder above the helper has to be root's
 * alone, or someone else could put their own program where sudo will look.
 */
export const SETUP_SCRIPT = `
PATH=/usr/sbin:/usr/bin:/sbin:/bin
caller=\${PKEXEC_UID:-\${SUDO_UID:-}}
case "$caller" in ''|0|*[!0-9]*) exit 30 ;; esac
source=$1 hash=$2
for tool in sudo visudo setpriv ip curl openssl dpkg-deb; do command -v $tool >/dev/null 2>&1 || exit 31; done
[ -d /etc/sudoers.d ] && grep -Eq '^[[:space:]]*[@#]includedir[[:space:]]+/etc/sudoers\\.d' /etc/sudoers || exit 33
for folder in / /usr /usr/local /usr/local/libexec; do
  [ -e "$folder" ] || continue
  set -- $(stat -c '%u %a' "$folder")
  [ "$1" = 0 ] && [ $(( 0$2 & 022 )) = 0 ] || exit 37
done
work=$(mktemp -d /var/lib/scterra-setup-XXXXXX) || exit 10
trap 'rm -rf "$work"' EXIT
IFS= read -r helper || exit 34
printf %s "$helper" | base64 -d > "$work/helper" || exit 34
# scTerminal's sudo, when that's being turned on: how it asks, with its password hashed here, as root.
IFS= read -r terminal || terminal=
case "$terminal" in
  '') ;;
  allow|ask) printf '%s\\n' "$terminal" > "$work/terminal" ;;
  password)
    IFS= read -r secret || secret=
    [ -n "$secret" ] || exit 38
    hashed=$(printf %s "$secret" | openssl passwd -6 -stdin 2>/dev/null) || exit 38
    case "$hashed" in '$6$'*) ;; *) exit 38 ;; esac
    printf 'password %s\\n' "$hashed" > "$work/terminal"
    ;;
  *) exit 38 ;;
esac
cp -- "$source" "$work/xray" || exit 11
[ "$(sha256sum "$work/xray" | cut -d' ' -f1)" = "$hash" ] || exit 12
printf '#%s ALL=(root) NOPASSWD: ${HELPER_PATH}\\n' "$caller" > "$work/rule"
visudo -cqf "$work/rule" || exit 35
install -d -m 755 -o root -g root ${HELPER_DIR} || exit 36
install -m 755 -o root -g root "$work/xray" ${HELPER_DIR}/xray || exit 36
install -m 755 -o root -g root "$work/helper" ${HELPER_PATH} || exit 36
install -m 440 -o root -g root "$work/rule" "/etc/sudoers.d/scterra-$caller" || exit 36
if [ -f "$work/terminal" ]; then install -m 600 -o root -g root "$work/terminal" "${HELPER_DIR}/terminal-$caller" || exit 36; fi
`

/**
 * Copies the VPN core (or Windows' driver) to where a script run as root takes it from, and gives its
 * hash. The hash is of what was read from scTerra's own files, not of the copy: the copy sits in this
 * account's folder, so a program of this account's could swap it between being written and being
 * hashed, and root would take that program instead, the hash matching. Root's check of its own copy
 * catches any swap after this. Used here and by tun.ts.
 */
export async function copyCore(from: string, to: string): Promise<string> {
  const bytes = await readFile(from)
  await writeFile(to, bytes, { mode: 0o700 })
  return createHash('sha256').update(bytes).digest('hex')
}

/** Whether this computer lets anyone open the TUN device, as most do, leaving it to the right to manage networks. */
export function tunDeviceOpen(): boolean {
  try {
    return (statSync('/dev/net/tun').mode & 0o006) === 0o006
  } catch {
    return false
  }
}

/** Taking it away when the helper can't be run any more (someone changed sudo): through pkexec, as root. */
export const REMOVE_SCRIPT = `
PATH=/usr/sbin:/usr/bin:/sbin:/bin
caller=\${PKEXEC_UID:-\${SUDO_UID:-}}
case "$caller" in ''|0|*[!0-9]*) exit 30 ;; esac
rm -f "/etc/sudoers.d/scterra-$caller" "${HELPER_DIR}/terminal-$caller"
ls /etc/sudoers.d/scterra-* >/dev/null 2>&1 || rm -rf ${HELPER_DIR}
`

const SETUP_REASONS: Record<number, string> = {
  126: 'The request was cancelled, so nothing changed.',
  127: "Linux didn't accept that password, so nothing changed.",
  30: "Linux didn't say who asked, so nothing changed.",
  31: 'This computer is missing a tool it needs (sudo, visudo, setpriv, ip, curl, openssl or dpkg-deb).',
  33: "This computer's sudo doesn't read /etc/sudoers.d, so the rule couldn't be added.",
  34: "The helper couldn't be passed along.",
  35: 'sudo refused the rule, so nothing changed.',
  36: "The helper couldn't be put in place.",
  37: `A folder above ${HELPER_DIR} can be changed by others, so a helper there wouldn't be safe.`,
  10: "A safe folder to work in couldn't be made.",
  11: "The VPN core couldn't be copied.",
  12: "The VPN core didn't match its check.",
  38: "scTerminal's password couldn't be set: this computer's openssl may be too old to hash it."
}

export const isSupported = () => process.platform === 'linux'

/** Whether a program is on the PATH, without running it. */
const onPath = (command: string) => (process.env.PATH ?? '').split(':').some((folder) => folder && existsSync(join(folder, command)))

const UNSUPPORTED =
  process.platform === 'darwin'
    ? 'Not on a Mac yet: a helper that keeps its rights there needs scTerra to be signed by Apple.'
    : process.platform === 'win32'
      ? 'On Windows, turn it on in Settings › About › Remember admin rights.'
      : 'Only on Linux and Windows for now.'

interface Run {
  code: number | null
  stdout: string
  stderr: string
}

/** Runs a program, handing it `input`, and gives back how it ended. Nothing goes through a shell. */
export function run(command: string, args: string[], input = '', timeoutMs = 30_000, env?: Record<string, string>): Promise<Run> {
  return new Promise((resolve) => {
    // windowsHide: no console window flashing up on Windows for each whoami, schtasks or reg.
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.stdout.on('data', (data: Buffer) => (stdout = (stdout + data.toString()).slice(-2000)))
    child.stderr.on('data', (data: Buffer) => (stderr = (stderr + data.toString()).slice(-2000)))
    child.stdin.on('error', () => undefined)
    child.stdin.end(input)
    child.once('error', () => {
      clearTimeout(timer)
      resolve({ code: 127, stdout, stderr })
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

export type HelperVerb = 'check' | 'tun' | 'update' | 'remove' | 'run' | 'terminal-level' | 'terminal-off'

/** sudo, never asking: a rule that's gone just fails rather than waiting on a password nobody sees. */
export const helperArgs = (verb: HelperVerb, ...rest: string[]) => ['-n', HELPER_PATH, verb, ...rest]

/** The version of the helper that answers for this account without a password, or 0 if none does. */
export async function helperVersion(): Promise<number> {
  // Not there, nothing to ask sudo about: asking anyway would leave a refusal in the system's log.
  if (!isSupported() || !existsSync(HELPER_PATH)) return 0
  const { code, stdout } = await run('sudo', helperArgs('check'), '', 5000)
  const found = code === 0 ? /^scterra-helper (\d+)/.exec(stdout) : null
  return found ? Number(found[1]) : 0
}

/** Whether the helper answers for this account without a password, right now. */
export async function helperReady(): Promise<boolean> {
  return (await helperVersion()) > 0
}

/** How scTerminal's sudo asks, as root's own file says, or 'off' (an older helper has none). */
export async function terminalSudoLevel(): Promise<TerminalSudoHelper | 'off'> {
  if (!isSupported()) return 'off'
  const { code, stdout } = await run('sudo', helperArgs('terminal-level'), '', 5000)
  const level = stdout.trim()
  return code === 0 && (level === 'allow' || level === 'ask' || level === 'password') ? level : 'off'
}

/**
 * Turns scTerminal's sudo on, or changes how it asks. Only root may write that, so the
 * administrator's password is asked for (pkexec), and the helper is brought up to date with it.
 * It needs Remember admin rights on first, as the person asked.
 */
export async function setTerminalSudoLevel(corePath: string, level: TerminalSudoHelper, password = ''): Promise<{ ok: boolean; reason?: string }> {
  if (!isSupported()) return { ok: false, reason: UNSUPPORTED }
  if (!(await helperReady())) return { ok: false, reason: 'Turn on Remember admin rights first (Settings › About).' }
  if (level === 'password' && (!password || /[\r\n]/.test(password) || password.length > 200)) return { ok: false, reason: 'Choose a password for scTerminal (one line, up to 200 characters).' }
  if (!onPath('pkexec')) return { ok: false, reason: 'This computer has no pkexec (polkit) to ask for the password with.' }
  const folder = await mkdtemp(join(tmpdir(), 'scterra-admin-'))
  try {
    const copy = join(folder, 'xray')
    const hash = await copyCore(corePath, copy)
    // On stdin, never the command line, which anyone on the computer can read while it runs.
    const input = `${Buffer.from(HELPER_SCRIPT).toString('base64')}\n${level}\n${level === 'password' ? `${password}\n` : ''}`
    const { code } = await run('pkexec', ['/bin/bash', '-c', SETUP_SCRIPT, 'scterra-admin', copy, hash], input, 180_000)
    if (code !== 0) return { ok: false, reason: SETUP_REASONS[code ?? -1] ?? "scTerminal's sudo couldn't be set up." }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
  return (await terminalSudoLevel()) === level ? { ok: true } : { ok: false, reason: "The helper was updated, but it doesn't say scTerminal's sudo is on. sudo's own settings may say otherwise." }
}

/** Takes scTerminal's sudo away. The helper does it with no password; one that's gone has nothing to take away. */
export async function turnOffTerminalSudo(): Promise<void> {
  if (isSupported()) await run('sudo', helperArgs('terminal-off'), '', 5000)
}

export async function adminRights(): Promise<AdminRights> {
  if (!isSupported()) return { supported: false, enabled: false, reason: UNSUPPORTED }
  return { supported: true, enabled: await helperReady() }
}

/** Asks for the password once (pkexec), and puts the helper and its rule in place. */
export async function enableAdminRights(corePath: string): Promise<AdminRights> {
  if (!isSupported()) return { supported: false, enabled: false, reason: UNSUPPORTED }
  if (await helperReady()) return { supported: true, enabled: true }
  if (!onPath('pkexec')) return { supported: true, enabled: false, reason: 'This computer has no pkexec (polkit) to ask for the password with.' }
  // Root can't read inside a running AppImage's mount, so it's given a copy to check and take.
  const folder = await mkdtemp(join(tmpdir(), 'scterra-admin-'))
  try {
    const copy = join(folder, 'xray')
    const hash = await copyCore(corePath, copy)
    const { code } = await run('pkexec', ['/bin/bash', '-c', SETUP_SCRIPT, 'scterra-admin', copy, hash], `${Buffer.from(HELPER_SCRIPT).toString('base64')}\n`, 180_000)
    if (code !== 0) return { supported: true, enabled: false, reason: SETUP_REASONS[code ?? -1] ?? "The helper couldn't be set up." }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
  const enabled = await helperReady()
  return enabled ? { supported: true, enabled } : { supported: true, enabled, reason: "The helper was put in place, but sudo won't run it without a password. sudo's own settings may say otherwise." }
}

/** Takes the rights away: through the helper itself, which needs no password, or else pkexec. */
export async function disableAdminRights(): Promise<AdminRights> {
  if (!isSupported()) return { supported: false, enabled: false, reason: UNSUPPORTED }
  const removed = await run('sudo', helperArgs('remove'), '', 10_000)
  if (removed.code !== 0 || (await helperReady())) {
    const { code } = await run('pkexec', ['/bin/bash', '-c', REMOVE_SCRIPT, 'scterra-admin'], '', 180_000)
    if (code !== 0) return { supported: true, enabled: await helperReady(), reason: SETUP_REASONS[code ?? -1] ?? "The rights couldn't be taken away." }
  }
  return { supported: true, enabled: await helperReady() }
}

/**
 * Installs a downloaded .deb through the helper, which checks it against GitHub's latest release
 * first. False means it didn't (it may not be the latest, or GitHub couldn't be reached), and the
 * usual password prompt should do it instead.
 */
export async function installDebWithHelper(path: string): Promise<boolean> {
  const { code } = await run('sudo', helperArgs('update', path), '', 300_000)
  return code === 0
}

/** For installing as scTerra quits: the helper carries on by itself once scTerra has gone. */
export function installDebOnExit(path: string): void {
  const child = spawn('sudo', helperArgs('update', path), { detached: true, stdio: 'ignore' })
  child.on('error', () => undefined)
  child.unref()
}

/** `--admin-rights on` or `--admin-rights=off` on the command line, if it's there. */
export function adminSwitchFromArgv(argv: string[]): 'on' | 'off' | null {
  for (const [index, arg] of argv.entries()) {
    const value = arg === '--admin-rights' ? argv[index + 1] : arg.startsWith('--admin-rights=') ? arg.slice('--admin-rights='.length) : undefined
    if (value === 'on' || value === 'off') return value
  }
  return null
}

/**
 * What the terminal switch needs on Chromium's own command line: no display (a root terminal has
 * none, and Chromium picks one before any of scTerra's code runs, then quits without it, so
 * `appendSwitch` comes too late), no GPU, only fatal Chromium messages, and no sandbox as root (it
 * refuses to start there with one). The Linux launcher adds them; this says what a copy started
 * any other way must be started again with, or null when they're already there.
 */
export const ADMIN_QUIET_SWITCHES = ['--ozone-platform=headless', '--disable-gpu', '--log-level=3'] as const

export function adminRelaunchArgs(args: string[], root: boolean): string[] | null {
  if (args.includes('--ozone-platform=headless')) return null
  return [...(root && !args.includes('--no-sandbox') ? ['--no-sandbox'] : []), ...ADMIN_QUIET_SWITCHES, ...args]
}

/** `--user name` or `--user=name`: whose rights a root terminal remembers. */
export function adminUserFromArgv(argv: string[]): string | null {
  for (const [index, arg] of argv.entries()) {
    const value = arg === '--user' ? argv[index + 1] : arg.startsWith('--user=') ? arg.slice('--user='.length) : undefined
    if (value !== undefined) return value
  }
  return null
}

/** A Linux account name as useradd allows it, so nothing else reaches `id`. */
const ACCOUNT = /^[a-z_][a-z0-9_.-]{0,31}\$?$/i

/**
 * Whose rights a root terminal sets up: the account named with --user, else the one that became root
 * through sudo or pkexec (a root terminal opened from the menu usually says). Never root itself.
 */
export async function rootCaller(user: string | null, env: Record<string, string | undefined>, uidOf: (name: string) => Promise<number | null> = accountUid): Promise<number | null> {
  if (user !== null) {
    if (!ACCOUNT.test(user)) return null
    const uid = await uidOf(user)
    return uid !== null && uid > 0 ? uid : null
  }
  for (const value of [env.PKEXEC_UID, env.SUDO_UID]) if (value && /^\d+$/.test(value) && Number(value) > 0) return Number(value)
  return null
}

async function accountUid(name: string): Promise<number | null> {
  const { code, stdout } = await run('id', ['-u', '--', name], '', 5000)
  return code === 0 && /^\d+$/.test(stdout.trim()) ? Number(stdout.trim()) : null
}

export interface TerminalCaller {
  /** Running as root already, as in a root terminal: no sudo to go through. */
  root: boolean
  /** From --user, for a root terminal. */
  user: string | null
  env: Record<string, string | undefined>
}

/**
 * The Remember admin rights switch, from a terminal: sudo asks for the password there rather than a
 * polkit window, and the rule names the account that ran sudo. From a root terminal it runs the same
 * scripts itself, for the account named with --user. Prints what happened and gives the exit code.
 */
export async function adminRightsFromTerminal(on: boolean, corePath: string, print: (line: string) => void, caller: TerminalCaller = { root: process.getuid?.() === 0, user: null, env: process.env }): Promise<number> {
  if (!isSupported()) return (print(UNSUPPORTED), 1)
  if (caller.root) return asRoot(on, corePath, print, caller)
  if (caller.user !== null) return (print('--user is for a root terminal. From your own account, leave it out: the rights are for whoever runs it.'), 1)
  if (!onPath('sudo')) return (print('This computer has no sudo to ask for the password with.'), 1)
  const ready = await helperReady()
  if (on === ready) return (print(on ? 'Admin rights are already remembered for this account.' : 'Admin rights aren’t remembered for this account, so there was nothing to take away.'), 0)
  if (!on) {
    // The helper takes itself away with no password; sudo asks only if that fails.
    const removed = await run('sudo', helperArgs('remove'), '', 10_000)
    if (removed.code !== 0 || (await helperReady())) {
      const { code } = await run('sudo', ['/bin/bash', '-c', REMOVE_SCRIPT, 'scterra-admin'], '', 300_000)
      if (code !== 0) return (print(TERMINAL_REASONS[code ?? -1] ?? SETUP_REASONS[code ?? -1] ?? "The rights couldn't be taken away."), 1)
    }
    return (await helperReady()) ? (print("The rights are still there. sudo's own settings may say otherwise."), 1) : (print('Admin rights are no longer remembered. scTerra asks for the password again.'), 0)
  }
  const folder = await mkdtemp(join(tmpdir(), 'scterra-admin-'))
  try {
    const copy = join(folder, 'xray')
    const hash = await copyCore(corePath, copy)
    // sudo asks on the terminal itself, so the helper can still come in on stdin.
    const { code } = await run('sudo', ['/bin/bash', '-c', SETUP_SCRIPT, 'scterra-admin', copy, hash], `${Buffer.from(HELPER_SCRIPT).toString('base64')}\n`, 300_000)
    if (code !== 0) return (print(TERMINAL_REASONS[code ?? -1] ?? SETUP_REASONS[code ?? -1] ?? "The helper couldn't be set up."), 1)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
  if (!(await helperReady())) return (print("The helper was put in place, but sudo won't run it without a password. sudo's own settings may say otherwise."), 1)
  print('Admin rights are remembered for this account: updates install and the whole-computer VPN starts without asking. Turn it off in Settings › About, or with --admin-rights off.')
  return 0
}

/** From a root terminal: the scripts run straight away, for the account given, with no password asked. */
async function asRoot(on: boolean, corePath: string, print: (line: string) => void, caller: TerminalCaller): Promise<number> {
  const uid = await rootCaller(caller.user, caller.env)
  if (uid === null) {
    print(caller.user === null ? 'As root, say whose rights to remember: add --user and your own account name, as in scterra --admin-rights on --user yourname.' : `There's no account called “${caller.user}” on this computer (root itself can't have them).`)
    return 1
  }
  const who = caller.user ?? `account ${uid}`
  const remembered = () => existsSync(`/etc/sudoers.d/scterra-${uid}`) && existsSync(HELPER_PATH)
  if (on === remembered()) return (print(on ? `Admin rights are already remembered for ${who}.` : `Admin rights aren’t remembered for ${who}, so there was nothing to take away.`), 0)
  // The scripts name the account from PKEXEC_UID, as when pkexec runs them.
  const env = { PKEXEC_UID: String(uid) }
  if (!on) {
    const { code } = await run('/bin/bash', ['-c', REMOVE_SCRIPT, 'scterra-admin'], '', 60_000, env)
    if (code !== 0 || remembered()) return (print(SETUP_REASONS[code ?? -1] ?? "The rights couldn't be taken away."), 1)
    return (print(`Admin rights are no longer remembered for ${who}. scTerra asks for the password again.`), 0)
  }
  const folder = await mkdtemp(join(tmpdir(), 'scterra-admin-'))
  try {
    const copy = join(folder, 'xray')
    const hash = await copyCore(corePath, copy)
    const { code } = await run('/bin/bash', ['-c', SETUP_SCRIPT, 'scterra-admin', copy, hash], `${Buffer.from(HELPER_SCRIPT).toString('base64')}\n`, 300_000, env)
    if (code !== 0) return (print(SETUP_REASONS[code ?? -1] ?? "The helper couldn't be set up."), 1)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
  if (!remembered()) return (print("The helper couldn't be set up."), 1)
  print(`Admin rights are remembered for ${who}: updates install and the whole-computer VPN starts without asking. Turn it off in Settings › About, or with --admin-rights off.`)
  return 0
}

/** What sudo's own exit codes mean, where pkexec's would differ. */
const TERMINAL_REASONS: Record<number, string> = {
  1: "sudo didn't run it: the password was wrong, or this account can't use sudo. Nothing changed."
}
