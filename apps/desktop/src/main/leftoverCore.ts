import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'

/** How scTerra starts the core (vpn.ts), as the system lists it. */
const CORE_LINE = /(^|[/ ])xray run -c stdin:$/

const ask = (program: string, args: string[]) => new Promise<string>((resolve) => execFile(program, args, { timeout: 5000, windowsHide: true }, (error, stdout) => resolve(error ? '' : stdout.trim())))

/** Whether this process is a core of scTerra's. Numbers are used again, so the system is asked what it runs now. */
async function isCore(pid: number): Promise<boolean> {
  if (process.platform === 'win32') return /^"xray\.exe"/i.test(await ask('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']))
  // Without -ww, a Mac cuts the line at 79 letters.
  if (process.platform === 'darwin') return CORE_LINE.test(await ask('/bin/ps', ['-ww', '-p', String(pid), '-o', 'command=']))
  return CORE_LINE.test((await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).replaceAll('\0', ' ').trim())
}

/**
 * Ends the core of a scTerra that crashed. Nothing tells a core that its browser has gone, so it stayed,
 * signed in to its server and open to any program here, one more after every crash.
 */
export async function endLeftoverCore(pid: number): Promise<void> {
  if (!(await isCore(pid))) return
  try {
    process.kill(pid)
  } catch {
    // Gone meanwhile.
  }
}
