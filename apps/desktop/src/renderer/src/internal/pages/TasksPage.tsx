import { Cloud } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, cx, Icon, Spinner } from '@scbrowser/ui'
import type { BackgroundTask, TaskList } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { IconTile } from '../IconTile'
import { LIST, ROW, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'

const REFRESH_MS = 2000
const KIND_ICONS: Record<BackgroundTask['kind'], ReactNode> = { brief: <Icon name="briefs" />, code: <Icon name="ai" />, cloud: <Cloud size={18} />, download: <Icon name="downloads" /> }
const megabytes = (kilobytes: number) => `${Math.round(kilobytes / 1024).toLocaleString()} MB`

/** What each process is using. Only those holding web pages can be ended from here. */
export function TasksPage() {
  const [tasks, setTasks] = useState<TaskList | null>(null)
  useEffect(() => {
    const refresh = () => void api().invoke('tasks:list').then(setTasks)
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(timer)
  }, [])
  if (!tasks) return null
  const total = tasks.rows.reduce((sum, row) => sum + row.memoryKb, 0)
  return (
    <>
      {tasks.background.length > 0 && (
        <Card plain title="Working in the background" flush className="pb-4">
          <ul className={LIST}>
            {tasks.background.map((task, index) => (
              <li key={index} className={ROW}>
                <IconTile>{KIND_ICONS[task.kind]}</IconTile>
                <span className={ROW_TEXT}>
                  <button type="button" onClick={() => void api().invoke('browser:open', task.page)} className={cx(ROW_LINK, ROW_TITLE, 'max-w-full text-left')}>
                    {task.name}
                  </button>
                  <span className={ROW_META}>{task.detail}</span>
                </span>
                <span aria-hidden className="shrink-0 px-1">
                  <Spinner />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card plain title="Processes" description={`${megabytes(total)} in use${tasks.sleeping > 0 ? `, with ${tasks.sleeping} ${tasks.sleeping === 1 ? 'tab' : 'tabs'} asleep` : ''}`} flush>
        <table className="relative z-0 w-full table-fixed text-left">
          <thead className="text-sm text-ink-2">
            <tr className="h-10">
              <th scope="col" className="px-2 font-regular">Task</th>
              <th scope="col" className="w-28 px-2 font-regular max-[720px]:hidden">Kind</th>
              <th scope="col" className="w-24 px-2 text-right font-regular">Memory</th>
              <th scope="col" className="w-18 px-2 text-right font-regular">CPU</th>
              <th scope="col" className="w-20 px-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {tasks.rows.map((row) => (
              <tr key={row.pid} className="group relative h-12">
                <td className="px-2">
                  {/* The row's fill, as in a list: a table row can't have the corner itself. */}
                  <span aria-hidden className="absolute inset-0 -z-10 rounded-md group-focus-within:bg-panel group-hover:bg-panel" />
                  <span className="block truncate font-medium" title={row.name}>{row.name}</span>
                  {/* Narrow, there's no room for a column of its own. */}
                  <span className="hidden truncate text-sm text-ink-2 max-[720px]:block">{row.kind}</span>
                </td>
                <td className="px-2 text-ink-2 max-[720px]:hidden">{row.kind}</td>
                <td className="px-2 text-right tabular-nums">{megabytes(row.memoryKb)}</td>
                <td className="px-2 text-right tabular-nums">{row.cpu.toFixed(1)}%</td>
                <td className="px-2 text-right">
                  {row.canEnd && (
                    <Button size="sm" onClick={() => void api().invoke('tasks:end', row.pid)}>
                      End
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}
