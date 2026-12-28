import type { ReactNode } from 'react'
import { cx, Icon, RadioGroup } from '@scbrowser/ui'
import { DEFAULT_LOOK, LOOK_CHOICES, LOOK_NAMES, lookOf, type Look, type LookChoiceKey, type Settings } from '@scbrowser/shared'
import { Row } from '../settingsParts'
import type { Update } from '../SettingsShell'

export interface Tile {
  id: string
  name: string
  hint: ReactNode
  sample: ReactNode
}

/** Pictures to pick one of. */
export function Tiles({ label, tiles, value, wide = false, onPick }: { label: string; tiles: Tile[]; value: string | null; wide?: boolean; onPick: (id: string) => void }) {
  return (
    <RadioGroup label={label} className={cx('grid gap-3', wide ? 'grid-cols-[repeat(auto-fill,minmax(220px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(172px,1fr))]')}>
      {tiles.map(({ id, name, hint, sample }) => {
        const on = id === value
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={name}
            onClick={() => onPick(id)}
            className={cx('flex min-w-0 flex-col gap-2 rounded-md p-1.5 pb-2 text-left transition-colors', on ? 'bg-accent-soft text-on-accent-soft' : 'bg-soft hover:bg-soft-hover')}
          >
            {sample}
            <span className="flex w-full items-start gap-2 px-1.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold">{name}</span>
                <span className={cx('text-sm', !on && 'text-ink-2')}>{hint}</span>
              </span>
              {on && <Icon name="tick" size={16} className="mt-0.5 shrink-0" />}
            </span>
          </button>
        )
      })}
    </RadioGroup>
  )
}

/** One of a look's choices, each shown as it would be with everything else as it is now. */
export function LookChoice({ setting, settings, update, label = LOOK_NAMES[setting], heading, hint, keywords, sample }: { setting: LookChoiceKey; settings: Settings; update: Update; label?: string; heading?: string; hint?: string; keywords?: string; sample: (look: Look) => ReactNode }) {
  const look = lookOf(settings)
  const options = LOOK_CHOICES[setting]
  return (
    <Row wide setting={setting} label={label} heading={heading} hint={hint} keywords={`${keywords ?? ''} ${options.map(({ name }) => name).join(' ')} look design style`}>
      <Tiles
        label={label}
        value={settings[setting]}
        tiles={options.map(({ id, name, hint: about }) => ({ id, name, hint: id === DEFAULT_LOOK[setting] ? `${about}. As scTerra comes` : about, sample: sample({ ...look, [setting]: id }) }))}
        onPick={(id) => update({ [setting]: id })}
      />
    </Row>
  )
}
