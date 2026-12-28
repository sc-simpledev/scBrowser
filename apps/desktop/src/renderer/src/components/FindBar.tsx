import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconButton, Input } from '@scbrowser/ui'
import { isComposing } from '../shared/composing'
import { useActiveTab } from '../state/tabs'

export function FindBar() {
  const tabId = useActiveTab()?.id
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [focusRequest, setFocusRequest] = useState(0)
  const [result, setResult] = useState<{ active: number; total: number } | null>(null)
  // Kept while scTerra is open, as Firefox does, so a second search works the same way.
  const [matchCase, setMatchCase] = useState(false)
  const matchCaseRef = useRef(matchCase)
  matchCaseRef.current = matchCase

  const close = () => {
    setOpen(false)
    setResult(null)
    void window.scb.invoke('find:stop')
  }

  const search = (value: string, forward: boolean, findNext: boolean) => {
    if (!value) setResult(null)
    void window.scb.invoke('find:query', value, { forward, findNext, matchCase: matchCaseRef.current })
  }
  const openWith = (words: string | null) => {
    setOpen(true)
    if (words) {
      setText(words)
      search(words, true, false)
    }
    setFocusRequest((n) => n + 1)
  }
  // Words found from Tab search arrive with their tab, which may not be the open one here yet.
  const tabRef = useRef(tabId)
  tabRef.current = tabId
  const pending = useRef<{ text: string; tabId: number } | null>(null)

  useEffect(
    () =>
      window.scb.on('ui:open-find', (request) => {
        if (request && request.tabId !== tabRef.current) pending.current = request
        else openWith(request?.text ?? null)
      }),
    []
  )
  useLayoutEffect(() => {
    if (focusRequest === 0) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusRequest])
  useEffect(() => window.scb.on('find:result', setResult), [])
  useEffect(() => {
    setOpen(false)
    setResult(null)
    const waiting = pending.current
    if (waiting && waiting.tabId === tabId) {
      pending.current = null
      openWith(waiting.text)
    }
  }, [tabId])

  if (!open) return null
  return (
    <div role="search" onKeyDown={(e) => e.key === 'Escape' && !isComposing(e) && close()} className="flex h-11 shrink-0 items-center justify-end gap-1 px-2 pb-2">
      <Input
        ref={inputRef}
        aria-label="Find in page"
        placeholder="Find in page"
        className="h-9 w-64 border-transparent bg-page"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          search(e.target.value, true, false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isComposing(e)) search(text, !e.shiftKey, true)
        }}
      />
      <IconButton
        size="sm"
        label="Match case"
        aria-pressed={matchCase}
        className="text-sm font-medium"
        onClick={() => {
          matchCaseRef.current = !matchCase
          setMatchCase(!matchCase)
          search(text, true, false)
          inputRef.current?.focus()
        }}
      >
        Aa
      </IconButton>
      <span aria-live="polite" className="w-24 text-center text-xs text-ink-2 tabular-nums">
        {result ? (result.total === 0 ? 'No matches' : `${result.active} of ${result.total}`) : ''}
      </span>
      <IconButton size="sm" label="Previous match" disabled={result?.total === 0} onClick={() => search(text, false, true)}>
        <ChevronUp size={16} />
      </IconButton>
      <IconButton size="sm" label="Next match" disabled={result?.total === 0} onClick={() => search(text, true, true)}>
        <ChevronDown size={16} />
      </IconButton>
      <IconButton size="sm" label="Close find bar" onClick={close}>
        <X size={16} />
      </IconButton>
    </div>
  )
}
