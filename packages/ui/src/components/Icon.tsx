import {
  Archive, BookOpen, Bookmark, Bot, CalendarCheck, CalendarDays, ChartColumn, Check, ClipboardList, Clock, Cpu, Download, Eye, Flag, Flame, Gift, Highlighter,
  History as HistoryLine, House, KeyRound, MessageCircle, Newspaper, OctagonMinus, Palette, Pause, Play, Plus, Settings, ShieldPlus, SquareTerminal, StickyNote, Timer, TrendingUp, type LucideIcon
} from 'lucide-react'
import shared from '../../../../scstudios-ui/icons.svg?raw'
import own from '../icons-scterra.svg?raw'
import { cx } from '../cx'
import { useMark } from '../mark'

/** The solid icons for places and things. Actions without one (back, close, copy) use Lucide's line icons. */
export type IconName =
  | 'settings' | 'history' | 'bookmarks' | 'downloads' | 'reading' | 'assistant' | 'briefs' | 'timer' | 'stats' | 'blocker' | 'passwords'
  | 'home' | 'tasks' | 'events' | 'notes' | 'streaks' | 'timetable' | 'calendar' | 'progression' | 'rewards'
  | 'terminal' | 'processes' | 'flags' | 'pause' | 'play' | 'plus' | 'tick'
  | 'highlights' | 'watching' | 'archive' | 'vpn' | 'ai' | 'design'

/** Solid shapes, or the outlines picked at sc://design. */
export type IconLook = 'solid' | 'line' | 'two-tone'

/*
 * Drawn in place rather than through `<use href="icons.svg#…">`: an sc:// page and a page read from a
 * file can't share one address for the file, and its ids (settings, history) would clash with pages' own.
 */
const SHAPES = new Map([...`${shared}${own}`.matchAll(/<symbol id="([\w-]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)].map(([, id, box, shape]) => [id!, { box: box!, shape: shape! }]))

/** The same places and things in outline, from the set everything without a solid icon already uses. */
const LINES: Record<IconName, LucideIcon> = {
  settings: Settings, history: HistoryLine, bookmarks: Bookmark, downloads: Download, reading: BookOpen, assistant: MessageCircle, briefs: Newspaper, timer: Timer, stats: ChartColumn, blocker: OctagonMinus, passwords: KeyRound,
  home: House, tasks: ClipboardList, events: CalendarCheck, notes: StickyNote, streaks: Flame, timetable: Clock, calendar: CalendarDays, progression: TrendingUp, rewards: Gift,
  terminal: SquareTerminal, processes: Cpu, flags: Flag, pause: Pause, play: Play, plus: Plus, tick: Check,
  highlights: Highlighter, watching: Eye, archive: Archive, vpn: ShieldPlus, ai: Bot, design: Palette
}

export const iconNames = (): string[] => [...SHAPES.keys()]

/** `look` draws it one way whatever the person picked, as in a picture of each. */
export function Icon({ name, size = 18, className, look }: { name: IconName; size?: number; className?: string; look?: IconLook }) {
  const picked = useMark('data-icons')
  const icon = SHAPES.get(name)
  if (!icon) return null
  const drawn = look ?? picked
  if (drawn === 'line' || drawn === 'two-tone') {
    const Line = LINES[name]
    return <Line aria-hidden data-icon={name} size={size} className={cx('sc-icon-line shrink-0', className)} />
  }
  // The shapes come from the two files above, built into the app: nothing a page or person wrote reaches this.
  return <svg aria-hidden data-icon={name} viewBox={icon.box} className={cx('sc-icon', className)} style={size === 18 ? undefined : { width: size, height: size }} dangerouslySetInnerHTML={{ __html: icon.shape }} />
}
