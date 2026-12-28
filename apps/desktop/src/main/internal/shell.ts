import { standaloneLooks, standaloneTokens } from '@scbrowser/ui/standalone'
import font from '../../../../../scstudios-ui/FamiljenGrotesk.woff2?inline'

// Lightweight pages can't resolve package @imports, so tokens are inlined and the font
// is embedded as a data URL.
const tokens = `${standaloneTokens()}\n${standaloneLooks()}`

/** A page with no app behind it: a heading, a sentence and what to press. */
export function pageShell(title: string, css: string, body: string): string {
  return /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
@font-face { font-family: 'Familjen Grotesk'; font-weight: 400 700; src: url(${font}) format('woff2'); }
${tokens}
html, body { height: 100%; margin: 0; }
body {
  display: grid;
  place-items: center;
  background: var(--sc-page);
  color: var(--sc-ink);
  font: var(--sc-weight-regular) var(--sc-text-base) / var(--sc-leading-normal) var(--sc-font-sans);
  -webkit-font-smoothing: antialiased;
}
main { display: grid; gap: var(--sc-space-4); justify-items: start; box-sizing: border-box; width: 100%; max-width: 560px; padding: 0 var(--sc-space-8); translate: 0 -8vh; }
h1 {
  margin: 0;
  font-size: var(--sc-text-display);
  font-weight: var(--sc-weight-semibold);
  letter-spacing: -0.03em;
  line-height: 1.1;
}
p { margin: 0; }
.quiet { color: var(--sc-ink-2); font-size: var(--sc-text-sm); overflow-wrap: anywhere; }
.quiet:empty { display: none; }
.actions { display: flex; flex-wrap: wrap; gap: var(--sc-space-2); margin-top: var(--sc-space-2); }
.btn {
  display: inline-flex;
  align-items: center;
  height: var(--sc-size-control);
  box-sizing: border-box;
  padding: 0 20px;
  border: 0;
  border-radius: var(--sc-radius-button);
  background: var(--sc-soft);
  color: var(--sc-on-accent-soft);
  font: inherit;
  font-weight: var(--sc-weight-semibold);
  text-decoration: none;
  cursor: pointer;
}
.btn:hover { background: var(--sc-soft-hover); }
.btn.primary { background: var(--sc-accent); color: var(--sc-on-accent); }
.btn.primary:hover { background: var(--sc-accent-hover); }
.btn:focus-visible { outline: 3px solid var(--sc-accent-ink); outline-offset: 2px; }
.btn[hidden] { display: none; }
${css}
</style>
</head>
<body>
${body}
</body>
</html>`
}
