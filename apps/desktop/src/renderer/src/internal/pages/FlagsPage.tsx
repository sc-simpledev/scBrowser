import { useEffect, useState } from 'react'
import { Button, Switch } from '@scbrowser/ui'
import { BROWSER_FLAGS, switchFlag, TAB_LAYOUT_FLAGS } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'

export function FlagsPage() {
  const [flags, setFlags] = useState<string[]>([])
  const [changed, setChanged] = useState(false)

  useEffect(() => void api().invoke('flags:get').then(setFlags), [])

  const toggle = (id: string, enabled: boolean) => {
    void api().invoke('flags:set', id, enabled)
    setFlags(switchFlag(flags, id, enabled))
    // The new sidebar and topbar come and go at once.
    if (!Object.hasOwn(TAB_LAYOUT_FLAGS, id)) setChanged(true)
  }

  const list = (flagsToShow: typeof BROWSER_FLAGS) => (
    <ul className="flex flex-col">
      {flagsToShow.map((flag) => (
        <li key={flag.id} className="flex min-h-14 items-center justify-between gap-6 py-2">
          <div className="min-w-0">
            <div>{flag.name}</div>
            <div className="max-w-[60ch] text-sm text-ink-2">{flag.description}</div>
          </div>
          <Switch label={flag.name} checked={flags.includes(flag.id)} onChange={(enabled) => toggle(flag.id, enabled)} />
        </li>
      ))}
    </ul>
  )

  return (
    <>
      <Card plain title="Experimental" description="Turn one off again if something goes wrong." flush>
        {list(BROWSER_FLAGS.filter((flag) => !flag.fun))}
      </Card>
      <Card plain title="Just for fun" description="Changes to how scTerra looks and moves, nothing more." flush className="pt-4">
        {list(BROWSER_FLAGS.filter((flag) => flag.fun))}
      </Card>
      {changed && (
        // On a strip of the page's own white, so rows pass under it as they scroll.
        <div className="sc-page-fill sticky bottom-0 -mb-4 py-4">
          <Button variant="primary" onClick={() => void api().invoke('browser:restart')}>
            Restart now
          </Button>
        </div>
      )}
    </>
  )
}
