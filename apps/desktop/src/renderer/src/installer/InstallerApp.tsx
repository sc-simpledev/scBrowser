import { useEffect, useMemo, useState } from 'react'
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

/**
 * The icon's lit horizon over dotted land, as on the Windows installer's side panel
 * (build/art/installer-art.html draws the same).
 */
function Horizon({ width, height }: { width: number; height: number }) {
  const cx = width / 2
  const r = width * 1.85
  const cy = height * 0.7 + r
  const dots = useMemo(() => {
    const lands = [
      [cx - r * 0.3, cy - r * 0.95, r * 0.12, r * 0.035],
      [cx + r * 0.16, cy - r * 0.96, r * 0.1, r * 0.03],
      [cx - r * 0.02, cy - r * 0.92, r * 0.13, r * 0.03],
      [cx + r * 0.34, cy - r * 0.9, r * 0.1, r * 0.05],
      [cx - r * 0.42, cy - r * 0.88, r * 0.1, r * 0.06]
    ]
    const step = 8
    const found: [number, number][] = []
    for (let y = cy - r; y < height + step; y += step) {
      const shift = Math.round((y - cy) / step) % 2 ? step / 2 : 0
      for (let x = shift; x < width + step; x += step) {
        const inside = (x - cx) ** 2 + (y - cy) ** 2 < (r - 7) ** 2
        if (inside && lands.some(([lx, ly, rx, ry]) => ((x - lx!) / rx!) ** 2 + ((y - ly!) / ry!) ** 2 < 1)) found.push([x, y])
      }
    }
    return found
  }, [cx, cy, r, width, height])
  return (
    <svg aria-hidden width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="absolute inset-0">
      <defs>
        <radialGradient id="sc-haze" cx={cx} cy={cy - r} r={r * 0.32} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2fa3a8" stopOpacity="0.34" />
          <stop offset="0.55" stopColor="#2fa3a8" stopOpacity="0.08" />
          <stop offset="1" stopColor="#2fa3a8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sc-ground" x1="0" y1={cy - r} x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0f2a2e" />
          <stop offset="1" stopColor="#0a1c1f" />
        </linearGradient>
        <filter id="sc-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <rect width={width} height={height} fill="url(#sc-haze)" />
      <circle cx={cx} cy={cy} r={r} fill="url(#sc-ground)" />
      <g fill="#4f9ba1" fillOpacity="0.75">
        {dots.map(([x, y]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r={1.3} />
        ))}
      </g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#5cc4c9" strokeWidth="3" strokeOpacity="0.55" filter="url(#sc-glow)" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#9fe3e6" strokeWidth="1.2" />
    </svg>
  )
}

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

/** A label and its value on one hairline row, as theme.html's rows. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-4 border-t border-border py-2.5 first:border-t-0">
      <span className="w-20 shrink-0 text-xs text-text-muted">{label}</span>
      <span className="min-w-0 flex-1 truncate text-sm">{children}</span>
    </div>
  )
}

export function InstallerApp() {
  const [info, setInfo] = useState<InstallerInfo | null>(null)
  const [progress, setProgress] = useState<InstallerProgress | null>(null)

  useEffect(() => {
    void bridge()
      .invoke('installer:info')
      .then((found) => {
        setInfo(found)
        document.documentElement.dataset.theme = found.dark ? 'dark' : 'light'
      })
    return bridge().on('installer:progress', setProgress)
  }, [])

  // Escape is Not now, as on any dialog, but not once installing has started.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !progress) void bridge().invoke('installer:skip')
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

  return (
    <div className="flex h-full">
      <aside className="sc-install-drag relative w-[232px] shrink-0 overflow-hidden bg-[#0b1315] text-[#f2f2f2]">
        <Horizon width={232} height={440} />
        <div className="relative px-6 pt-7">
          <div className="text-[22px] font-semibold tracking-[-0.025em]">scTerra</div>
          <div className="mt-1 text-xs text-[#8d9c9e]">Browse the World</div>
        </div>
        <div className="absolute bottom-5 left-6 text-2xs text-[#8d9c9e]/80">Version {info.version}</div>
      </aside>

      <main className="sc-install-drag relative flex min-w-0 flex-1 flex-col px-10 pt-9 pb-7">
        {!working && (
          <button
            type="button"
            aria-label="Not now"
            title="Not now"
            onClick={() => void bridge().invoke('installer:skip')}
            className="absolute top-3 right-3 grid size-7 place-items-center rounded-md text-text-faint transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <svg aria-hidden viewBox="0 0 16 16" className="size-3.5">
              <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        )}

        <div className="text-xs text-text-muted">{finished ? 'Installed' : working ? 'Installing' : 'Install'}</div>
        <h1 className="mt-1.5 text-xl leading-tight font-semibold tracking-[-0.035em]">
          {finished ? 'scTerra is installed' : working ? 'Installing scTerra' : 'Put scTerra in your apps'}
        </h1>
        <p className="mt-2 max-w-[360px] text-sm leading-normal text-text-muted">
          {finished
            ? 'Opening it from its new place.'
            : working
              ? 'This takes a few seconds.'
              : 'Install it once, then open it from your apps menu like anything else. It keeps itself up to date.'}
        </p>

        <div className="mt-6 rounded-lg border border-border px-4 py-1" data-no-drag>
          {progress && !failed
            ? STEPS.map(({ step, label }, index) => (
                <div key={step} className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0">
                  <Mark state={reached > index ? 'done' : reached === index ? 'working' : 'waiting'} />
                  <span className={reached >= index ? 'text-sm' : 'text-sm text-text-faint'}>{label(info)}</span>
                </div>
              ))
            : (
                <>
                  {info.from !== info.target && (
                    <Row label="From">
                      <span className="font-mono text-xs" title={info.from}>
                        {info.from}
                      </span>
                    </Row>
                  )}
                  <Row label="Goes to">
                    <span className="font-mono text-xs">{info.target}</span>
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

        <div className="mt-auto flex items-center gap-3">
          {working ? (
            <div className="flex flex-1 items-center gap-3">
              <div className="sc-install-bar h-[5px] flex-1 overflow-hidden rounded-full bg-surface-active" role="progressbar" aria-label="Installing" aria-valuenow={Math.round((progress?.progress ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100}>
                <i className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(4, (progress?.progress ?? 0) * 100)}%` }} />
              </div>
              <span className="w-9 text-right text-xs text-text-muted tabular-nums">{Math.round((progress?.progress ?? 0) * 100)}%</span>
            </div>
          ) : (
            <>
              <span className="flex-1" />
              <Button variant="secondary" size="lg" onClick={() => void bridge().invoke('installer:skip')}>
                Not now
              </Button>
              <Button variant="primary" size="lg" autoFocus onClick={start}>
                {failed ? 'Try again' : 'Install'}
              </Button>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
