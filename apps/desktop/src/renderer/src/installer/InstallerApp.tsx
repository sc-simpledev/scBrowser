import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, cx, Icon, LogoMark, Notice, Spinner, Tick } from '@scbrowser/ui'
import type { InstallerBridge, InstallerInfo, InstallerProgress, InstallerStep } from '@scbrowser/shared'

declare global {
  interface Window {
    scbInstaller: InstallerBridge
  }
}

const bridge = () => window.scbInstaller

/** The steps as the list shows them while installing. */
const STEPS: { step: Exclude<InstallerStep, 'done'>; label: (info: InstallerInfo) => string }[] = [
  { step: 'move', label: (info) => (info.from === info.target ? 'Keeping scTerra where it is' : `Moving scTerra to ${info.target.replace(/\/[^/]+$/, '')}`) },
  { step: 'icons', label: () => 'Adding its icon' },
  { step: 'menu', label: () => 'Adding it to your apps menu' }
]

const ORDER: InstallerStep[] = ['move', 'icons', 'menu', 'done']

function Mark({ state }: { state: 'waiting' | 'working' | 'done' }) {
  if (state === 'working') return <Spinner label="Working" className="size-5.5" />
  return (
    <>
      <Tick checked={state === 'done'} />
      {state === 'done' && <span className="sr-only">Done</span>}
    </>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-9 items-center gap-4">
      <span className="w-20 shrink-0 text-ink-2">{label}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </div>
  )
}

export function InstallerApp() {
  const [info, setInfo] = useState<InstallerInfo | null>(null)
  const [progress, setProgress] = useState<InstallerProgress | null>(null)
  const startRef = useRef(() => {})

  useEffect(() => {
    void bridge()
      .invoke('installer:info')
      .then((found) => {
        setInfo(found)
        document.documentElement.dataset.theme = found.dark ? 'dark' : 'light'
      })
    return bridge().on('installer:progress', setProgress)
  }, [])

  // Escape is Not now and Enter is Install, as on any dialog, but not once installing has started.
  // (Enter on a focused button presses that button instead.)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (progress && !progress.error) return
      if (event.key === 'Escape') void bridge().invoke('installer:skip')
      else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) startRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [progress])

  if (!info) return null
  const failed = progress?.error
  const working = !!progress && !failed
  const finished = progress?.step === 'done'
  const reached = progress ? ORDER.indexOf(progress.step) : -1
  const start = () => {
    setProgress({ step: 'move', progress: 0 })
    void bridge().invoke('installer:install')
  }
  startRef.current = start

  return (
    <main className="sc-install-drag relative flex h-full flex-col px-10 pt-10 pb-8">
      {!working && (
        <button
          type="button"
          aria-label="Not now"
          title="Not now"
          onClick={() => void bridge().invoke('installer:skip')}
          className="absolute top-4 right-4 grid size-9 place-items-center rounded-md text-ink-nav transition-colors hover:bg-hover"
        >
          <X aria-hidden size={18} />
        </button>
      )}

      <div className="flex items-center gap-3">
        {finished ? (
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-sm bg-accent text-on-accent">
            <Icon name="tick" />
          </span>
        ) : (
          <LogoMark size={36} />
        )}
        <h1>{finished ? 'scTerra is installed' : working ? 'Installing scTerra' : 'Install scTerra'}</h1>
      </div>
      {failed ? (
        <Notice tone="problem" className="mt-3">
          {failed}
        </Notice>
      ) : (
        <p className="mt-2 text-ink-2">
          {finished
            ? 'Opening it from its new place.'
            : working
              ? 'This takes a few seconds.'
              : 'Put it with your other apps, then open it from your apps menu like anything else.'}
        </p>
      )}

      <div className="sc-panel mt-6 py-4" data-no-drag>
        {progress && !failed ? (
          STEPS.map(({ step, label }, index) => (
            <div key={step} className="flex h-9 items-center gap-3">
              <Mark state={reached > index ? 'done' : reached === index ? 'working' : 'waiting'} />
              <span className={cx('min-w-0 truncate', reached < index && 'text-ink-2')}>{label(info)}</span>
            </div>
          ))
        ) : (
          <>
            {info.from !== info.target && (
              <Row label="From">
                <span title={info.from}>{info.from}</span>
              </Row>
            )}
            <Row label="Goes to">
              <span title={info.target}>{info.target}</span>
            </Row>
            <Row label="Adds">scTerra to your apps menu</Row>
            <Row label="Updates">On its own, in the background</Row>
          </>
        )}
      </div>

      <div className="mt-auto flex h-13 items-center gap-3">
        {working ? (
          <div
            className="sc-install-bar h-2.5 flex-1 overflow-hidden rounded-xs bg-track"
            role="progressbar"
            aria-label="Installing"
            aria-valuenow={Math.round((progress?.progress ?? 0) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i className="block h-full rounded-xs bg-accent" style={{ width: `${finished ? 100 : Math.max(2, (progress?.progress ?? 0) * 100)}%` }} />
          </div>
        ) : (
          <>
            <span className="flex-1 text-sm text-ink-2">Version {info.version}</span>
            <Button size="lg" onClick={() => void bridge().invoke('installer:skip')}>
              Not now
            </Button>
            <Button variant="primary" size="lg" onClick={start}>
              {failed ? 'Try again' : 'Install'}
            </Button>
          </>
        )}
      </div>
    </main>
  )
}
