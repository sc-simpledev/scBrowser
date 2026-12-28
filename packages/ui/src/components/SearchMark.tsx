import marks from '../icons-search.svg?raw'
import { cx } from '../cx'

const SHAPES = new Map([...marks.matchAll(/<symbol id="([\w-]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)].map(([, id, box, shape]) => [id!, { box: box!, shape: shape! }]))

export const searchMarks = (): string[] => [...SHAPES.keys()]

/**
 * Where a search goes, as a picture: a search engine's or a well-known site's own mark, else the site's icon,
 * else the first letter of its name. It says nothing by itself, so its name goes on whatever it's in.
 */
export function SearchMark({ mark, icon, name, size = 18, className }: { mark: string | null; icon?: string | null; name: string; size?: number; className?: string }) {
  const known = mark ? SHAPES.get(mark) : undefined
  // The shapes come from the file above, built into the app: nothing a page or person wrote reaches this.
  if (known) return <svg aria-hidden data-search-mark={mark} viewBox={known.box} width={size} height={size} className={cx('sc-search-mark shrink-0', className)} dangerouslySetInnerHTML={{ __html: known.shape }} />
  if (icon) return <img src={icon} alt="" data-search-mark="icon" draggable={false} width={size} height={size} className={cx('shrink-0 object-contain', className)} />
  return (
    <span aria-hidden data-search-mark="letter" style={{ width: size, height: size, fontSize: size * 0.68 }} className={cx('grid shrink-0 place-items-center rounded-xs bg-accent-soft leading-none font-semibold text-on-accent-soft', className)}>
      {(/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '·').toUpperCase()}
    </span>
  )
}
