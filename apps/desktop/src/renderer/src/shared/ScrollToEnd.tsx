import { ArrowDown } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'

/** A round button over the end of the conversation, shown once the newest message is out of sight. */
export function ScrollToEnd({ log, watch }: { log: RefObject<HTMLElement | null>; /** Anything that changes the conversation's height: the turns themselves, so a reply that grows out of sight shows it too. */ watch: unknown }) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    const box = log.current
    if (!box) return
    const check = () => setAway(box.scrollHeight - box.scrollTop - box.clientHeight > 240)
    check()
    box.addEventListener('scroll', check, { passive: true })
    return () => box.removeEventListener('scroll', check)
  }, [log, watch])
  if (!away) return null
  return (
    <button
      type="button"
      aria-label="Go to the newest message"
      onClick={() => log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })}
      className="sc-glass absolute bottom-3 left-1/2 z-10 grid size-8 -translate-x-1/2 place-items-center rounded-full border border-border text-text-muted shadow-2 transition-colors hover:text-text"
    >
      <ArrowDown size={15} strokeWidth={1.75} />
    </button>
  )
}
