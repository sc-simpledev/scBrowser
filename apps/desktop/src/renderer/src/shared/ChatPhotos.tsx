import { X } from 'lucide-react'
import { isChatImage, MAX_CHAT_IMAGE_CHARS } from '@scbrowser/shared'

/** The longest side a photo is sent at: larger ones are scaled down, as models read them at about this size anyway. */
const LONGEST_SIDE = 1568

const asDataUrl = (blob: Blob) =>
  new Promise<string | null>((done) => {
    const reader = new FileReader()
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => done(null)
    reader.readAsDataURL(blob)
  })

/**
 * A photo as a data address a model takes: PNG, JPEG or WebP under the size limit. Anything larger,
 * or another kind Chromium can draw (GIF, BMP, AVIF), is redrawn smaller as a JPEG. Null if it can't be read.
 */
export async function readPhoto(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  try {
    const small = Math.max(bitmap.width, bitmap.height) <= LONGEST_SIDE
    if (small && /^image\/(png|jpeg|webp)$/.test(file.type)) {
      const url = await asDataUrl(file)
      if (isChatImage(url)) return url
    }
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return null
    // A see-through picture would turn black as a JPEG.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.85, 0.7, 0.5]) {
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.length <= MAX_CHAT_IMAGE_CHARS && isChatImage(url)) return url
    }
    return null
  } finally {
    bitmap.close()
  }
}

/** Photos waiting to go with the message, as small squares in the box, each with a remove button. */
export function PhotoStrip({ photos, onRemove }: { photos: string[]; onRemove: (index: number) => void }) {
  if (photos.length === 0) return null
  return (
    <ul aria-label="Photos to send" className="flex flex-wrap gap-1.5">
      {photos.map((url, index) => (
        <li key={index} className="group relative size-14 shrink-0 overflow-hidden rounded-md border border-border bg-surface">
          <img src={url} alt={`Photo ${index + 1}`} className="size-full object-cover" />
          <button
            type="button"
            aria-label={`Remove photo ${index + 1}`}
            onClick={() => onRemove(index)}
            className="absolute top-1 right-1 grid size-5 place-items-center rounded-sm bg-surface/90 text-text opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <X size={11} strokeWidth={2.25} />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Photos a sent message carried: the pictures while the chat is open, or how many there were once it's reopened. */
export function SentPhotos({ photos, count }: { photos?: string[]; count?: number }) {
  if (photos?.length) {
    return (
      <ul aria-label="Photos sent" className="flex flex-wrap justify-end gap-1.5">
        {photos.map((url, index) => (
          <li key={index} className="size-24 shrink-0 overflow-hidden rounded-md border border-border bg-surface">
            <img src={url} alt={`Photo ${index + 1}`} className="size-full object-cover" />
          </li>
        ))}
      </ul>
    )
  }
  if (!count) return null
  return <p className="text-2xs text-text-faint">{count === 1 ? '1 photo' : `${count} photos`} (not kept with the chat)</p>
}
