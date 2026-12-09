import { useLayoutEffect, useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'

/**
 * A message the person sent, folded after about a dozen lines with Show more, so a long paste doesn't push the
 * conversation off the screen. The whole text stays in the page, so find in page and selecting still reach it.
 */
export function SentText({ text, className }: { text: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => {
      // Open, nothing is cut, so only a folded message can say whether it's long.
      if (!element.classList.contains('max-h-60')) return
      setLong(element.scrollHeight > element.clientHeight + 1)
    }
    measure()
    // A narrower panel wraps more lines, so the answer can change without the text changing.
    const watcher = new ResizeObserver(measure)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [text, open])
  return (
    <div className={cx('flex flex-col', className)}>
      <div ref={box} className={cx('whitespace-pre-wrap select-text [overflow-wrap:anywhere]', !open && 'max-h-60 overflow-hidden', long && !open && '[mask-image:linear-gradient(to_bottom,black_75%,transparent)]')}>
        {text}
      </div>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-1 mt-1 self-start rounded-sm px-1 text-xs text-text-muted transition-colors hover:text-text">
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
