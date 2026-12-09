import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFile, readlink } from 'node:fs/promises'
import { basename } from 'node:path'
import { captureWindow, windowPids, type WindowBitmap } from './x11Client'

export type { WindowBitmap } from './x11Client'

/** A top-level window on the desktop. */
export interface AppWindow {
  id: string
  title: string
  pid: number
  x: number
  y: number
  width: number
  height: number
  /** Its process's names (program and path), for the check against apps the assistant may never use. */
  process: string[]
  /** Its window class (Linux). */
  wmClass?: string
}

/**
 * One computer's way of seeing and driving windows. Each method takes fixed words and numbers
 * only: nothing the model sends is ever run as a command or a script.
 */
export interface AppDriver {
  /** Visible windows, front first where it can tell. */
  windows(signal?: AbortSignal): Promise<AppWindow[]>
  /** The window that has the keyboard, or null. */
  active(signal?: AbortSignal): Promise<AppWindow | null>
  focus(window: AppWindow, signal?: AbortSignal): Promise<void>
  /** A click at a point on the screen, in the same units as window positions. */
  click(x: number, y: number, button: 'left' | 'right', double: boolean, signal?: AbortSignal): Promise<void>
  type(text: string, signal?: AbortSignal): Promise<void>
  /** A combination appKey gave, such as ctrl+s. */
  key(combo: string, signal?: AbortSignal): Promise<void>
  scroll(x: number, y: number, direction: 'up' | 'down', amount: number, signal?: AbortSignal): Promise<void>
  /** The source id Chromium's window capture gives this window. */
  sourceId(window: AppWindow): string
  /**
   * The window's own pixels, read from the display itself rather than through Chromium, for where
   * Chromium can't capture it (on Wayland its capture goes through the screen-sharing portal).
   */
  capture?(window: AppWindow, signal?: AbortSignal): Promise<WindowBitmap | null>
  /** The whole screen's size in the units of window positions, where a window is cut from a picture of it. */
  screenSize?(signal?: AbortSignal): Promise<{ width: number; height: number } | null>
  dispose(): void
}

