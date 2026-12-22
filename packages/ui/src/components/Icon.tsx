import shared from '../../../../scstudios-ui/icons.svg?raw'
import own from '../icons-scterra.svg?raw'
import { cx } from '../cx'

/** The solid icons for places and things. Actions without one (back, close, copy) use Lucide's line icons. */
export type IconName =
  | 'settings' | 'history' | 'bookmarks' | 'downloads' | 'reading' | 'assistant' | 'briefs' | 'timer' | 'stats' | 'blocker' | 'passwords'
  | 'home' | 'tasks' | 'events' | 'notes' | 'streaks' | 'timetable' | 'calendar' | 'progression' | 'rewards'
  | 'terminal' | 'processes' | 'flags' | 'pause' | 'play' | 'plus' | 'tick'
  | 'highlights' | 'watching' | 'archive' | 'vpn' | 'ai'

/*
 * Drawn in place rather than through `<use href="icons.svg#…">`: an sc:// page and a page read from a
 * file can't share one address for the file, and its ids (settings, history) would clash with pages' own.
 */
const SHAPES = new Map([...`${shared}${own}`.matchAll(/<symbol id="([\w-]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)].map(([, id, box, shape]) => [id!, { box: box!, shape: shape! }]))

export const iconNames = (): string[] => [...SHAPES.keys()]

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const icon = SHAPES.get(name)
  if (!icon) return null
  // The shapes come from the two files above, built into the app: nothing a page or person wrote reaches this.
  return <svg aria-hidden data-icon={name} viewBox={icon.box} className={cx('sc-icon', className)} style={size === 18 ? undefined : { width: size, height: size }} dangerouslySetInnerHTML={{ __html: icon.shape }} />
}
