import { describe, expect, it } from 'vitest'
import { MAX_SYNCED_HISTORY, mergeEntries, mergeSettings, mergeSync, EMPTY_SYNC } from './sync'

describe('mergeEntries', () => {
  it('combines additions from both sides', () => {
    expect(mergeEntries({}, { a: 1 }, { b: 2 })).toEqual({ a: 1, b: 2 })
  })

  it('keeps a deletion from either side', () => {
    expect(mergeEntries({ a: 1, b: 2 }, { b: 2 }, { a: 1, b: 2 })).toEqual({ b: 2 })
    expect(mergeEntries({ a: 1, b: 2 }, { a: 1, b: 2 }, { b: 2 })).toEqual({ b: 2 })
  })

  it('takes the side that changed, and resolves when both did', () => {
    expect(mergeEntries({ a: 1 }, { a: 1 }, { a: 2 })).toEqual({ a: 2 })
    expect(mergeEntries({ a: 1 }, { a: 2 }, { a: 1 })).toEqual({ a: 2 })
    expect(mergeEntries({ a: 1 }, { a: 2 }, { a: 3 }, Math.max)).toEqual({ a: 3 })
  })

  it('keeps false and empty values', () => {
    expect(mergeEntries({}, { a: false, b: '' }, {})).toEqual({ a: false, b: '' })
  })

  it('is not confused by keys like __proto__', () => {
    expect(Object.keys(mergeEntries({}, JSON.parse('{"__proto__x":1,"constructor":2}'), {}))).toEqual(['__proto__x', 'constructor'])
  })
})

describe('mergeSync', () => {
  it('adds up history from both devices by the highest count and newest visit', () => {
    const merged = mergeSync(
      EMPTY_SYNC,
      { ...EMPTY_SYNC, history: { u: { title: 'Old', visitCount: 3, lastVisit: 10 } } },
      { ...EMPTY_SYNC, history: { u: { title: 'New', visitCount: 2, lastVisit: 20 } } }
    )
    expect(merged.history.u).toEqual({ title: 'New', visitCount: 3, lastVisit: 20 })
  })

  it('caps history by dropping the oldest', () => {
    const history = Object.fromEntries(Array.from({ length: MAX_SYNCED_HISTORY + 2 }, (_, i) => [`u${i}`, { title: '', visitCount: 1, lastVisit: i }]))
    const merged = mergeSync(EMPTY_SYNC, { ...EMPTY_SYNC, history }, EMPTY_SYNC)
    expect(Object.keys(merged.history)).toHaveLength(MAX_SYNCED_HISTORY)
    expect(merged.history.u0).toBeUndefined()
  })
})

describe('settings', () => {
  it('takes the change from whichever device made one, and this one’s when both did', () => {
    expect(mergeSettings({ accent: 'teal' }, { accent: 'teal' }, { accent: 'iris' }).settings).toEqual({ accent: 'iris' })
    expect(mergeSettings({ accent: 'teal' }, { accent: 'rose' }, { accent: 'teal' }).settings).toEqual({ accent: 'rose' })
    expect(mergeSettings({ accent: 'teal' }, { accent: 'rose' }, { accent: 'iris' }).settings).toEqual({ accent: 'rose' })
  })

  it('doesn’t pass on a default nobody chose, such as one an update has just brought (1.3.0)', () => {
    const { settings, own } = mergeSettings({}, { uiFont: 'familjen' }, { uiFont: 'mono' }, { untouched: ['uiFont'] })
    expect(settings).toEqual({ uiFont: 'mono' })
    expect(own).toEqual([])
    expect(mergeSettings({}, { uiFont: 'familjen' }, {}, { untouched: ['uiFont'] }).settings).toEqual({})
    // Set back to it by hand, it's a choice like any other.
    expect(mergeSettings({ uiFont: 'mono' }, { uiFont: 'familjen' }, { uiFont: 'mono' }).settings).toEqual({ uiFont: 'familjen' })
  })

  it('has the device that chose a setting put it back after an older version left it out, and no other', () => {
    const chose = mergeSettings({}, { uiFont: 'mono' }, {})
    expect(chose.own).toEqual(['uiFont'])
    const took = mergeSettings({}, { uiFont: 'familjen' }, { uiFont: 'mono' }, { untouched: ['uiFont'] })
    expect(mergeSettings(took.known, { uiFont: 'mono' }, {}, took).settings).toEqual({})
    expect(mergeSettings(chose.known, { uiFont: 'mono' }, {}, chose).settings).toEqual({ uiFont: 'mono' })
    // And it's remembered meanwhile, so a later change to it is still seen as one.
    expect(mergeSettings(took.known, { uiFont: 'mono' }, {}, took).known).toEqual({ uiFont: 'mono' })
  })
})

describe('bookmark groups', () => {
  const data = (groups: string[], placements: Record<string, string>) => ({ ...EMPTY_SYNC, groups: Object.fromEntries(groups.map((name) => [name, true as const])), placements })

  it('brings in groups from the other device', () => {
    const merged = mergeSync(EMPTY_SYNC, data(['Work'], {}), data(['Reading'], { 'https://a.example/': 'Reading' }))
    expect(Object.keys(merged.groups!).sort()).toEqual(['Reading', 'Work'])
    expect(merged.placements).toEqual({ 'https://a.example/': 'Reading' })
  })

  it('removes a group deleted on the other device', () => {
    const base = data(['Work'], {})
    expect(mergeSync(base, base, data([], {})).groups).toEqual({})
  })

  it('keeps groups when an older version rewrote the file without them', () => {
    const base = data(['Work'], { 'https://a.example/': 'Work' })
    const merged = mergeSync(base, base, EMPTY_SYNC)
    expect(merged.groups).toEqual({ Work: true })
    expect(merged.placements).toEqual({ 'https://a.example/': 'Work' })
  })
})
