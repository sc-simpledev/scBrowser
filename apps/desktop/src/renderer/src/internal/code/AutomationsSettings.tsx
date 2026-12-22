import { ExternalLink, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, IconButton, Select, Textarea } from '@scbrowser/ui'
import { scheduleCron, type CoderAutomations, type CoderSchedule } from '@scbrowser/shared'
import { api } from '../api'
import { SwitchRow } from './PanelSettings'
import { NOTE, PROBLEM, ROW_BUTTONS } from './codeLook'

const cleanError = (message: string) => message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
const EVERY = [
  ['day', 'Every day'],
  ['weekday', 'Every weekday'],
  ['week', 'Every Monday'],
  ['month', 'Every month']
] as const

export type AutomationsState = { repo: string | null; saved: CoderAutomations | null; prUrl: string | null }

/**
 * Terra Code on GitHub by itself: started by an @terra comment, or on a timetable. Installed
 * through a pull request the person merges, so nothing changes their branch without them.
 */
export function AutomationsSettings({ canAct, onState }: { canAct: boolean; onState?: (state: AutomationsState) => void }) {
  const [state, setState] = useState<AutomationsState | null>(null)
  const [comments, setComments] = useState(true)
  const [schedules, setSchedules] = useState<CoderSchedule[]>([])
  const [adding, setAdding] = useState(false)
  const [task, setTask] = useState('')
  const [every, setEvery] = useState<(typeof EVERY)[number][0]>('week')
  const [hour, setHour] = useState(9)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void api()
      .invoke('coder:automations')
      .then((found) => {
        setState(found)
        onState?.(found)
        if (found.saved) {
          setComments(found.saved.comments)
          setSchedules(found.saved.schedules)
        }
      })
  }, [onState])
  if (!state) return null
  if (!state.repo) return <p className={NOTE}>This project isn’t on GitHub, so there’s nothing to install it on.</p>
  const add = () => {
    const words = task.trim()
    if (!words) return
    const { cron, label } = scheduleCron(every, hour, new Date().getTimezoneOffset())
    setSchedules([...schedules, { cron, label, task: words, pr: true }])
    setTask('')
    setAdding(false)
  }
  const install = () => {
    setBusy(true)
    setError(null)
    void api()
      .invoke('coder:automations-install', { comments, schedules })
      .then(
        (prUrl) => {
          const next = { ...state, saved: { comments, schedules }, prUrl }
          setState(next)
          onState?.(next)
        },
        (failure: Error) => setError(cleanError(failure.message))
      )
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex flex-col gap-3">
      <p className={NOTE}>Terra Code works on {state.repo} in GitHub Actions by itself, and opens pull requests. It’s added through a pull request you merge.</p>
      <SwitchRow label="Start from @terra comments" hint="On issues and pull requests, by people who can push" checked={comments} onChange={setComments} />
      <div className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">Scheduled tasks</span>
        {schedules.length === 0 && !adding && <span className="text-ink-2">None yet, such as “update dependencies” every Monday.</span>}
        <ul className="flex flex-col">
          {schedules.map((one, index) => (
            <li key={index} className="group -mx-2.5 flex min-w-0 items-start gap-2 rounded-md px-2.5 py-1.5 hover:bg-hover">
              <span className="flex min-w-0 flex-1 flex-col">
                <span title={one.task} className="truncate">
                  {one.task}
                </span>
                <span className="text-ink-2">{one.label}</span>
              </span>
              <span className={ROW_BUTTONS}>
                <IconButton size="sm" label={`Remove ${one.task}`} onClick={() => setSchedules(schedules.filter((_, at) => at !== index))}>
                  <X size={14} />
                </IconButton>
              </span>
            </li>
          ))}
        </ul>
        {adding ? (
          <div role="group" aria-label="New scheduled task" className="flex flex-col gap-2">
            <Textarea autoFocus aria-label="Task" rows={2} value={task} placeholder="Update dependencies that are safe to move, and fix what breaks" onChange={(event) => setTask(event.target.value)} className="resize-none" />
            <div className="flex gap-1.5">
              <Select aria-label="How often" value={every} onChange={(event) => setEvery(event.target.value as typeof every)} className="min-w-0 flex-1">
                {EVERY.map(([id, words]) => (
                  <option key={id} value={id}>
                    {words}
                  </option>
                ))}
              </Select>
              <Select aria-label="At" value={hour} onChange={(event) => setHour(Number(event.target.value))} className="w-26">
                {Array.from({ length: 24 }, (_, at) => (
                  <option key={at} value={at}>
                    {at}:00
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex gap-2">
              <Button size="sm" disabled={!task.trim()} onClick={add}>
                Add
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" size="sm" className="-ml-2.5 self-start" onClick={() => setAdding(true)}>
            <Plus aria-hidden size={16} />
            Add a scheduled task
          </Button>
        )}
      </div>
      {!canAct && <p className="text-sm">Choose Look and act for GitHub above to install this.</p>}
      {error && <p className={PROBLEM}>{error}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="primary" disabled={busy || !canAct || (!comments && schedules.length === 0)} onClick={install}>
          {busy ? 'Opening a pull request…' : state.saved ? 'Update on GitHub' : 'Install on GitHub'}
        </Button>
        {state.prUrl && (
          <Button size="sm" variant="ghost" onClick={() => void api().invoke('browser:open', state.prUrl!)}>
            Its pull request
            <ExternalLink aria-hidden size={14} />
          </Button>
        )}
      </div>
    </div>
  )
}
