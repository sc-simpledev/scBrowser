/**
 * A page's site as people say it: the host without `www.`, or the whole address when it has no
 * host (a file, a blank page) or can't be read as one.
 */
export const siteLabel = (url: string) => (URL.canParse(url) ? new URL(url).host.replace(/^www\./, '') || url : url)
