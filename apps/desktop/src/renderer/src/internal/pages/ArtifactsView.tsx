import { AppWindow, Check, Copy, Download, FileCode2, FileText, LayoutTemplate } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx, IconButton, Input, Segmented } from '@scbrowser/ui'
import { calendarDaysBetween, type ArtifactSummary, type ProjectSummary } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState, NoMatches } from '../EmptyState'
import { PageHeader } from '../PageHeader'
import { fileMarkdown, markdownBody } from '../../shared/printPdf'

type Kind = 'all' | ArtifactSummary['kind']
const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'report', label: 'Reports' },
  { value: 'file', label: 'Files' },
  { value: 'app', label: 'Apps' }
]
const ICONS = { report: LayoutTemplate, file: FileCode2, app: AppWindow }
const KIND_NAMES = { report: 'Report', file: 'File', app: 'App' }

const when = (time: number) => {
  const days = calendarDaysBetween(time, Date.now())
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** Opens what was made where it was made: the chat, with the report or file open beside it. Apps open in their own window. */
function open(artifact: ArtifactSummary) {
  if (artifact.kind === 'app') return void api().invoke('mini-apps:open', artifact.id.slice('app:'.length))
  const url = new URL('sc://assistant/')
  url.searchParams.set('chat', artifact.chatId!)
  url.searchParams.set('open', artifact.title)
  url.searchParams.set('kind', artifact.kind)
  location.href = url.href
}

/**
 * Copy and Save on a card, so a report or file can be used without opening its chat. A report is
 * copied as Markdown and saved as a Word document; a file as itself.
 */
function CardActions({ artifact }: { artifact: ArtifactSummary }) {
  const [said, setSaid] = useState<string | null>(null)
  if (artifact.kind === 'app' || !artifact.chatId) return null
  const kind = artifact.kind
  const content = () => api().invoke('artifacts:content', artifact.chatId!, kind, artifact.title)
  const copy = async () => {
    const found = await content()
    if (!found) return setSaid('Its chat is gone')
    await navigator.clipboard.writeText(found.text)
    setSaid('Copied')
    setTimeout(() => setSaid(null), 1600)
  }
  const save = async () => {
    const found = await content()
    if (!found) return setSaid('Its chat is gone')
    const saved = found.report ? await api().invoke('report:save', artifact.title, 'docx', JSON.stringify(found.report)) : await api().invoke('files:save', artifact.title, found.text)
    if (saved) setSaid('Saved')
  }
  /** A report as its Markdown, a file as itself (Markdown, or code in a block), laid out as a PDF (1.1.7). */
  const savePdf = async () => {
    const found = await content()
    if (!found) return setSaid('Its chat is gone')
    const markdown = kind === 'report' ? found.text : fileMarkdown(artifact.title, found.text)
    const saved = await api()
      .invoke('export:pdf', markdownBody(markdown), artifact.title.replace(/\.[a-z0-9]+$/i, ''))
      .catch(() => null)
    setSaid(saved === null ? 'Couldn’t save the PDF' : saved ? 'Saved' : null)
  }
  return (
    <span className="sc-popup absolute top-2 right-2 flex items-center gap-0.5 rounded-md p-0.5 opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 [@media(hover:none)]:opacity-100">
      {said && (
        <span role="status" className="px-1.5 text-xs text-ink-2">
          {said}
        </span>
      )}
      <IconButton size="sm" label={kind === 'report' ? 'Copy as Markdown' : 'Copy'} onClick={() => void copy()}>
        {said === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
      </IconButton>
      <IconButton size="sm" label={kind === 'report' ? 'Save as a Word document' : 'Save'} onClick={() => void save()}>
        <Download size={14} />
      </IconButton>
      <IconButton size="sm" label="Save as PDF" onClick={() => void savePdf()}>
        <FileText size={14} />
      </IconButton>
    </span>
  )
}

/**
 * Everything the assistant has made, from every saved chat:
 * reports, files and pages kept as apps, newest first, each opening where it was made.
 */
export function ArtifactsView({ projects }: { projects: ProjectSummary[] }) {
  const [artifacts, setArtifacts] = useState<ArtifactSummary[] | null>(null)
  const [kind, setKind] = useState<Kind>('all')
  const [query, setQuery] = useState('')
  useEffect(() => void api().invoke('artifacts:list').then(setArtifacts), [])
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (artifacts ?? []).filter((one) => (kind === 'all' || one.kind === kind) && words.every((word) => `${one.title} ${one.preview} ${one.chatTitle ?? ''}`.toLowerCase().includes(word)))
  const counts = (value: Kind) => (artifacts ?? []).filter((one) => value === 'all' || one.kind === value).length

  return (
    <div className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-240 flex-col gap-6 px-8 pt-4 pb-16">
        <PageHeader title="Artifacts" />
        {artifacts && artifacts.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <Input type="search" aria-label="Search artifacts" placeholder="Search artifacts" className="w-auto! min-w-60 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} />
            <Segmented<Kind> label="Kind" fill={false} value={kind} onChange={setKind} options={KINDS.filter(({ value }) => value === 'all' || counts(value) > 0).map(({ value, label }) => [value, `${label} ${counts(value)}`])} />
          </div>
        )}
        {artifacts === null ? null : artifacts.length === 0 ? (
          <EmptyState>Ask the assistant for a report, a web page or a document, and it shows here once the chat is saved.</EmptyState>
        ) : shown.length === 0 ? (
          <NoMatches />
        ) : (
          <ul aria-label="Artifacts" className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
            {shown.map((artifact) => {
              const Icon = ICONS[artifact.kind]
              const project = projects.find((one) => one.id === artifact.project)
              return (
                <li key={artifact.id} className="group/card relative">
                  <button type="button" onClick={() => open(artifact)} className="flex h-full w-full flex-col gap-3 rounded-lg bg-panel p-4 text-left transition-colors hover:bg-soft">
                    {/* A page-like preview: its first words on a sheet. */}
                    <span aria-hidden className="block h-28 w-full overflow-hidden rounded-md bg-page px-3.5 pt-3 text-xs leading-[1.6] text-ink-2">
                      <span className={cx('line-clamp-4', artifact.kind === 'file' && 'font-mono')}>{artifact.preview || ' '}</span>
                    </span>
                    <span className="flex w-full min-w-0 flex-col">
                      <span className="flex items-center gap-2">
                        <Icon aria-hidden size={16} className="shrink-0 text-accent-ink" />
                        <span className="min-w-0 truncate font-semibold">{artifact.title}</span>
                      </span>
                      <span className="truncate text-sm text-ink-2">
                        {KIND_NAMES[artifact.kind]} · {when(artifact.updatedAt)}
                        {artifact.chatTitle && ` · ${artifact.chatTitle}`}
                        {project && ` · ${project.name}`}
                      </span>
                    </span>
                  </button>
                  <CardActions artifact={artifact} />
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
