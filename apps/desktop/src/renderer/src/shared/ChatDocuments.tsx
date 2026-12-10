import { FileText, TextCursorInput, X } from 'lucide-react'
import { PASTED_TEXT_NAME, splitDocuments, type AttachedDocument } from '@scbrowser/shared'

const kindOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? 'text').toUpperCase().slice(0, 4)
const sizeOf = (chars: number) => (chars < 1000 ? `${chars} characters` : `${Math.round(chars / 1000).toLocaleString()}k characters`)

function DocumentChip({ name, chars, cut, onRemove, onUnpaste }: { name: string; chars: number; cut?: boolean; onRemove?: () => void; onUnpaste?: () => void }) {
  return (
    <li className="flex h-11 max-w-60 min-w-0 items-center gap-2 rounded-md border border-border bg-surface pr-1 pl-2 text-xs">
      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-sm bg-surface-active text-text-muted">
        <FileText size={14} strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate text-text" title={name}>{name}</span>
        <span className="truncate text-2xs text-text-faint">
          {kindOf(name)} · {sizeOf(chars)}
          {cut ? ' · only the start' : ''}
        </span>
      </span>
      {onUnpaste && (
        // A long paste became a document; it can go back in the box as words, to change.
        <button type="button" aria-label="Put it in the box instead" title="Put it in the box instead" onClick={onUnpaste} className="grid size-6 shrink-0 place-items-center rounded-sm text-text-faint transition-colors hover:bg-surface-hover hover:text-text">
          <TextCursorInput size={12} strokeWidth={1.75} />
        </button>
      )}
      {onRemove && (
        <button type="button" aria-label={`Remove ${name}`} onClick={onRemove} className="grid size-6 shrink-0 place-items-center rounded-sm text-text-faint transition-colors hover:bg-surface-hover hover:text-text">
          <X size={12} strokeWidth={2} />
        </button>
      )}
    </li>
  )
}

/** Documents waiting to go with the message, in the box above the words, each with a remove button. */
export function DocumentStrip({ documents, onRemove, onUnpaste }: { documents: AttachedDocument[]; onRemove: (index: number) => void; onUnpaste?: (index: number) => void }) {
  if (documents.length === 0) return null
  return (
    <ul aria-label="Documents to send" className="flex flex-wrap gap-1.5">
      {documents.map((document, index) => (
        <DocumentChip key={`${document.name}-${index}`} name={document.name} chars={document.text.length} onRemove={() => onRemove(index)} {...(onUnpaste && document.name === PASTED_TEXT_NAME ? { onUnpaste: () => onUnpaste(index) } : {})} />
      ))}
    </ul>
  )
}

/** The documents a sent message carried, above its words. */
export function SentDocuments({ content }: { content: string }) {
  const { documents } = splitDocuments(content)
  if (documents.length === 0) return null
  return (
    <ul aria-label="Documents sent" className="flex flex-wrap justify-end gap-1.5">
      {documents.map((document, index) => (
        <DocumentChip key={`${document.name}-${index}`} name={document.name} chars={document.chars} cut={document.cut} />
      ))}
    </ul>
  )
}
