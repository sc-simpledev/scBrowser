import { pageShell } from './shell'

/**
 * What an sc:// address that isn't one of scTerra's pages shows, and a reader article that has
 * gone: a page in the same style as the rest, rather than a bare line of text.
 */
export function missingPage(kind: 'page' | 'article'): string {
  const [title, said] =
    kind === 'article'
      ? ['This article has gone', 'Reader view keeps an article only while its tab is open. Open the page again for a fresh copy.']
      : ['There’s no page here', 'This isn’t one of scTerra’s pages. Its own pages are listed in the menu of Settings.']
  // The address is only ever set as text, from the page's own location.
  const body = `<main>
  <h1>${title}</h1>
  <p>${said}</p>
  ${kind === 'page' ? '<p id="address" class="quiet"></p>' : ''}
  <div class="actions">
    <a class="btn primary sc-btn sc-btn--primary" href="sc://newtab/">New tab</a>
    <a class="btn sc-btn" href="sc://settings/">Settings</a>
  </div>
</main>
${kind === 'page' ? `<script>document.getElementById('address').textContent = location.href.replace(/\\/$/, '')</script>` : ''}`
  return pageShell(title, '', body)
}
