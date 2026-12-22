import { BookOpen, Briefcase, Columns3, FileText, GraduationCap, History, Info, LayoutGrid, Library, Lightbulb, ListChecks, Map, Newspaper, Scale, Signpost, Star, Trash2, Users, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { REPORT_PRESETS, REPORT_THEMES, type ReportPreset } from '@scbrowser/shared'
import { ATTACHED } from './chatLook'

const ICONS: Record<string, LucideIcon> = { BookOpen, Briefcase, Columns3, GraduationCap, History, Info, LayoutGrid, Library, Lightbulb, ListChecks, Map, Newspaper, Scale, Signpost, Star, Users }

export const presetIcon = (preset: ReportPreset): LucideIcon => ICONS[preset.icon] ?? FileText

const LABEL = 'px-2 text-sm! leading-normal! font-regular! tracking-normal! text-ink-2'

const themeName = (id: string) => REPORT_THEMES.find((theme) => theme.id === id)?.name ?? id

/** Every kind of report, to start one from. Nothing is sent until the message is. */
export function PresetGallery({ onPick, onClose, wide = false, custom = [], onDelete }: { onPick: (preset: ReportPreset) => void; onClose: () => void; wide?: boolean; custom?: ReportPreset[]; onDelete?: (id: string) => void }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    root.current?.querySelector<HTMLButtonElement>('button[data-preset]')?.focus()
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])
  return (
    <div ref={root} role="dialog" aria-label="Report presets" className="sc-popup flex max-h-[min(480px,60vh)] flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-2 pt-3 pr-2.5 pb-1 pl-5">
        <h2 className="min-w-0 flex-1 text-lg! leading-[1.3]!">Make a report</h2>
        <IconButton label="Close presets" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      <div className="sc-scroll-quiet flex min-h-0 flex-col gap-3 overflow-y-auto px-3 pb-3">
        {custom.length > 0 && (
          <section aria-label="Your templates" className="flex flex-col gap-1">
            <h3 className={LABEL}>Yours</h3>
            <div className={cx('grid gap-1', wide ? 'grid-cols-[repeat(auto-fill,minmax(230px,1fr))]' : 'grid-cols-1')}>
              {custom.map((preset) => (
                <PresetButton key={preset.id} preset={preset} onPick={onPick} onDelete={onDelete} />
              ))}
            </div>
            <h3 className={cx(LABEL, 'pt-2')}>Built in</h3>
          </section>
        )}
        <div className={cx('grid gap-1', wide ? 'grid-cols-[repeat(auto-fill,minmax(230px,1fr))]' : 'grid-cols-1')}>
          {REPORT_PRESETS.map((preset) => (
            <PresetButton key={preset.id} preset={preset} onPick={onPick} />
          ))}
        </div>
      </div>
    </div>
  )
}

function PresetButton({ preset, onPick, onDelete }: { preset: ReportPreset; onPick: (preset: ReportPreset) => void; onDelete?: (id: string) => void }) {
  const Icon = presetIcon(preset)
  return (
    <div className="group relative flex min-w-0">
      <button
        type="button"
        data-preset={preset.id}
        title={`${preset.description}. ${themeName(preset.theme)} design.`}
        onClick={() => onPick(preset)}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-md px-2 py-2 text-left hover:bg-soft"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-sm bg-accent-soft text-on-accent-soft">
          <Icon aria-hidden size={18} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{preset.name}</span>
          <span className="line-clamp-2 text-sm text-ink-2">{preset.description}</span>
        </span>
      </button>
      {onDelete && (
        <IconButton size="sm" label={`Delete the ${preset.name} template`} className="absolute top-1.5 right-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" onClick={() => onDelete(preset.id)}>
          <Trash2 size={14} />
        </IconButton>
      )}
    </div>
  )
}

/** The chosen preset, above the composer, until it's sent or taken off. */
export function PresetChip({ preset, onRemove }: { preset: ReportPreset; onRemove: () => void }) {
  const Icon = presetIcon(preset)
  return (
    <div className={cx(ATTACHED, 'h-9 w-fit pr-1 pl-2.5')}>
      <Icon aria-hidden size={14} className="shrink-0" />
      <span className="min-w-0 truncate font-medium">{preset.name} report</span>
      <IconButton size="sm" label={`Don't make a ${preset.name} report`} onClick={onRemove}>
        <X size={14} />
      </IconButton>
    </div>
  )
}
