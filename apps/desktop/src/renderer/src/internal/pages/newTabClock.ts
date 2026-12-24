import { useEffect, useState } from 'react'
import type { NewTabConfig } from '@scbrowser/shared'

export function useNow(everySecond: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everySecond ? 1000 : 10_000)
    return () => clearInterval(timer)
  }, [everySecond])
  return now
}

/** The time as the new tab's clock shows it. */
export const clockTime = (now: Date, { clock24, clockSeconds }: Pick<NewTabConfig, 'clock24' | 'clockSeconds'>) =>
  now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: clockSeconds ? '2-digit' : undefined, hour12: !clock24 })