const run = (file: string, args: string[], signal?: AbortSignal, timeout = 8000, env?: NodeJS.ProcessEnv) =>
  new Promise<string>((resolve, reject) => {
    execFile(file, args, { timeout, signal, maxBuffer: 4 * 1024 * 1024, windowsHide: true, ...(env ? { env } : {}) }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// ———————————————————————————— Linux, X11, through xdotool ————————————————————————————

const X_KEYS: Record<string, string> = {
  enter: 'Return', tab: 'Tab', escape: 'Escape', backspace: 'BackSpace', delete: 'Delete', space: 'space', up: 'Up', down: 'Down', left: 'Left', right: 'Right',
  home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next', plus: 'plus', minus: 'minus'
}

/** A combination as xdotool names it: ctrl+shift+z, ctrl+Return. */
export const xdotoolKey = (combo: string) =>
  combo
    .split('+')
    .map((part) => X_KEYS[part] ?? part)
    .join('+')

const numberId = (id: string) => {
  if (!/^\d{1,12}$/.test(id)) throw new Error('Not a window id.')
  return id
}

/** How the X11 driver runs. */
export interface X11Options {
  /**
   * The X server is XWayland, in a Wayland session. Its window manager is the compositor, which
   * leaves X with no active window while a Wayland window is in front; the keyboard focus X keeps
   * then is a stand-in, so it's never taken for the window in front, and a window is only brought
   * forward through the window manager.
   */
  xwayland?: boolean
  /** Where scTerra's own X client reads DISPLAY and XAUTHORITY (xdotool and xprop take scTerra's). */
  env?: NodeJS.ProcessEnv
}

export class X11Driver implements AppDriver {
  constructor(
    private readonly xdotool = 'xdotool',
    private readonly options: X11Options = {}
  ) {}

  private get env(): NodeJS.ProcessEnv {
    return this.options.env ?? process.env
  }

  private async processNames(pid: number): Promise<string[]> {
    if (!pid) return []
    const names = await Promise.all([readFile(`/proc/${pid}/comm`, 'utf8').catch(() => ''), readlink(`/proc/${pid}/exe`).catch(() => ''), readFile(`/proc/${pid}/cmdline`, 'utf8').then((line) => basename(line.split('\0')[0] ?? '')).catch(() => '')])
    return [...new Set(names.map((name) => name.trim()).filter(Boolean))]
  }

  /**
   * The process behind each window as the X server knows it from its connection, where the server
   * can say (X-Resource): an app can't claim another's process the way it can in _NET_WM_PID, and
   * an app in a Flatpak sandbox has its process id here, not the one inside the sandbox. Null to go
   * by _NET_WM_PID, as servers without it need.
   */
  private serverPids(ids: string[]): Promise<Map<string, number> | null> {
    return windowPids(ids, this.env).catch(() => null)
  }

  /** A window, with its process from the server's answer (0 there means none), or else from _NET_WM_PID. */
  private async describe(id: string, signal?: AbortSignal, pids?: Map<string, number> | null): Promise<AppWindow | null> {
    try {
      const known = pids?.get(id)
      const [title, pidText, geometry, wmClassLine] = await Promise.all([
        run(this.xdotool, ['getwindowname', id], signal),
        known !== undefined ? String(known) : run(this.xdotool, ['getwindowpid', id], signal).catch(() => '0'),
        run(this.xdotool, ['getwindowgeometry', '--shell', id], signal),
        run('xprop', ['-id', id, 'WM_CLASS'], signal).catch(() => '')
      ])
      const field = (name: string) => Number(new RegExp(`^${name}=(-?\\d+)`, 'm').exec(geometry)?.[1] ?? NaN)
      const pid = Number(pidText.trim()) || 0
      const wmClass = [...wmClassLine.matchAll(/"([^"]*)"/g)].map((match) => match[1]).join(' ')
      const window: AppWindow = { id, title: title.trim(), pid, x: field('X'), y: field('Y'), width: field('WIDTH'), height: field('HEIGHT'), process: await this.processNames(pid), ...(wmClass ? { wmClass } : {}) }
      return [window.x, window.y, window.width, window.height].every(Number.isFinite) && window.width > 1 && window.height > 1 ? window : null
    } catch {
      return null
    }
  }

  async windows(signal?: AbortSignal): Promise<AppWindow[]> {
    const ids = (await run(this.xdotool, ['search', '--onlyvisible', '--name', '.'], signal).catch(() => '')).split(/\s+/).filter((id) => /^\d+$/.test(id)).slice(0, 200)
    const pids = await this.serverPids(ids)
    const described = await Promise.all(ids.map((id) => this.describe(id, signal, pids)))
    // Helper windows with no title, such as a toolkit's hidden ones, aren't anything to work in.
    return described.filter((window): window is AppWindow => !!window && !!window.title && !/^VCL ImplGetDefaultWindow$/.test(window.title))
  }

  async active(signal?: AbortSignal): Promise<AppWindow | null> {
    // A window manager says which window is active; with none (a bare X server), the keyboard focus
    // does. XWayland always has one, the compositor, and none active means a Wayland window is in front.
    const activeWindow = run(this.xdotool, ['getactivewindow'], signal)
    const id = (await (this.options.xwayland ? activeWindow : activeWindow.catch(() => run(this.xdotool, ['getwindowfocus', '-f'], signal))).catch(() => '')).trim()
    return /^\d+$/.test(id) && id !== '0' ? this.describe(id, signal, await this.serverPids([id])) : null
  }

  async focus(window: AppWindow, signal?: AbortSignal): Promise<void> {
    const id = numberId(window.id)
    const activate = run(this.xdotool, ['windowactivate', '--sync', id], signal, 4000)
    // On XWayland only the window manager can bring a window in front of Wayland ones; taking X's
    // keyboard focus behind its back would leave the window where it was.
    await (this.options.xwayland
      ? activate
      : activate.catch(async () => {
          await run(this.xdotool, ['windowraise', id], signal).catch(() => undefined)
          await run(this.xdotool, ['windowfocus', '--sync', id], signal, 4000)
        }))
    await settle(120)
  }

  async click(x: number, y: number, button: 'left' | 'right', double: boolean, signal?: AbortSignal): Promise<void> {
    await run(this.xdotool, ['mousemove', '--sync', String(Math.round(x)), String(Math.round(y)), 'click', ...(double ? ['--repeat', '2', '--delay', '80'] : []), button === 'right' ? '3' : '1'], signal)
  }

  async type(text: string, signal?: AbortSignal): Promise<void> {
    // After "--", nothing in the text can be read as an option.
    await run(this.xdotool, ['type', '--clearmodifiers', '--delay', '12', '--', text], signal, 30_000)
  }

  async key(combo: string, signal?: AbortSignal): Promise<void> {
    await run(this.xdotool, ['key', '--clearmodifiers', '--', xdotoolKey(combo)], signal)
  }

  async scroll(x: number, y: number, direction: 'up' | 'down', amount: number, signal?: AbortSignal): Promise<void> {
    await run(this.xdotool, ['mousemove', '--sync', String(Math.round(x)), String(Math.round(y)), 'click', '--repeat', String(amount), '--delay', '40', direction === 'up' ? '4' : '5'], signal)
  }

  sourceId(window: AppWindow): string {
    return `window:${window.id}:0`
  }

  capture(window: AppWindow, signal?: AbortSignal): Promise<WindowBitmap | null> {
    return captureWindow(window.id, this.env, signal)
  }

  async screenSize(signal?: AbortSignal): Promise<{ width: number; height: number } | null> {
    const [width, height] = (await run(this.xdotool, ['getdisplaygeometry'], signal).catch(() => '')).trim().split(/\s+/).map(Number)
    return width && height ? { width, height } : null
  }

  dispose(): void {}
}

// ———————————————————————————— Windows, through one PowerShell ————————————————————————————

const WIN_VK: Record<string, number> = {
  enter: 0x0d, tab: 0x09, escape: 0x1b, backspace: 0x08, delete: 0x2e, space: 0x20, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, plus: 0xbb, minus: 0xbd, ctrl: 0x11, shift: 0x10
}

/** Virtual key codes for a combination, modifiers first. */
export const windowsKeys = (combo: string): number[] =>
  combo.split('+').map((part) => {
    const code = WIN_VK[part] ?? (/^[a-z0-9]$/.test(part) ? part.toUpperCase().charCodeAt(0) : undefined)
    if (code === undefined) throw new Error(`No key ${part}.`)
    return code
  })

/**
 * The PowerShell side: a fixed set of operations, each reading its numbers and text from a JSON
 * line. Nothing it reads is run as code.
 */
const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class ScApps {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int s);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT m; [FieldOffset(0)] public KEYBDINPUT k; }
  public struct INPUT { public uint type; public UNION u; }
  static ScApps() { SetProcessDPIAware(); }
  static string Describe(IntPtr h) {
    var t = new StringBuilder(512); GetWindowText(h, t, 512);
    uint pid; GetWindowThreadProcessId(h, out pid);
    RECT r; GetWindowRect(h, out r);
    string name = "", path = "";
    try { var p = System.Diagnostics.Process.GetProcessById((int)pid); name = p.ProcessName; try { path = p.MainModule.FileName; } catch {} } catch {}
    return "{\"id\":\"" + h.ToInt64() + "\",\"title\":" + Json(t.ToString()) + ",\"pid\":" + pid + ",\"x\":" + r.Left + ",\"y\":" + r.Top + ",\"width\":" + (r.Right - r.Left) + ",\"height\":" + (r.Bottom - r.Top) + ",\"process\":[" + Json(name) + "," + Json(path) + "]}";
  }
  static string Json(string s) {
    var b = new StringBuilder("\"");
    foreach (var c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < ' ') b.AppendFormat("\\u{0:x4}", (int)c); else b.Append(c); }
    return b.Append('"').ToString();
  }
  public static string Windows() {
    var list = new List<string>();
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      var t = new StringBuilder(512); if (GetWindowText(h, t, 512) == 0) return true;
      list.Add(Describe(h)); return true;
    }, IntPtr.Zero);
    return "[" + string.Join(",", list) + "]";
  }
  public static string Active() { var h = GetForegroundWindow(); return h == IntPtr.Zero ? "null" : Describe(h); }
  public static void Focus(long id) {
    var h = new IntPtr(id);
    if (IsIconic(h)) ShowWindow(h, 9);
    uint pid; var other = GetWindowThreadProcessId(GetForegroundWindow(), out pid); var mine = GetCurrentThreadId();
    AttachThreadInput(mine, other, true); SetForegroundWindow(h); AttachThreadInput(mine, other, false);
  }
  static INPUT Mouse(uint flags, uint data) { var i = new INPUT { type = 0 }; i.u.m.flags = flags; i.u.m.data = data; return i; }
  static INPUT Key(ushort vk, ushort scan, uint flags) { var i = new INPUT { type = 1 }; i.u.k.vk = vk; i.u.k.scan = scan; i.u.k.flags = flags; return i; }
  public static void Click(int x, int y, bool right, bool twice) {
    SetCursorPos(x, y);
    uint down = right ? 0x0008u : 0x0002u, up = right ? 0x0010u : 0x0004u;
    for (int n = 0; n < (twice ? 2 : 1); n++) SendInput(2, new[] { Mouse(down, 0), Mouse(up, 0) }, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Scroll(int x, int y, int clicks) { SetCursorPos(x, y); SendInput(1, new[] { Mouse(0x0800, (uint)(clicks * 120)) }, Marshal.SizeOf(typeof(INPUT))); }
  public static void Type(string text) {
    foreach (var c in text) {
      if (c == '\n') { Keys(new ushort[] { 0x0d }); continue; }
      SendInput(2, new[] { Key(0, c, 0x0004), Key(0, c, 0x0004 | 0x0002) }, Marshal.SizeOf(typeof(INPUT)));
      System.Threading.Thread.Sleep(8);
    }
  }
  public static void Keys(ushort[] vks) {
    var list = new List<INPUT>();
    foreach (var vk in vks) list.Add(Key(vk, 0, 0));
    for (int i = vks.Length - 1; i >= 0; i--) list.Add(Key(vks[i], 0, 0x0002));
    SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }
}
'@
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  try {
    $c = $line | ConvertFrom-Json
    switch ($c.op) {
      'windows' { $out = [ScApps]::Windows() }
      'active' { $out = [ScApps]::Active() }
      'focus' { [ScApps]::Focus([long]$c.id); $out = 'true' }
      'click' { [ScApps]::Click([int]$c.x, [int]$c.y, [bool]$c.right, [bool]$c.double); $out = 'true' }
      'scroll' { [ScApps]::Scroll([int]$c.x, [int]$c.y, [int]$c.clicks); $out = 'true' }
      'type' { [ScApps]::Type([string]$c.text); $out = 'true' }
      'keys' { [ScApps]::Keys([uint16[]]$c.keys); $out = 'true' }
      'apps' { $out = ConvertTo-Json -Compress @(Get-StartApps | ForEach-Object { @{ name = $_.Name; id = $_.AppID } }) }
      default { $out = 'null' }
    }
    [Console]::Out.WriteLine('{"ok":true,"value":' + $out + '}')
  } catch {
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ ok = $false; error = $_.Exception.Message }))
  }
  [Console]::Out.Flush()
}
`

export class WindowsDriver implements AppDriver {
  private shell: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private readonly waiting: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = []
  private queue: Promise<unknown> = Promise.resolve()

  private start(): ChildProcessWithoutNullStreams {
    if (this.shell && this.shell.exitCode === null) return this.shell
    const encoded = Buffer.from(WINDOWS_SCRIPT, 'utf16le').toString('base64')
    const shell = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true })
    shell.stdout.setEncoding('utf8')
    shell.stdout.on('data', (chunk: string) => {
      // A shell that was stopped has nobody waiting on it any more.
      if (this.shell !== shell) return
      this.buffer += chunk
      for (let end = this.buffer.indexOf('\n'); end !== -1; end = this.buffer.indexOf('\n')) {
        const line = this.buffer.slice(0, end).trim()
        this.buffer = this.buffer.slice(end + 1)
        if (!line.startsWith('{')) continue
        const next = this.waiting.shift()
        try {
          const reply = JSON.parse(line) as { ok: boolean; value?: unknown; error?: string }
          if (reply.ok) next?.resolve(reply.value)
          else next?.reject(new Error(reply.error ?? 'Failed.'))
        } catch (error) {
          next?.reject(error as Error)
        }
      }
    })
    shell.on('exit', () => {
      if (this.shell !== shell) return
      for (const next of this.waiting.splice(0)) next.reject(new Error('PowerShell stopped.'))
      this.shell = null
      this.buffer = ''
    })
    this.shell = shell
    return shell
  }

  /** One operation at a time, in order, as the replies come back in order. */
  private call<T>(op: Record<string, unknown>, signal?: AbortSignal, timeout = 15_000): Promise<T> {
    const result = this.queue.then(
      () =>
        new Promise<T>((resolve, reject) => {
          if (signal?.aborted) return reject(new Error('Stopped.'))
          const shell = this.start()
          const timer = setTimeout(() => {
            reject(new Error('Windows took too long to answer.'))
            this.dispose()
          }, timeout)
          // Stop ends a step already running, as a long Type would otherwise carry on for seconds.
          const stop = () => this.dispose()
          signal?.addEventListener('abort', stop, { once: true })
          const done = () => (clearTimeout(timer), signal?.removeEventListener('abort', stop))
          this.waiting.push({ resolve: (value) => (done(), resolve(value as T)), reject: (error) => (done(), reject(error)) })
          shell.stdin.write(`${JSON.stringify(op)}\n`)
        })
    )
    this.queue = result.catch(() => undefined)
    return result
  }

  startApps(): Promise<{ name: string; id: string }[]> {
    return this.call<{ name: string; id: string }[] | { name: string; id: string }>({ op: 'apps' }, undefined, 30_000).then((apps) => (Array.isArray(apps) ? apps : apps ? [apps] : []))
  }

  async windows(signal?: AbortSignal): Promise<AppWindow[]> {
    return this.call<AppWindow[]>({ op: 'windows' }, signal)
  }

  async active(signal?: AbortSignal): Promise<AppWindow | null> {
    return this.call<AppWindow | null>({ op: 'active' }, signal)
  }

  async focus(window: AppWindow, signal?: AbortSignal): Promise<void> {
    await this.call({ op: 'focus', id: Number(numberId(window.id)) }, signal)
    await settle(150)
  }

  async click(x: number, y: number, button: 'left' | 'right', double: boolean, signal?: AbortSignal): Promise<void> {
    await this.call({ op: 'click', x: Math.round(x), y: Math.round(y), right: button === 'right', double }, signal)
  }

  async type(text: string, signal?: AbortSignal): Promise<void> {
    await this.call({ op: 'type', text }, signal, 30_000)
  }

  async key(combo: string, signal?: AbortSignal): Promise<void> {
    await this.call({ op: 'keys', keys: windowsKeys(combo) }, signal)
  }

  async scroll(x: number, y: number, direction: 'up' | 'down', amount: number, signal?: AbortSignal): Promise<void> {
    await this.call({ op: 'scroll', x: Math.round(x), y: Math.round(y), clicks: direction === 'up' ? amount : -amount }, signal)
  }

  sourceId(window: AppWindow): string {
    return `window:${window.id}:0`
  }

  dispose(): void {
    const shell = this.shell
    this.shell = null
    this.buffer = ''
    for (const next of this.waiting.splice(0)) next.reject(new Error('PowerShell stopped.'))
    shell?.kill()
  }
}

// ———————————————————————————— macOS, through JavaScript for Automation ————————————————————————————

const MAC_KEYS: Record<string, number> = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17, '1': 18, '2': 19, '3': 20, '4': 21, '6': 22, '5': 23,
  plus: 24, '9': 25, '7': 26, minus: 27, '8': 28, '0': 29, o: 31, u: 32, i: 34, p: 35, l: 37, j: 38, k: 40, n: 45, m: 46,
  enter: 36, tab: 48, space: 49, backspace: 51, escape: 53, delete: 117, left: 123, right: 124, down: 125, up: 126, home: 115, end: 119, pageup: 116, pagedown: 121
}

/** A combination as a key code and flags: Ctrl is Command here, as Mac shortcuts use. */
export function macKey(combo: string): { code: number; flags: number } {
  const parts = combo.split('+')
  const code = MAC_KEYS[parts.at(-1)!]
  if (code === undefined) throw new Error(`No key ${parts.at(-1)}.`)
  const flags = (parts.includes('ctrl') ? 1 << 20 : 0) | (parts.includes('shift') ? 1 << 17 : 0)
  return { code, flags }
}

/**
 * Each script takes its numbers and text from SCB_APP_ARGS, never from osascript's own arguments:
 * osascript reads an argument starting with "-" as one of its options, so typed text such as
 * "-e…" would become more script. The scripts themselves never change.
 */
const MAC_ARGS = `ObjC.import('Foundation'); function scbArgs() { return JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('SCB_APP_ARGS')) || '[]'); }`
const MAC_SCRIPTS = {
  windows: `ObjC.import('CoreGraphics'); ObjC.import('AppKit');
