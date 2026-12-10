import { ArrowRight, ExternalLink, FilePen, FilePlus2, FileX2, FolderOpen, FolderPlus, Undo2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton } from '@scbrowser/ui'
import { COWORK_CHANGE_WORDS, MAX_COWORK_FILES_SHOWN, undoableAlone, type CoworkChangeKind, type CoworkOutputs } from '@scbrowser/shared'

const KIND_ICONS: Record<CoworkChangeKind, LucideIcon> = {
  created: FilePlus2,
  changed: FilePen,
  moved: ArrowRight,
  deleted: FileX2,
  folder: FolderPlus
}

export interface OutputsActions {
  open: (undoId: string, path: string) => Promise<string | null>
  show: (undoId: string, path: string) => void
  undo: (undoId: string) => Promise<{ undone: number; kept: string[]; outputs: CoworkOutputs | null }>
  /** Puts back one file (1.1.6). */
  undoFile?: (undoId: string, path: string) => Promise<{ undone: number; kept: string[]; outputs: CoworkOutputs | null }>
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/**
 * What a reply did in the folder handed to the chat, as Claude's Cowork lists its outputs: each
 * file with what happened to it, Open and Show in folder, and Undo for the whole reply, which
 * puts back what it can and names any file changed since, so the person's own work is kept.
 */
export function OutputsCard({ outputs, working, actions, onUndone }: { outputs: CoworkOutputs; working: boolean; actions: OutputsActions; onUndone: (outputs: CoworkOutputs) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const shown = outputs.files.slice(0, MAX_COWORK_FILES_SHOWN)
  const more = outputs.files.length - shown.length
  const files = outputs.files.filter((file) => file.kind !== 'folder').length
  const undo = async () => {
    setBusy(true)
    const result = await actions.undo(outputs.undoId).catch(() => null)
    setBusy(false)
    setConfirming(false)
    if (!result?.outputs) return setSaid('There’s nothing left to undo: the copies for it may have been cleared.')
    const done = result.undone ? `Put back ${plural(result.undone, 'change')}.` : result.kept.length ? 'Nothing could be put back.' : 'Nothing needed putting back.'
    setSaid(result.kept.length ? `${done} Left as they are, as they changed since or are in the bin: ${result.kept.join(', ')}.` : `${done} The folder is as it was.`)
    onUndone(result.outputs)
  }
  // One file at a time only where there's more than one to choose from: with one, Undo above does the same (1.1.6).
  const oneByOne = !!actions.undoFile && !working && !outputs.undone && outputs.files.filter(undoableAlone).length > 1
  const undoOne = async (path: string) => {
    if (!actions.undoFile) return
    setBusy(true)
    const result = await actions.undoFile(outputs.undoId, path).catch(() => null)
    setBusy(false)
    if (!result?.outputs) return setSaid('That couldn’t be put back: the copy for it may have been cleared.')
    setSaid(result.kept.length ? `${path} was left as it is: it changed since, or is in the bin.` : `Put back ${path}.`)
    onUndone(result.outputs)
  }
  const open = async (path: string) => {
    const error = await actions.open(outputs.undoId, path).catch(() => 'That file couldn’t be opened.')
    if (error) setSaid(error)
  }
  return (
    <section aria-label={`Changes in ${outputs.folder.name}`} className="flex w-full max-w-120 flex-col overflow-hidden rounded-lg border border-border text-xs">
      <header className="flex h-9 items-center gap-2 pr-1.5 pl-3 text-text-muted">
        <FolderOpen aria-hidden size={13} strokeWidth={1.75} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate" title={outputs.folder.path}>
          <span className="font-medium text-text">{outputs.folder.name}</span>
          <span> · {files ? plural(files, 'file') : plural(outputs.files.length, 'folder')}</span>
        </span>
        {outputs.undone ? (
          <span className="pr-1.5">Undone</span>
        ) : (
          !working &&
          !confirming && (
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
              <Undo2 aria-hidden size={12} strokeWidth={1.75} />
              Undo
            </Button>
          )
        )}
      </header>
      {confirming && !outputs.undone && (
        <div role="group" aria-label="Undo these changes" className="flex flex-wrap items-center gap-1.5 border-t border-border bg-surface px-3 py-2">
          <span className="mr-auto text-text-muted">Put the folder back as it was before this reply?</span>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void undo()}>
            Undo changes
          </Button>
        </div>
      )}
      <ul className="flex flex-col border-t border-border py-1">
        {shown.map((file) => {
          const Icon = KIND_ICONS[file.kind]
          const gone = file.kind === 'deleted' || outputs.undone || file.undone
          return (
            <li key={`${file.kind}:${file.path}`} className="group/file flex min-h-7 items-center gap-2 pr-1 pl-3">
              <Icon aria-hidden size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" />
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                {gone ? (
                  <span className="truncate text-text-muted" title={file.path}>{file.path}</span>
                ) : (
                  <button type="button" title={`Open ${file.path}`} onClick={() => void open(file.path)} className="truncate text-left text-text hover:underline focus-visible:underline focus-visible:outline-none">
                    {file.path}
                  </button>
                )}
                <span className="shrink-0 text-text-faint">{file.undone ? 'put back' : file.kind === 'moved' && file.from ? `from ${file.from}` : COWORK_CHANGE_WORDS[file.kind]}</span>
              </span>
              {/* One file put back on its own, leaving the rest of the reply's changes. */}
              {oneByOne && undoableAlone(file) && (
                <IconButton size="sm" label={`Undo ${file.path}`} disabled={busy} className="opacity-0 group-focus-within/file:opacity-100 group-hover/file:opacity-100 [@media(hover:none)]:opacity-100" onClick={() => void undoOne(file.path)}>
                  <Undo2 size={12} strokeWidth={1.75} />
                </IconButton>
              )}
              {!gone && (
                <IconButton size="sm" label="Show in folder" className="opacity-0 group-focus-within/file:opacity-100 group-hover/file:opacity-100 [@media(hover:none)]:opacity-100" onClick={() => actions.show(outputs.undoId, file.path)}>
                  <ExternalLink size={12} strokeWidth={1.75} />
                </IconButton>
              )}
            </li>
          )
        })}
        {more > 0 && <li className="px-3 py-1 text-text-faint">and {more} more</li>}
      </ul>
      {said && (
        <p role="status" className="border-t border-border px-3 py-2 text-text-muted">
          {said}
        </p>
      )}
    </section>
  )
}
