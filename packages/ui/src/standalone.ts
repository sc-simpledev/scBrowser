import shared from '../../../scstudios-ui/scstudios.css?raw'
import design from './design.css?raw'
import fonts from './fonts.css?raw'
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

/** The looks from sc://design, for a page built in the main process: the marks on its root pick one, as anywhere else. The fonts are the ones built into the app, served beside the page (internal/protocol.ts). */
export const standaloneLooks = (fontsCss: string = fonts, designCss: string = design): string => `${fontsCss.replace(/url\('[^']*\/([^'/]+\.woff2)'\)/g, "url('/assets/$1')")}\n${designCss}`

/**
 * Everything a look is drawn from, for a shadow root: an element there with the class `look` carries a
 * look's marks as a page's root does. Nothing of the page's own look reaches in, so several can be shown
 * side by side. (`:host()` would do without that element, but Chromium doesn't rank what's inside it as it should.)
 */
export const lookSheet = (sharedCss: string = shared, tokensCss: string = tokens, designCss: string = design): string => `${sharedCss.replace(/@font-face\{[^}]*\}/g, '')}\n${tokensCss.replace(/^@import .*$/gm, '')}\n${designCss}`.replaceAll(':root', '.look')
