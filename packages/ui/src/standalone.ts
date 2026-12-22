import shared from '../../../scstudios-ui/scstudios.css?raw'
import tokens from './tokens.css?raw'

/*
 * The colours, type and corners for a page that stands alone: an error page, a saved report. Those
 * can't reach the app's built stylesheet, so the values are written into the page itself.
 */

/** Everything between a rule's braces, for each rule whose selector is exactly `selector`. */
function blocks(css: string, selector: string): string[] {
  const found: string[] = []
  for (let at = css.indexOf(`${selector}{`); at !== -1; at = css.indexOf(`${selector}{`, at + 1)) found.push(css.slice(at + selector.length + 1, css.indexOf('}', at)))
  return found
}

const sharedDark = '[data-theme="dark"]'

/** One theme's own values, for a page the person has set to it whatever the browser's theme is. */
export const themeValues = (theme: 'light' | 'dark', sharedCss: string = shared): string => blocks(sharedCss, theme === 'dark' ? sharedDark : ':root')[0] ?? ''

const ownDark = ":root[data-theme='dark']"

export function standaloneTokens(sharedCss: string = shared, tokensCss: string = tokens): string {
  const own = tokensCss.replace(/^@import .*$/gm, '')
  const dark = [...blocks(sharedCss, sharedDark), ...blocks(own.replaceAll(`${ownDark} {`, `${ownDark}{`), ownDark).slice(0, 1)].join('\n')
  return [
    ...blocks(sharedCss, ':root').map((block) => `:root{${block}}`),
    `${sharedDark}{${blocks(sharedCss, sharedDark).join('\n')}}`,
    own,
    // A page scTerra doesn't tell which theme to use, such as a report opened later, follows the system.
    `@media (prefers-color-scheme: dark){:root:not([data-theme]){${dark}}}`
  ].join('\n')
}
