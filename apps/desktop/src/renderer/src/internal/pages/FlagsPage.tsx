import { useEffect, useState } from 'react'
import { Button, Switch } from '@scbrowser/ui'
import { BROWSER_FLAGS } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'

export function FlagsPage() {
  const [flags, setFlags] = useState<string[]>([])
  const [changed, setChanged] = useState(false)

  useEffect(() => void api().invoke('flags:get').then(setFlags), [])

  const toggle = (id: string, enabled: boolean) => {
    void api().invoke('flags:set', id, enabled)
    setFlags(enabled ? [...flags, id] : flags.filter((flag) => flag !== id))
    setChanged(true)
  }

  const list = (flagsToShow: typeof BROWSER_FLAGS) => (
    <ul className="flex flex-col divide-y divide-border">
      {flagsToShow.map((flag) => (
        <li key={flag.id} className="flex min-h-13 items-center justify-between gap-6 px-5 py-2.5">
          <div className="min-w-0">
            <div>{flag.name}</div>
            <div className="text-xs text-text-muted">{flag.description}</div>
          </div>
          <Switch label={flag.name} checked={flags.includes(flag.id)} onChange={(enabled) => toggle(flag.id, enabled)} />
        </li>
      ))}
    </ul>
  )

  return (
    <>
      <Card title="Experimental" description="Still being tried. Turn one off again if something goes wrong." flush>
        {list(BROWSER_FLAGS.filter((flag) => !flag.fun))}
      </Card>
      <Card title="Just for fun" description="Changes to how scTerra looks and moves, nothing more." flush>
        {list(BROWSER_FLAGS.filter((flag) => flag.fun))}
      </Card>
      {changed && (
        <div className="sticky bottom-4">
          <Button variant="primary" onClick={() => void api().invoke('browser:restart')}>
            Restart now
          </Button>
        </div>
      )}
    </>
  )
}
