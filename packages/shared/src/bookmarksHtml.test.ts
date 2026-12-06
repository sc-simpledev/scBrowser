import { describe, expect, it } from 'vitest'
import { parseBookmarksHtml } from './bookmarksHtml'

describe('parseBookmarksHtml', () => {
  it('writes out named characters it knows and leaves the rest as they were', () => {
    const html = '<DL><p><DT><A HREF="https://example.com/">Tom &amp; Jerry &constructor; &toString;</A></DL>'
    expect(parseBookmarksHtml(html)).toEqual([{ url: 'https://example.com/', title: 'Tom & Jerry &constructor; &toString;', folder: [] }])
  })
})
