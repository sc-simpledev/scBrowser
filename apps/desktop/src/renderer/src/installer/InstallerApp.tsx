import { useEffect, useRef, useState } from 'react'
import { Button, Notice, Spinner } from '@scbrowser/ui'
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
  if (state === 'working') return <Spinner label="Working" className="size-3.5" />
  if (state === 'done')
    return (
      <svg aria-label="Done" viewBox="0 0 16 16" className="size-3.5 text-accent">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  return <span aria-hidden className="block size-3.5 rounded-full border border-border-strong" />
}

/** A label and its value on one hairline row, as on the Windows setup's pages. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex h-11 items-center gap-4 border-b border-border text-sm">
      <span className="w-28 shrink-0 text-text-muted">{label}</span>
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

  // The same page as the Windows setup's (build/installer.nsh): the name, a title, the rows and the
  // buttons, in Geist on the app's own colours.
  return (
    <main className="sc-install-drag relative flex h-full flex-col px-10 pt-6 pb-6">
      <div className="text-md font-semibold tracking-[-0.02em]">scTerra</div>
      {!working && (
        <button
          type="button"
          aria-label="Not now"
          title="Not now"
          onClick={() => void bridge().invoke('installer:skip')}
          className="absolute top-3.5 right-3.5 grid size-8 place-items-center rounded-md text-text-faint transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-focus-ring"
        >
          <svg aria-hidden viewBox="0 0 16 16" className="size-3.5">
            <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      )}

      <div className="mt-10 flex items-center gap-3">
        {finished && (
          <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-surface">
            <svg viewBox="0 0 16 16" className="size-3.5">
              <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        )}
        <h1 className="text-xl leading-tight font-semibold tracking-[-0.035em]">
          {finished ? 'scTerra is installed' : working ? 'Installing scTerra' : 'Install scTerra'}
        </h1>
      </div>
      <p className="mt-2 max-w-[520px] text-[14px] leading-normal text-text-muted">
        {finished
          ? 'Opening it from its new place.'
          : working
            ? 'This takes a few seconds.'
            : 'Put it with your other apps, then open it from your apps menu like anything else.'}
      </p>

      <div className="mt-8 border-t border-border" data-no-drag>
        {progress && !failed
          ? STEPS.map(({ step, label }, index) => (
              <div key={step} className="flex h-11 items-center gap-3 border-b border-border text-sm">
                <Mark state={reached > index ? 'done' : reached === index ? 'working' : 'waiting'} />
                <span className={reached >= index ? '' : 'text-text-faint'}>{label(info)}</span>
              </div>
            ))
          : (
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

      {failed && (
        <Notice tone="problem" className="mt-3">
          {failed}
        </Notice>
      )}

      <div className="mt-auto flex h-10 items-center gap-2">
        {working ? (
          <div
            className="sc-install-bar h-1 flex-1 overflow-hidden bg-surface-active"
            role="progressbar"
            aria-label="Installing"
            aria-valuenow={Math.round((progress?.progress ?? 0) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i className="block h-full bg-accent" style={{ width: `${finished ? 100 : Math.max(2, (progress?.progress ?? 0) * 100)}%` }} />
          </div>
        ) : (
          <>
            <span className="flex-1 text-xs text-text-faint">Version {info.version}</span>
            <Button variant="secondary" size="lg" onClick={() => void bridge().invoke('installer:skip')}>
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
