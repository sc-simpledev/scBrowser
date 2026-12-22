import { FileText, TextCursorInput, X } from 'lucide-react'
import { cx, IconButton } from '@scbrowser/ui'
import { PASTED_TEXT_NAME, splitDocuments, type AttachedDocument } from '@scbrowser/shared'
import { ATTACHED } from './chatLook'

const kindOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? 'text').toUpperCase().slice(0, 4)
const sizeOf = (chars: number) => (chars < 1000 ? `${chars} characters` : `${Math.round(chars / 1000).toLocaleString()}k characters`)

function DocumentChip({ name, chars, cut, onRemove, onUnpaste }: { name: string; chars: number; cut?: boolean; onRemove?: () => void; onUnpaste?: () => void }) {
  return (
    <li className={cx(ATTACHED, 'h-13 pr-1.5 pl-2.5')}>
      <FileText aria-hidden size={18} className="shrink-0 text-ink-nav" />
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-medium" title={name}>
          {name}
        </span>
        <span className="truncate text-xs text-ink-2">
          {kindOf(name)} · {sizeOf(chars)}
          {cut ? ' · only the start' : ''}
        </span>
      </span>
      {onUnpaste && (
        // A long paste became a document; it can go back in the box as words, to change.
        <IconButton size="sm" label="Put it in the box instead" onClick={onUnpaste}>
          <TextCursorInput size={14} />
        </IconButton>
      )}
      {onRemove && (
        <IconButton size="sm" label={`Remove ${name}`} onClick={onRemove}>
          <X size={14} />
        </IconButton>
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
