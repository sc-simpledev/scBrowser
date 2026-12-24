import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { migrate } from './database'
import { HistoryRepo } from './history'

const DAY = 86_400_000
const NOW = 1_800_000_000_000

let history: HistoryRepo

beforeEach(() => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  history = new HistoryRepo(db)
})

describe('HistoryRepo', () => {
  it('counts repeat visits and keeps the latest non-empty title', () => {
    history.recordVisit('https://example.com/', 'Example', NOW - DAY)
    history.recordVisit('https://example.com/', '', NOW)
    expect(history.search('example', 8, NOW)).toEqual([
      { url: 'https://example.com/', title: 'Example', visitCount: 2, lastVisit: NOW }
    ])
  })

  it('gives no top sites, rather than every one, for a negative count', () => {
    history.recordVisit('https://a.example/', 'A', NOW)
    history.recordVisit('https://b.example/', 'B', NOW)
    expect(history.top(-1)).toEqual([])
    expect(history.top(1)).toHaveLength(1)
  })

  it('ignores internal and non-web URLs', () => {
    history.recordVisit('sc://newtab/')
    history.recordVisit('file:///etc/passwd')
    expect(history.search('e')).toEqual([])
  })

  it('matches titles as well as URLs', () => {
    history.recordVisit('https://news.ycombinator.com/', 'Hacker News', NOW)
    expect(history.search('hacker', 8, NOW).map((e) => e.url)).toEqual(['https://news.ycombinator.com/'])
    // By its words in any order, some in the address and some in the title.
    expect(history.search('news  hacker', 8, NOW).map((e) => e.url)).toEqual(['https://news.ycombinator.com/'])
    expect(history.search('hacker olds', 8, NOW)).toEqual([])
  })

  it('ranks address-prefix matches first, then by frecency', () => {
    history.recordVisit('https://blog.dev/github-tips', 'Tips', NOW)
    for (let i = 0; i < 5; i++) history.recordVisit('https://docs.dev/about-github', 'Docs', NOW)
    history.recordVisit('https://www.github.com/', 'GitHub', NOW - 30 * DAY)
    expect(history.search('github', 8, NOW).map((e) => e.url)).toEqual([
      'https://www.github.com/',
      'https://docs.dev/about-github',
      'https://blog.dev/github-tips'
    ])
  })

  it('finds titles beyond ASCII whatever their case, as typed or in lower case', () => {
    history.recordVisit('https://news.example.ru/', 'Москва новости', NOW)
    history.recordVisit('https://example.de/about', 'Über uns', NOW - DAY)
    history.recordVisit('https://example.org/', 'Plain page', NOW - 2 * DAY)
    for (const typed of ['москва', 'Москва', 'МОСКВА']) expect(history.list(typed, 10, 0).map((e) => e.url)).toEqual(['https://news.example.ru/'])
    for (const typed of ['über', 'Über']) expect(history.search(typed, 8, NOW).map((e) => e.url)).toEqual(['https://example.de/about'])
    expect(history.searchTerms(['ÜBER'], null, null).map((e) => e.url)).toEqual(['https://example.de/about'])
    // Plain ASCII searches still ignore case, and the wildcards stay literal on the folded path too.
    expect(history.list('PLAIN', 10, 0).map((e) => e.url)).toEqual(['https://example.org/'])
    expect(history.list('über%', 10, 0)).toEqual([])
  })

  it('lists pages with every word searched for, in any order', () => {
    history.recordVisit('https://shop.example/orders/7', 'Your order of green tea', NOW)
    history.recordVisit('https://tea.example/', 'Green leaves', NOW - DAY)
    history.recordVisit('https://news.example.ru/', 'Новости Москвы', NOW - 2 * DAY)
    expect(history.list('tea order', 10, 0).map((e) => e.url)).toEqual(['https://shop.example/orders/7'])
    expect(history.list(' GREEN  tea ', 10, 0).map((e) => e.url)).toEqual(['https://shop.example/orders/7', 'https://tea.example/'])
    expect(history.list('example москвы', 10, 0).map((e) => e.url)).toEqual(['https://news.example.ru/'])
    expect(history.list('', 2, 1)).toHaveLength(2)
  })

  it('treats LIKE wildcards in the query literally', () => {
    history.recordVisit('https://a.dev/100%', 'Percent', NOW)
    history.recordVisit('https://b.dev/1000', 'Other', NOW)
    expect(history.search('100%', 8, NOW).map((e) => e.url)).toEqual(['https://a.dev/100%'])
  })
})
