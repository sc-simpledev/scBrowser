import { describe, expect, it } from 'vitest'
import { ALL_MARKS, DEFAULT_LOOK, GRAPHITE, isSavedLooks, knownLook, LOOK_CHOICES, LOOK_KEYS, LOOK_MARKS, LOOK_PRESETS, lookMarks, lookOf, MAX_SAVED_LOOKS, ownShade, presetOf, sameLook, type Look, type LookChoiceKey } from './design'
import { matchPalette, SETTING_COMMANDS, settingCommandPatch } from './settingCommands'
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings'
import { LOCAL_SETTINGS } from './sync'

const plain = { ...DEFAULT_LOOK, performanceMode: false }
const keys = Object.keys(LOOK_CHOICES) as LookChoiceKey[]

describe('looks', () => {
  it('starts as scTerra always looked, which leaves no mark but its accent', () => {
    for (const key of keys) expect(LOOK_CHOICES[key][0].id).toBe(DEFAULT_LOOK[key])
    expect(lookMarks(plain)).toEqual({ marks: { 'data-accent': 'teal' }, values: {} })
    expect(lookOf(DEFAULT_SETTINGS)).toEqual(DEFAULT_LOOK)
    expect(presetOf(DEFAULT_SETTINGS)?.id).toBe('scspace')
  })

  it('writes a mark for everything else, and only ones a page knows to take off again', () => {
    for (const { look } of LOOK_PRESETS) for (const mark of Object.keys(lookMarks({ ...look, performanceMode: true }).marks)) expect(ALL_MARKS).toContain(mark)
    for (const key of keys) for (const { id } of LOOK_CHOICES[key].slice(1)) expect(lookMarks({ ...plain, [key]: id }).marks[LOOK_MARKS[key]]).toBe(id)
  })

  it('has ready-made looks that are whole, valid, and unlike each other', () => {
    for (const { look } of LOOK_PRESETS) {
      expect(Object.keys(look).sort()).toEqual([...LOOK_KEYS].sort())
      expect(sanitizeSettings(look)).toEqual(look)
    }
    for (const [at, { look }] of LOOK_PRESETS.entries()) expect(LOOK_PRESETS.findIndex((other) => sameLook(other.look, look))).toBe(at)
    // Between them, every choice there is for the shapes gets shown off somewhere.
    for (const key of ['uiCorners', 'uiButtons', 'uiIcons', 'uiPanels', 'newTabLayout', 'assistantLook'] as const) for (const { id } of LOOK_CHOICES[key]) expect(LOOK_PRESETS.some(({ look }) => look[key] === id), `${key} ${id}`).toBe(true)
  })

  it('takes a colour of one’s own by hue and strength, no stronger than its own accents, and knows a grey', () => {
    expect(ownShade('#1b7479')).toMatchObject({ grey: false })
    expect(ownShade('#1b7479').hue).toBeCloseTo(200, -1)
    expect(ownShade('#ff0000').chroma).toBe(0.13)
    for (const grey of [GRAPHITE, '#000000', '#ffffff', '#808080']) expect(ownShade(grey).grey).toBe(true)
    expect(lookMarks({ ...plain, ownAccent: '#ff0000' })).toEqual({ marks: { 'data-accent': 'own' }, values: { '--sc-own-hue': '29.2', '--sc-own-chroma': '0.13' } })
    expect(lookMarks({ ...plain, ownAccent: GRAPHITE }).marks['data-accent']).toBe('grey')
    // Whatever got past the settings' own check never reaches a page's style.
    expect(lookMarks({ ...plain, ownAccent: 'red;}' })).toEqual(lookMarks(plain))
  })

  it('keeps out anything that isn’t a look', () => {
    expect(sanitizeSettings({ uiFont: 'comic', uiCorners: 3, ownAccent: '#12', newTabLayout: 'constructor' })).toEqual({})
    const saved = { name: 'Mine', look: DEFAULT_LOOK }
    expect(isSavedLooks([saved])).toBe(true)
    expect(isSavedLooks([saved, saved])).toBe(false)
    expect(isSavedLooks([{ ...saved, name: '  ' }])).toBe(false)
    expect(isSavedLooks([{ ...saved, look: { ...DEFAULT_LOOK, extra: { deep: 1 } } }])).toBe(false)
    expect(isSavedLooks([{ ...saved, look: { '"><script>': 'x' } }])).toBe(false)
    expect(isSavedLooks([{ ...saved, look: ['teal'] }])).toBe(false)
    expect(isSavedLooks([null])).toBe(false)
    expect(isSavedLooks(Array.from({ length: MAX_SAVED_LOOKS + 1 }, (_, at) => ({ ...saved, name: String(at) })))).toBe(false)
  })

  it('keeps a look saved by a later version, and puts on what it knows of it', () => {
    const later = { accent: 'iris', uiFont: 'a-new-one', uiCorners: 'square', newChoice: 'yes' }
    expect(isSavedLooks([{ name: 'Later', look: later }])).toBe(true)
    expect(sanitizeSettings({ savedLooks: [{ name: 'Later', look: later }] })).toEqual({ savedLooks: [{ name: 'Later', look: later }] })
    expect(knownLook(later as unknown as Look)).toEqual({ ...DEFAULT_LOOK, accent: 'iris', uiCorners: 'square' })
    for (const { look } of LOOK_PRESETS) expect(knownLook(look)).toEqual(look)
  })

  it('goes along to the person’s other computers', () => {
    for (const key of [...LOOK_KEYS, 'savedLooks'] as const) expect(LOCAL_SETTINGS).not.toContain(key)
  })
})

describe('looks in Ctrl K', () => {
  it('puts on a whole look, and an accent takes the place of a colour of one’s own', () => {
    expect(settingCommandPatch('set:look=paper', DEFAULT_SETTINGS)).toEqual(LOOK_PRESETS.find(({ id }) => id === 'paper')!.look)
    expect(settingCommandPatch('set:accent="iris"', { ...DEFAULT_SETTINGS, ownAccent: '#ff0000' })).toEqual({ accent: 'iris', ownAccent: '' })
    for (const { patch } of SETTING_COMMANDS) expect(sanitizeSettings(patch)).toEqual(patch)
    expect(new Set(SETTING_COMMANDS.map(({ id }) => id)).size).toBe(SETTING_COMMANDS.length)
  })

  it('finds them by what other browsers call them', () => {
    const labels = (query: string) => matchPalette(query).map(({ label }) => label)
    expect(labels('accent iris')).toContain('Tint colour: Iris')
    expect(labels('theme paper')).toContain('Look: Paper')
    expect(labels('appearance')[0]).toContain('Design')
    expect(labels('buttons pill')).toContain('Buttons: Pill')
  })
})
