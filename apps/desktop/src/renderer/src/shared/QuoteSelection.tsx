import { useEffect, useState, type RefObject } from 'react'
import { MessageSquareQuote } from 'lucide-react'

/** Words picked out of a reply, as a quote to ask about (1.1.6). */
export function quoteText(words: string): string {
  const kept = words.trim().slice(0, 2000)
  return kept ? `${kept.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n')}\n\n` : ''
}

/**
 * Selecting words in a reply (an element marked `data-reply`) inside `log` offers "Ask about this",
 * which hands them back as a quote for the box. It stays out of the way of copying: it only shows
 * once the mouse is let go, and goes as soon as the selection does.
 */
export function QuoteSelection({ log, onQuote }: { log: RefObject<HTMLElement | null>; onQuote: (quote: string) => void }) {
  const [picked, setPicked] = useState<{ text: string; top: number; left: number } | null>(null)
  useEffect(() => {
    const area = log.current
    if (!area) return
    const read = () => {
      const selection = window.getSelection()
      const text = selection?.toString() ?? ''
      if (!selection || selection.isCollapsed || !text.trim() || selection.rangeCount === 0) return setPicked(null)
      const range = selection.getRangeAt(0)
      const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
      const end = range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement
      const reply = start?.closest('[data-reply]')
      // Only within one reply, so a drag across the chat doesn't quote the person's own words.
      if (!reply || !area.contains(reply) || end?.closest('[data-reply]') !== reply) return setPicked(null)
      const box = range.getBoundingClientRect()
      setPicked({ text, top: Math.max(8, box.top - 34), left: Math.min(window.innerWidth - 140, Math.max(8, box.left + box.width / 2 - 60)) })
    }
    const settle = () => setTimeout(read, 0)
    const clear = () => {
      if (window.getSelection()?.isCollapsed) setPicked(null)
    }
    const hide = () => setPicked(null)
    area.addEventListener('mouseup', settle)
    area.addEventListener('keyup', settle)
    area.addEventListener('scroll', hide, { passive: true })
    document.addEventListener('selectionchange', clear)
    return () => {
      area.removeEventListener('mouseup', settle)
      area.removeEventListener('keyup', settle)
      area.removeEventListener('scroll', hide)
      document.removeEventListener('selectionchange', clear)
    }
  }, [log])
  if (!picked) return null
  return (
    <button
      type="button"
      // Pressing it mustn't clear the selection before it's read.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onQuote(quoteText(picked.text))
        window.getSelection()?.removeAllRanges()
        setPicked(null)
      }}
      style={{ top: picked.top, left: picked.left }}
      className="fixed z-50 flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-xs text-text shadow-2 transition-colors hover:bg-surface-hover"
    >
      <MessageSquareQuote aria-hidden size={12} strokeWidth={1.75} className="text-text-muted" />
      Ask about this
    </button>
  )
}
