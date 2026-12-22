import { Brain, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'
import { FOLD, FOLD_BODY } from './chatLook'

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
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className={FOLD}>
        <Brain aria-hidden size={16} className={cx('shrink-0', live && 'text-accent')} />
        <span className={cx('shrink-0', live && 'sc-shimmer')}>{live ? 'Thinking' : 'Thought'}</span>
        {!open && <span className="min-w-0 truncate">{gist}</span>}
        <ChevronRight aria-hidden size={16} className={cx('shrink-0 transition-transform duration-(--sc-duration-fast)', open && 'rotate-90')} />
      </button>
      {open && (
        <div ref={body} className={cx(FOLD_BODY, 'block! pr-2 leading-[1.6] whitespace-pre-wrap select-text [overflow-wrap:anywhere]')}>
          {text}
        </div>
      )}
    </section>
  )
}
