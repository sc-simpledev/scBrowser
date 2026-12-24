import { droppedLink, type DroppedLink } from '@scbrowser/shared'

/** Whether something being dragged is a link. Which one can only be read once it's dropped. */
export const hasLink = (data: DataTransfer | null) => !!data?.types.includes('text/uri-list')

/** What to say will happen to it: the page chooses what it allows, and anything else is turned away. */
export const linkEffect = (data: DataTransfer): 'copy' | 'link' | 'move' => {
  const allowed = data.effectAllowed.toLowerCase()
  return allowed === 'all' || allowed === 'uninitialized' || allowed.includes('copy') ? 'copy' : allowed.includes('link') ? 'link' : 'move'
}

export function linkIn(data: DataTransfer): DroppedLink | null {
  // Parsed apart from this page, so nothing in it runs or loads.
  const link = new DOMParser().parseFromString(data.getData('text/html'), 'text/html').querySelector('a[href]')
  const title = link?.textContent?.trim() || link?.querySelector('img[alt]')?.getAttribute('alt') || link?.getAttribute('title') || ''
  return droppedLink({ list: data.getData('text/uri-list'), plain: data.getData('text/plain'), anchor: link ? { url: link.getAttribute('href')!, title } : null })
}
