import { ChevronDown, Eraser, ExternalLink, RotateCw, Send } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Button, cx, Icon, IconButton } from '@scbrowser/ui'
import { terminalFileRefs, terminalOutputSeed, terminalUrl, type TerminalStarted } from '@scbrowser/shared'
import { api } from '../api'
import { followTheme, listenForTerra, monoFont, pipeLineEditor, printedLines, themeColours } from '../terminal/xterm'

const MIN_HEIGHT = 140
const HEIGHT_KEY = 'terra-code:terminal-height'
/** The last lines sent with "Send to Terra Code": enough for an error and what led to it. */
const SENT_LINES = 80

const savedHeight = () => {
  try {
    return Math.max(MIN_HEIGHT, Number(localStorage.getItem(HEIGHT_KEY)) || 260)
  } catch {
    return 260
  }
}

/**
 * A shell in the project folder, under the conversation, for watching a dev server or poking around
 * by hand (`!` runs one command; this stays). "Send to Terra Code" puts what it last printed in the box,
 * as `terra` in the shell does with what it's given. It's scTerminal's shell, sudo and all.
 */
export function TerminalDrawer({ sessionId, onClose, onSend, onFileLink }: { /** The shell starts where this session works: its project, or its separate copy. */ sessionId: string; onClose: () => void; onSend: (text: string) => void; onFileLink?: (path: string, line: number) => void }) {
  const holder = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const session = useRef<string | null>(null)
  const started = useRef<TerminalStarted | null>(null)
  const id = useRef(sessionId)
  id.current = sessionId
  const send = useRef(onSend)
  send.current = onSend
  // Read by the link provider, which is set up once.
  const folderRef = useRef<string | null>(null)
  const fileLink = useRef(onFileLink)
  fileLink.current = onFileLink
  const [height, setHeight] = useState(savedHeight)
  const [info, setInfo] = useState<{ kind: 'pty' | 'script' | 'pipes'; folder: string } | null>(null)
  const [ended, setEnded] = useState<number | null | false>(false)
  const [problem, setProblem] = useState<string | null>(null)

  const start = useCallback(() => {
    const terminal = term.current
    if (!terminal) return
    setEnded(false)
    setProblem(null)
    void api()
      .invoke('coder:terminal-start', id.current, terminal.cols, terminal.rows)
      .then(
        (result) => {
          // Closed (or made again) before the shell came up: nothing would ever stop that one.
          if (term.current !== terminal) return void api().invoke('coder:terminal-stop', result.id)
          session.current = result.id
          started.current = result
          folderRef.current = result.folder
          setInfo({ kind: result.kind, folder: result.folder })
          terminal.focus()
        },
        (error: Error) => setProblem(error.message.replace(/^.*Error: /, ''))
      )
  }, [])

  useEffect(() => {
    const terminal = new Terminal({ fontFamily: monoFont(), fontSize: 12.5, lineHeight: 1.25, cursorBlink: true, scrollback: 5000, allowProposedApi: false, theme: themeColours() })
    const fitter = new FitAddon()
    terminal.loadAddon(fitter)
    terminal.open(holder.current!)
    fitter.fit()
    term.current = terminal
    fit.current = fitter
    // `src/app.ts:12` and the like in what it prints are links that attach that file to the box.
    const links = terminal.registerLinkProvider({
      provideLinks: (y, callback) => {
        const text = terminal.buffer.active.getLine(y - 1)?.translateToString(true) ?? ''
        const found = folderRef.current ? terminalFileRefs(text, folderRef.current) : []
        callback(
          found.length === 0
            ? undefined
            : found.map((ref) => ({
                range: { start: { x: ref.start + 1, y }, end: { x: ref.end, y } },
                text: text.slice(ref.start, ref.end),
                activate: () => fileLink.current?.(ref.path, ref.line)
              }))
        )
      }
    })
    const write = (data: string) => session.current && void api().invoke('coder:terminal-write', session.current, data)
    // Windows' PowerShell over plain pipes: the page shows what's typed, a line at a time.
    let pipes: ((data: string) => void) | null = null
    const typed = terminal.onData((data) => {
      if (started.current?.kind !== 'pipes') return write(data)
      pipes ??= pipeLineEditor(terminal, write, false)
      pipes(data)
    })
    // `terra why does this fail?` in the shell puts that in the box.
    const terra = listenForTerra(
      terminal,
      () => started.current?.token ?? '',
      (ask) => ask.text && send.current(ask.text)
    )
    const sized = terminal.onResize(({ cols, rows }) => session.current && void api().invoke('coder:terminal-resize', session.current, cols, rows))
    const off = api().onTerminal((event) => {
      if (event.id !== session.current) return
      if (event.type === 'data') terminal.write(event.data)
      else {
        session.current = null
        pipes = null
        setEnded(event.code)
      }
    })
    // Light and dark follow the page's own switch.
    const unfollow = followTheme(terminal)
    const resize = new ResizeObserver(() => fitter.fit())
    resize.observe(holder.current!)
    start()
    return () => {
      links.dispose()
      typed.dispose()
      terra.dispose()
      sized.dispose()
      off()
      unfollow()
      resize.disconnect()
      if (session.current) void api().invoke('coder:terminal-stop', session.current)
      session.current = null
      term.current = null
      terminal.dispose()
    }
  }, [start])

  const printed = () => printedLines(term.current, SENT_LINES)

  const drag = (event: React.PointerEvent) => {
    const startY = event.clientY
    const from = height
    const move = (e: PointerEvent) => setHeight(Math.max(MIN_HEIGHT, Math.min(innerHeight * 0.75, from + startY - e.clientY)))
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      setHeight((last) => {
        try {
          localStorage.setItem(HEIGHT_KEY, String(Math.round(last)))
        } catch {
          // Remembered for next time only where storage works.
        }
        return last
      })
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }

  return (
    <section aria-label="Terminal" className="@container relative flex shrink-0 flex-col bg-sidebar" style={{ height }}>
      <div role="separator" aria-orientation="horizontal" aria-label="Terminal height" onPointerDown={drag} className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize" />
      <header className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4 text-sm">
        <Icon name="terminal" size={16} className="text-ink-nav" />
        <span className="font-semibold">Terminal</span>
        {info && (
          <span title={info.folder} className="min-w-0 truncate font-mono text-xs text-ink-2">
            {info.folder.split(/[\\/]/).filter(Boolean).at(-1)}
          </span>
        )}
        {info?.kind === 'pipes' && <span className="min-w-0 truncate text-ink-2">Basic: full-screen programs won’t draw here</span>}
        {ended !== false && <span className="shrink-0 text-ink-2">Ended{ended ? ` with code ${ended}` : ''}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              const text = printed()
              if (text) onSend(terminalOutputSeed(text, info?.folder ?? 'the project folder'))
            }}
          >
            <Send aria-hidden size={14} />
            <span className="@max-[30rem]:sr-only">Send to Terra Code</span>
          </Button>
          <IconButton size="sm" label="Open a terminal here in scTerminal, in its own tab" onClick={() => void api().invoke('browser:open', terminalUrl(folderRef.current))}>
            <ExternalLink size={16} />
          </IconButton>
          <IconButton size="sm" label="Clear the terminal" onClick={() => term.current?.clear()}>
            <Eraser size={16} />
          </IconButton>
          {ended !== false && (
            <IconButton size="sm" label="Start a new shell" onClick={start}>
              <RotateCw size={16} />
            </IconButton>
          )}
          <IconButton size="sm" label="Close the terminal" shortcut="Ctrl `" onClick={onClose}>
            <ChevronDown size={16} />
          </IconButton>
        </span>
      </header>
      {problem && (
        <p role="alert" className="px-4 py-2 text-sm text-danger">
          {problem}
        </p>
      )}
      {/* The space round it is on a box of its own: xterm fits its columns to all of the one it's in, padding too. */}
      <div className={cx('min-h-0 flex-1 pr-1 pb-1 pl-4', problem && 'hidden')}>
        <div ref={holder} aria-label="Terminal output" className="h-full overflow-hidden [&_.xterm-viewport]:bg-transparent!" />
      </div>
    </section>
  )
}
