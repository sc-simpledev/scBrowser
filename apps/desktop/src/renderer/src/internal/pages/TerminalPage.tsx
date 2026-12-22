import { ChevronDown, Code2, Eraser, MessageSquareShare, Plus, RotateCw, ShieldCheck, ShieldOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Button, cx, IconButton, MenuPanel, useDismiss } from '@scbrowser/ui'
import { terminalOutputSeed, terminalUrl, type TerminalStarted } from '@scbrowser/shared'
import { api } from '../api'
import { addWebLinks, followTheme, listenForTerra, monoFont, pipeLineEditor, printedLines, themeColours } from '../terminal/xterm'
import { SudoLevels, sudoChipLabel, useTerminalSudo } from '../terminal/SudoLevels'
import { BOX_BUTTON } from '../../shared/chatLook'

/** The last lines handed to Terra Code with "Ask Terra Code": enough for an error and what led to it. */
const ASKED_LINES = 80

const lastPart = (folder: string) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder

/**
 * scTerminal (sc://terminal, or sc:terminal): a terminal in a tab, in the folder in its address or the
 * home folder. Terra Code is a button away, in the folder the shell is in, and `terra` in the shell
 * asks it. sudo works as Settings › About › scTerminal says.
 */
export function TerminalPage() {
  const holder = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const session = useRef<TerminalStarted | null>(null)
  const [info, setInfo] = useState<TerminalStarted | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  const folderRef = useRef<string | null>(null)
  const [ended, setEnded] = useState<number | null | false>(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [sudo, setSudo] = useTerminalSudo()
  const [sudoOpen, setSudoOpen] = useState(false)
  const sudoRef = useRef<HTMLDivElement>(null)
  useDismiss(
    sudoRef,
    (escaped) => {
      setSudoOpen(false)
      if (escaped) sudoRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus()
    },
    sudoOpen
  )

  const showFolder = useCallback((next: string | null) => {
    if (!next) return
    folderRef.current = next
    setFolder(next)
    document.title = `${lastPart(next)} · scTerminal`
    // The address follows the shell, so a restart reopens it where it was (1.1.7).
    const url = new URL(location.href)
    if (url.searchParams.get('folder') !== next) {
      url.searchParams.set('folder', next)
      history.replaceState(history.state, '', url.toString())
    }
  }, [])

  /** Asks where the shell is now (after a command, or coming back to the tab). */
  const refreshFolder = useCallback(() => {
    const id = session.current?.id
    if (id) void api().invoke('terminal:folder', id).then(showFolder, () => undefined)
  }, [showFolder])

  const say = useCallback((text: string) => {
    setNotice(text)
    setTimeout(() => setNotice((now) => (now === text ? null : now)), 4000)
  }, [])

  const openCode = useCallback(
    (where: string, seed: string | null) =>
      void api()
        .invoke('terminal:open-code', where, seed)
        .then(
          () => say(seed ? 'Opened Terra Code with that in its box.' : `Opened Terra Code in ${lastPart(where)}.`),
          (error: Error) => say(error.message.replace(/^.*Error: /, ''))
        ),
    [say]
  )

  const start = useCallback(() => {
    const terminal = term.current
    if (!terminal) return
    setEnded(false)
    setProblem(null)
    const wanted = folderRef.current ?? new URLSearchParams(location.search).get('folder')
    void api()
      .invoke('terminal:start', terminal.cols, terminal.rows, wanted)
      .then(
        (started) => {
          // Closed before the shell came up: nothing would ever stop that one.
          if (term.current !== terminal) return void api().invoke('terminal:stop', started.id)
          session.current = started
          setInfo(started)
          showFolder(started.folder)
          terminal.focus()
        },
        (error: Error) => setProblem(error.message.replace(/^.*Error: /, ''))
      )
  }, [showFolder])

  useEffect(() => {
    document.title = 'scTerminal'
    const terminal = new Terminal({ fontFamily: monoFont(), fontSize: 13, lineHeight: 1.25, cursorBlink: true, scrollback: 10_000, allowProposedApi: false, theme: themeColours() })
    const fitter = new FitAddon()
    terminal.loadAddon(fitter)
    terminal.open(holder.current!)
    fitter.fit()
    term.current = terminal
    // Addresses it prints open in a new tab with Ctrl+click (1.1.7).
    const webLinks = addWebLinks(terminal, (url) => void api().invoke('browser:open', url))
    let typedSince = false
    const send = (data: string) => {
      const id = session.current?.id
      if (id) void api().invoke('terminal:write', id, data)
    }
    // Windows' cmd over plain pipes: the page shows what's typed, a line at a time.
    let pipes: ((data: string) => void) | null = null
    const typed = terminal.onData((data) => {
      if (session.current?.kind === 'pipes') {
        pipes ??= pipeLineEditor(terminal, send, /cmd(\.exe)?$/i.test(session.current.shell))
        pipes(data)
      } else send(data)
      if (data.includes('\r')) typedSince = true
    })
    // Copy and paste as other terminals have them, as Ctrl C and Ctrl V belong to the shell.
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown' || !event.ctrlKey || !event.shiftKey) return true
      if (event.code === 'KeyC' && terminal.hasSelection()) {
        void navigator.clipboard.writeText(terminal.getSelection()).catch(() => undefined)
        return false
      }
      if (event.code === 'KeyV') {
        void navigator.clipboard.readText().then((text) => text && terminal.paste(text), () => undefined)
        return false
      }
      return true
    })
    const sized = terminal.onResize(({ cols, rows }) => session.current && void api().invoke('terminal:resize', session.current.id, cols, rows))
    const terra = listenForTerra(
      terminal,
      () => session.current?.token ?? '',
      (ask) => openCode(ask.folder, ask.text || null)
    )
    const off = api().onTerminal((event) => {
      if (event.id !== session.current?.id) return
      if (event.type === 'data') terminal.write(event.data)
      else {
        session.current = null
        pipes = null
        setEnded(event.code)
      }
    })
    // Where the shell is, looked up a moment after a command rather than on every key.
    const folderWatch = setInterval(() => {
      if (!typedSince) return
      typedSince = false
      refreshFolder()
    }, 700)
    const unfollow = followTheme(terminal)
    const resize = new ResizeObserver(() => fitter.fit())
    resize.observe(holder.current!)
    addEventListener('focus', refreshFolder)
    start()
    return () => {
      typed.dispose()
      webLinks.dispose()
      sized.dispose()
      terra.dispose()
      off()
      unfollow()
      resize.disconnect()
      clearInterval(folderWatch)
      removeEventListener('focus', refreshFolder)
      if (session.current) void api().invoke('terminal:stop', session.current.id)
      session.current = null
      term.current = null
      terminal.dispose()
    }
  }, [start, refreshFolder, openCode])

  const askTerraCode = () => {
    const where = folderRef.current
    if (!where) return
    const printed = printedLines(term.current, ASKED_LINES)
    openCode(where, printed ? terminalOutputSeed(printed, where) : null)
  }

  const allow = sudo?.level === 'allow'
  return (
    // Pinned to the window: a scrollbar coming and going would resize the terminal, which would bring it back, over and over.
    <div className="@container fixed inset-0 flex flex-col overflow-hidden bg-sidebar">
      <header className="relative z-10 flex h-14 shrink-0 items-center gap-3 pr-3 pl-5 @max-[45rem]:pl-4">
        <h1 className="shrink-0 text-lg leading-normal tracking-[-0.01em]">scTerminal</h1>
        {folder && (
          <span title={folder} className="min-w-0 truncate font-mono text-xs text-ink-2" aria-label={`Folder: ${folder}`}>
            {folder}
          </span>
        )}
        {info?.kind === 'pipes' && <span className="min-w-0 truncate text-sm text-ink-2">Basic: full-screen programs won’t draw here</span>}
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          {sudo?.supported && (
            // In a narrow window what it opens hangs from the bar's end instead, as there's no room to its left.
            <div ref={sudoRef} className="relative @max-[45rem]:static">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={sudoOpen}
                onClick={() => setSudoOpen(!sudoOpen)}
                className={cx(BOX_BUTTON, allow && 'font-semibold text-danger!')}
              >
                {sudo.level === 'off' ? <ShieldOff aria-hidden size={16} className="shrink-0" /> : <ShieldCheck aria-hidden size={16} className="shrink-0" />}
                {/* Where the bar is short of room the shield stands for the words, unless sudo asks nothing. */}
                <span className={cx(!allow && '@max-[45rem]:sr-only')}>{sudoChipLabel(sudo.level)}</span>
                <ChevronDown aria-hidden size={14} className="shrink-0" />
              </button>
              {sudoOpen && (
                <MenuPanel label="sudo in scTerminal" role="dialog" className="absolute top-full right-0 mt-1 w-96 max-w-[calc(100vw-1.5rem)] p-2 @max-[45rem]:right-3 @max-[45rem]:-mt-1">
                  <p className="px-3 pt-1.5 pb-2 text-sm text-ink-2">How sudo works here. Other terminals keep your computer’s own.</p>
                  <SudoLevels state={sudo} onChange={setSudo} compact />
                </MenuPanel>
              )}
            </div>
          )}
          <Button size="sm" variant="ghost" disabled={!folder} onClick={askTerraCode} title="Opens Terra Code in this folder with what the terminal last printed in its box">
            <MessageSquareShare aria-hidden size={16} />
            <span className="@max-[34rem]:sr-only">Ask Terra Code</span>
          </Button>
          <IconButton label="Open Terra Code in this folder" disabled={!folder} onClick={() => folderRef.current && openCode(folderRef.current, null)}>
            <Code2 size={18} />
          </IconButton>
          <IconButton label="Clear" onClick={() => term.current?.clear()}>
            <Eraser size={18} />
          </IconButton>
          <IconButton label="New terminal in this folder" onClick={() => void api().invoke('browser:open', terminalUrl(folderRef.current))}>
            <Plus size={18} />
          </IconButton>
        </span>
      </header>
      {problem && (
        <p role="alert" className="px-5 py-2 text-danger">
          {problem}
        </p>
      )}
      {/* The space round it is on a box of its own: xterm fits its columns to all of the one it's in, padding too. */}
      <div className={cx('min-h-0 flex-1 pr-1 pb-1 pl-5 @max-[45rem]:pl-4', problem && 'hidden')}>
        <div ref={holder} aria-label="Terminal" className="h-full overflow-hidden [&_.xterm-viewport]:bg-transparent!" />
      </div>
      {(ended !== false || notice) && (
        <footer className="flex min-h-13 shrink-0 items-center gap-3 px-5 text-sm">
          {ended !== false ? (
            <>
              <span>The shell ended{ended ? ` with code ${ended}` : ''}.</span>
              <Button size="sm" onClick={start}>
                <RotateCw aria-hidden size={14} />
                Start again
              </Button>
            </>
          ) : (
            <span role="status">{notice}</span>
          )}
        </footer>
      )}
    </div>
  )
}
