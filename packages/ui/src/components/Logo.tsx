import drawn from '../../../../scstudios-ui/logos/scterra/logo.svg?raw'
import marks from '../../../../scstudios-ui/logos.svg?raw'
import { cx } from '../cx'

/*
 * scTerra's logo, from the files in scstudios-ui/logos/scterra. Its colours are never changed: there is
 * one set for light places and one for dark (`logo-on-dark.svg`), which tokens.css holds and the theme
 * picks. `on` says which the logo is over where that isn't the theme's, such as someone's own picture.
 */
const MARK = /<symbol id="scterra" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/.exec(marks)!
const [, BOX, SHAPES] = /<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/.exec(drawn)!
/** Drawn in this order: the land, the tile, then the name. tokens.test.ts holds their colours to the file's. */
const PARTS = ['--sc-logo', '--sc-logo-tile', '--sc-logo-name']
let part = 0
const NAMED = SHAPES!.replace(/fill="#[0-9a-f]{6}"/g, () => `fill="var(${PARTS[Math.min(part++, PARTS.length - 1)]})"`)

interface LogoProps {
  /** Its height, in pixels. The mark is never drawn under 24. */
  size?: number
  on?: 'light' | 'dark'
  className?: string
  /** Read out in place of the picture. Without it the logo is only decoration, as beside the name in words. */
  label?: string
}

const named = (label?: string) => (label ? ({ role: 'img', 'aria-label': label } as const) : ({ 'aria-hidden': true } as const))

/** The mark alone. */
export function LogoMark({ size = 26, on, className, label }: LogoProps) {
  return <svg {...named(label)} data-logo-on={on} viewBox={MARK[1]} width={size} height={size} className={cx('block shrink-0', className)} dangerouslySetInnerHTML={{ __html: MARK[2]! }} />
}

/** The mark and the name. */
export function Logo({ size = 40, on, className, label = 'scTerra' }: LogoProps) {
  const [, , width, height] = BOX!.split(' ').map(Number)
  return <svg {...named(label)} data-logo-on={on} viewBox={BOX} width={(size * width!) / height!} height={size} className={cx('block shrink-0', className)} dangerouslySetInnerHTML={{ __html: NAMED }} />
}
