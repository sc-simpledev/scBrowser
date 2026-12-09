import { Brain, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'

/** The model's reasoning, folded to one line. Open while it's still arriving, so it can be followed. */
export function ReasoningBlock({ text, live = false }: { text: string; live?: boolean }) {
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? false
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (live && body.current) body.current.scrollTop = body.current.scrollHeight
  }, [text, live])
  // The last line written is the best one-line idea of what it's thinking about.
  const gist = text.trim().split('\n').filter(Boolean).at(-1)?.replace(/^[#*\s-]+|\*+$/g, '') ?? ''
  return (
    <section aria-label={live ? 'Thinking' : 'Reasoning'} className="flex flex-col">
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className="group flex h-7 max-w-full min-w-0 items-center gap-2 self-start rounded-md px-1.5 text-left text-xs text-text-muted transition-colors hover:bg-surface-hover">
        <ChevronRight aria-hidden size={12} strokeWidth={1.75} className={cx('shrink-0 text-text-faint transition-transform', open && 'rotate-90')} />
        <Brain aria-hidden size={13} strokeWidth={1.75} className={cx('shrink-0', live ? 'text-accent' : 'text-text-faint')} />
        <span className={cx('shrink-0', live ? 'sc-shimmer text-text' : 'text-text')}>{live ? 'Thinking' : 'Thought'}</span>
        {!open && <span className="min-w-0 truncate text-text-faint">{gist}</span>}
      </button>
      {open && (
        <div ref={body} className="sc-scroll-quiet ml-[13px] max-h-72 overflow-y-auto border-l border-border py-1 pr-2 pl-3 text-xs leading-[1.6] whitespace-pre-wrap text-text-muted select-text [overflow-wrap:anywhere]">
          {text}
        </div>
      )}
    </section>
  )
}
