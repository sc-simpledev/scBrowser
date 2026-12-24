import { useCallback, useEffect, useState } from 'react'
import type { StudyState } from '@scbrowser/shared'
import { api } from './api'

export type StudyUpdate = (call: Promise<StudyState>) => Promise<void>

export const cleanError = (error: unknown) => (error instanceof Error ? error.message.replace(/^.*Error: /, '') : 'Something went wrong.')
export const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** Ticks once a second while the timer runs. */
function useNow(running: boolean, from: number): number {
  const [now, setNow] = useState(from)
  useEffect(() => {
    setNow(Date.now())
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running, from])
  return now
}

/**
 * The focus timer as it stands, for the two pages that show it (the timer and its stats) and New Tab's widget: kept fresh
 * while the page is looked at, with the running session's time counted as it goes.
 */
export function useStudy() {
  const [state, setState] = useState<StudyState | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(() => void api().invoke('study:state').then(setState, () => undefined), [])
  const update: StudyUpdate = useCallback(
    async (call) => {
      setProblem(null)
      try {
        setState(await call)
      } catch (error) {
        setProblem(cleanError(error))
        load()
      }
    },
    [load]
  )
  useEffect(() => {
    load()
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    // The sidebar, the toolbar and the palette start and stop it too, beside a page that's looked at.
    const timer = setInterval(refresh, 2000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(timer)
    }
  }, [load])

  const running = state?.running ?? null
  const onBreak = state?.onBreak ?? null
  const now = useNow(running !== null || onBreak !== null, state?.now ?? 0)
  // A round or break that just ended has moved on in the main process, so look again.
  const due = running?.endsAt ?? onBreak?.until ?? null
  const overdue = due !== null && now >= due + 300
  useEffect(() => {
    if (overdue) load()
  }, [overdue, load])

  const today = state?.days.at(-1)
  const midnight = new Date(now).setHours(0, 0, 0, 0)
  /** The running session's part of today, which `state.days` leaves out. */
  const live = running ? Math.max(0, now - Math.max(running.startedAt, midnight)) : 0
  const todayTotal = (today?.total ?? 0) + live
  const todayOn = (subjectId: string) => (today?.bySubject[subjectId] ?? 0) + (running?.subjectId === subjectId ? live : 0)
  return { state, now, live, todayTotal, todayOn, problem, update }
}