function run() {
  const list = ObjC.deepUnwrap($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID)) || [];
  return JSON.stringify(list.filter((w) => w.kCGWindowLayer === 0 && w.kCGWindowBounds && w.kCGWindowBounds.Width > 1).map((w) => {
    const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(w.kCGWindowOwnerPID);
    const path = app && app.bundleURL ? ObjC.unwrap(app.bundleURL.path) : '';
    return { id: String(w.kCGWindowNumber), title: w.kCGWindowName || w.kCGWindowOwnerName || '', pid: w.kCGWindowOwnerPID, x: w.kCGWindowBounds.X, y: w.kCGWindowBounds.Y, width: w.kCGWindowBounds.Width, height: w.kCGWindowBounds.Height, process: [w.kCGWindowOwnerName || '', path] };
  }));
}`,
  frontPid: `ObjC.import('AppKit'); function run() { const app = $.NSWorkspace.sharedWorkspace.frontmostApplication; return app ? String(app.processIdentifier) : '0'; }`,
  focus: `ObjC.import('AppKit'); function run() { const argv = scbArgs(); const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0])); if (app) app.activateWithOptions(2); return 'true'; }`,
  click: `ObjC.import('CoreGraphics'); function run() { const argv = scbArgs();
  const x = Number(argv[0]), y = Number(argv[1]), right = argv[2] === 'right', times = argv[3] === 'double' ? 2 : 1;
  const point = $.CGPointMake(x, y);
  const down = right ? $.kCGEventRightMouseDown : $.kCGEventLeftMouseDown, up = right ? $.kCGEventRightMouseUp : $.kCGEventLeftMouseUp, button = right ? $.kCGMouseButtonRight : $.kCGMouseButtonLeft;
  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, point, button));
  delay(0.05);
  for (let n = 1; n <= times; n++) {
    const d = $.CGEventCreateMouseEvent(null, down, point, button); $.CGEventSetIntegerValueField(d, $.kCGMouseEventClickState, n); $.CGEventPost($.kCGHIDEventTap, d);
    const u = $.CGEventCreateMouseEvent(null, up, point, button); $.CGEventSetIntegerValueField(u, $.kCGMouseEventClickState, n); $.CGEventPost($.kCGHIDEventTap, u);
    delay(0.05);
  }
  return 'true';
}`,
  type: `ObjC.import('CoreGraphics'); function run() { const argv = scbArgs();
  const text = argv[0];
  for (const ch of text) {
    if (ch === '\\n') { const d = $.CGEventCreateKeyboardEvent(null, 36, true); $.CGEventPost($.kCGHIDEventTap, d); $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateKeyboardEvent(null, 36, false)); delay(0.01); continue; }
    const s = $.NSString.alloc.initWithString(ch);
    const d = $.CGEventCreateKeyboardEvent(null, 0, true); $.CGEventKeyboardSetUnicodeString(d, s.length, s.dataUsingEncoding($.NSUTF16LittleEndianStringEncoding).bytes); $.CGEventPost($.kCGHIDEventTap, d);
    const u = $.CGEventCreateKeyboardEvent(null, 0, false); $.CGEventKeyboardSetUnicodeString(u, s.length, s.dataUsingEncoding($.NSUTF16LittleEndianStringEncoding).bytes); $.CGEventPost($.kCGHIDEventTap, u);
    delay(0.01);
  }
  return 'true';
}`,
  key: `ObjC.import('CoreGraphics'); function run() { const argv = scbArgs();
  const code = Number(argv[0]), flags = Number(argv[1]);
  const d = $.CGEventCreateKeyboardEvent(null, code, true); $.CGEventSetFlags(d, flags); $.CGEventPost($.kCGHIDEventTap, d);
  const u = $.CGEventCreateKeyboardEvent(null, code, false); $.CGEventSetFlags(u, flags); $.CGEventPost($.kCGHIDEventTap, u);
  return 'true';
}`,
  scroll: `ObjC.import('CoreGraphics'); function run() { const argv = scbArgs();
  const point = $.CGPointMake(Number(argv[0]), Number(argv[1]));
  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, point, $.kCGMouseButtonLeft));
  delay(0.05);
  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitLine, 1, Number(argv[2])));
  return 'true';
}`
}

export class MacDriver implements AppDriver {
  private script(name: keyof typeof MAC_SCRIPTS, args: string[], signal?: AbortSignal, timeout?: number): Promise<string> {
    return run('osascript', ['-l', 'JavaScript', '-e', `${MAC_ARGS}\n${MAC_SCRIPTS[name]}`], signal, timeout, { ...process.env, SCB_APP_ARGS: JSON.stringify(args) })
  }

  async windows(signal?: AbortSignal): Promise<AppWindow[]> {
    return JSON.parse((await this.script('windows', [], signal)).trim() || '[]') as AppWindow[]
  }

  async active(signal?: AbortSignal): Promise<AppWindow | null> {
    const pid = Number((await this.script('frontPid', [], signal)).trim())
    // The window list runs front to back, so the front app's first window is the one in front.
    return pid ? ((await this.windows(signal)).find((window) => window.pid === pid) ?? null) : null
  }

  async focus(window: AppWindow, signal?: AbortSignal): Promise<void> {
    await this.script('focus', [String(window.pid)], signal)
    await settle(250)
  }

  async click(x: number, y: number, button: 'left' | 'right', double: boolean, signal?: AbortSignal): Promise<void> {
    await this.script('click', [String(Math.round(x)), String(Math.round(y)), button, double ? 'double' : 'single'], signal)
  }

  async type(text: string, signal?: AbortSignal): Promise<void> {
    await this.script('type', [text], signal, 30_000)
  }

  async key(combo: string, signal?: AbortSignal): Promise<void> {
    const { code, flags } = macKey(combo)
    await this.script('key', [String(code), String(flags)], signal)
  }

  async scroll(x: number, y: number, direction: 'up' | 'down', amount: number, signal?: AbortSignal): Promise<void> {
    await this.script('scroll', [String(Math.round(x)), String(Math.round(y)), String(direction === 'up' ? amount : -amount)], signal)
  }

  sourceId(window: AppWindow): string {
    return `window:${window.id}:0`
  }

  dispose(): void {}
}
