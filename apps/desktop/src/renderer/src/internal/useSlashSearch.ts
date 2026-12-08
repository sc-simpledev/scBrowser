import { useEffect, type RefObject } from 'react'

/** "/" with nothing else held, while no box, field or editable text has the keys. */
export function isSlashSearch(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>): boolean {
  const target = event.target as { isContentEditable?: boolean; tagName?: string } | null
  const typing = !!target && (target.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? ''))
  return event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey
}

/** "/" jumps to the page's search, as on many sites, unless someone is already typing somewhere. */
export function useSlashSearch(input: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isSlashSearch(event) || !input.current) return
      event.preventDefault()
      input.current.focus()
      input.current.select()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [input])
}
