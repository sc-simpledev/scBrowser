import { ACCENTS, type AccentId } from './privacy'
import type { Settings } from './settings'
import { hueOf } from './siteColour'

/*
 * How scTerra looks, as the person set it at sc://design. Each choice is a setting of its own, so it
 * syncs, exports and resets like any other. A page is told by marks on its root element (`lookMarks`),
 * which packages/ui/src/design.css draws from; the default of each leaves no mark, so the look scTerra
 * comes with is tokens.css alone.
 */

export interface LookOption<Id extends string = string> {
  id: Id
  name: string
  /** What it is, in a few words, under its name. */
  hint: string
}

export const FONTS = [
  { id: 'familjen', name: 'Familjen Grotesk', hint: 'scTerra’s own' },
  { id: 'geist', name: 'Geist', hint: 'Plain and even' },
  { id: 'onest', name: 'Onest', hint: 'Open and friendly' },
  { id: 'nunito', name: 'Nunito', hint: 'Rounded' },
  { id: 'atkinson', name: 'Atkinson Hyperlegible', hint: 'Made to be easy to read' },
  { id: 'newsreader', name: 'Newsreader', hint: 'Like a newspaper' },
  { id: 'mono', name: 'Geist Mono', hint: 'Every letter the same width' },
  { id: 'system', name: 'Your system’s', hint: 'What your other apps use' }
] as const satisfies readonly LookOption[]

export const CORNERS = [
  { id: 'one-square', name: 'One square', hint: 'Square at the top left, round at the rest' },
  { id: 'round', name: 'Round', hint: 'All four round' },
  { id: 'square', name: 'Square', hint: 'No rounding' }
] as const satisfies readonly LookOption[]

export const BUTTONS = [
  { id: 'filled', name: 'Filled', hint: 'Solid colour' },
  { id: 'pill', name: 'Pill', hint: 'Fully rounded ends' },
  { id: 'outlined', name: 'Outlined', hint: 'A line, no fill' },
  { id: 'gradient', name: 'Gradient', hint: 'One colour into the next' },
  { id: 'raised', name: 'Raised', hint: 'Lifted on a shadow' }
] as const satisfies readonly LookOption[]

export const ICON_LOOKS = [
  { id: 'solid', name: 'Solid', hint: 'Filled shapes' },
  { id: 'line', name: 'Line', hint: 'Drawn in outline' },
  { id: 'two-tone', name: 'Two-tone', hint: 'Outlines with a light fill' }
] as const satisfies readonly LookOption[]

export const PANELS = [
  { id: 'flat', name: 'Flat', hint: 'A pale fill' },
  { id: 'outlined', name: 'Outlined', hint: 'A thin line round each' },
  { id: 'raised', name: 'Raised', hint: 'A big, soft shadow' },
  { id: 'gradient', name: 'Gradient', hint: 'A wash of your tint' },
  { id: 'glass', name: 'Glass', hint: 'See-through, on scTerra’s own pages' }
] as const satisfies readonly LookOption[]

export const PAGE_NAVS = [
  { id: 'sidebar', name: 'Sidebar', hint: 'Names down the side' },
  { id: 'icons', name: 'Icons', hint: 'A narrow column of icons' },
  { id: 'top', name: 'Top bar', hint: 'Along the top of the page' }
] as const satisfies readonly LookOption[]

export const SPACINGS = [
  { id: 'comfortable', name: 'Comfortable', hint: 'Room round everything' },
  { id: 'compact', name: 'Compact', hint: 'More on the screen' }
] as const satisfies readonly LookOption[]

export const NEW_TAB_LAYOUTS = [
  { id: 'stack', name: 'Stack', hint: 'One under another, in the middle' },
  { id: 'dashboard', name: 'Dashboard', hint: 'Widgets in three columns' },
  { id: 'split', name: 'Split', hint: 'Search on the left, widgets on the right' },
  { id: 'quiet', name: 'Quiet', hint: 'Search alone, the rest a press away' }
] as const satisfies readonly LookOption[]

export const ASSISTANT_LOOKS = [
  { id: 'open', name: 'Open', hint: 'Replies straight on the page' },
  { id: 'bubbles', name: 'Bubbles', hint: 'Like messages to a friend' },
  { id: 'cards', name: 'Cards', hint: 'Each reply on a card' },
  { id: 'compact', name: 'Compact', hint: 'Smaller, closer together' }
] as const satisfies readonly LookOption[]

export const BRIEF_LOOKS = [
  { id: 'article', name: 'Article', hint: 'One column to read down' },
  { id: 'newspaper', name: 'Newspaper', hint: 'A headline over columns' },
  { id: 'cards', name: 'Cards', hint: 'Each part on a card' },
  { id: 'notebook', name: 'Notebook', hint: 'On lined paper' }
] as const satisfies readonly LookOption[]

type Id<List extends readonly LookOption[]> = List[number]['id']

/** The settings that are choices from a list, and what each may be, its default first. */
export const LOOK_CHOICES = {
  uiFont: FONTS,
  uiCorners: CORNERS,
  uiButtons: BUTTONS,
  uiIcons: ICON_LOOKS,
  uiPanels: PANELS,
  pageNav: PAGE_NAVS,
  pageSpacing: SPACINGS,
  newTabLayout: NEW_TAB_LAYOUTS,
  assistantLook: ASSISTANT_LOOKS,
  briefLook: BRIEF_LOOKS
} as const

export type LookChoiceKey = keyof typeof LOOK_CHOICES
export type LookChoices = { [Key in LookChoiceKey]: Id<(typeof LOOK_CHOICES)[Key]> }

export type PageNavId = LookChoices['pageNav']
export type NewTabLayoutId = LookChoices['newTabLayout']
export type AssistantLookId = LookChoices['assistantLook']
export type BriefLookId = LookChoices['briefLook']

/** What each is called where it's named, as at sc://design and in Ctrl K. */
export const LOOK_NAMES: Record<LookChoiceKey, string> = {
  uiFont: 'Font',
  uiCorners: 'Corners',
  uiButtons: 'Buttons',
  uiIcons: 'Icons',
  uiPanels: 'Panels',
  pageNav: 'Menu on scTerra’s pages',
  pageSpacing: 'Spacing',
  newTabLayout: 'New tab layout',
  assistantLook: 'Assistant',
  briefLook: 'Briefs'
}

export const isLookChoice = (key: LookChoiceKey, value: unknown): boolean => LOOK_CHOICES[key].some(({ id }) => id === value)

/** A whole look: the tint, and every choice above. */
export interface Look extends LookChoices {
  accent: AccentId
  /** The person's own tint, as `#rrggbb`, in place of `accent`. Empty: none. */
  ownAccent: string
  accentTint: boolean
}

export const LOOK_KEYS = ['accent', 'ownAccent', 'accentTint', ...(Object.keys(LOOK_CHOICES) as LookChoiceKey[])] as const satisfies readonly (keyof Look)[]

export const DEFAULT_LOOK: Look = {
  accent: 'teal',
  ownAccent: '',
  accentTint: false,
  uiFont: 'familjen',
  uiCorners: 'one-square',
  uiButtons: 'filled',
  uiIcons: 'solid',
  uiPanels: 'flat',
  pageNav: 'sidebar',
  pageSpacing: 'comfortable',
  newTabLayout: 'stack',
  assistantLook: 'open',
  briefLook: 'article'
}

/** Grey, offered beside the accents. It's an own colour as far as settings go, so an older scTerra it syncs to keeps its own. */
export const GRAPHITE = '#6b7078'

export interface LookPreset {
  id: string
  name: string
  hint: string
  look: Look
}

/** Ready-made looks. Each sets everything in `Look` and nothing else: light or dark, where tabs are and what's on a new tab stay the person's. */
export const LOOK_PRESETS: LookPreset[] = [
  { id: 'scspace', name: 'scSpace', hint: 'The look scTerra comes with', look: DEFAULT_LOOK },
  {
    id: 'paper',
    name: 'Paper',
    hint: 'Newsprint, thin lines and warm ink',
    look: { ...DEFAULT_LOOK, accent: 'ember', uiFont: 'newsreader', uiCorners: 'square', uiButtons: 'outlined', uiIcons: 'line', uiPanels: 'outlined', assistantLook: 'open', briefLook: 'newspaper' }
  },
  {
    id: 'pebble',
    name: 'Pebble',
    hint: 'Soft, round and friendly',
    look: { ...DEFAULT_LOOK, accent: 'rose', accentTint: true, uiFont: 'nunito', uiCorners: 'round', uiButtons: 'pill', uiIcons: 'two-tone', assistantLook: 'bubbles', briefLook: 'cards' }
  },
  {
    id: 'console',
    name: 'Console',
    hint: 'Square, tight and typed',
    look: { ...DEFAULT_LOOK, accent: 'forest', uiFont: 'mono', uiCorners: 'square', uiButtons: 'outlined', uiIcons: 'line', uiPanels: 'outlined', pageNav: 'icons', pageSpacing: 'compact', newTabLayout: 'dashboard', assistantLook: 'compact' }
  },
  {
    id: 'graphite',
    name: 'Graphite',
    hint: 'Grey, with nothing in the way',
    look: { ...DEFAULT_LOOK, ownAccent: GRAPHITE, uiFont: 'geist', uiCorners: 'round', uiIcons: 'line', newTabLayout: 'quiet' }
  },
  {
    id: 'aurora',
    name: 'Aurora',
    hint: 'Gradients all the way through',
    look: { ...DEFAULT_LOOK, accent: 'iris', accentTint: true, uiFont: 'onest', uiCorners: 'round', uiButtons: 'gradient', uiIcons: 'two-tone', uiPanels: 'gradient', newTabLayout: 'split', assistantLook: 'cards', briefLook: 'cards' }
  },
  {
    id: 'glass',
    name: 'Glass',
    hint: 'See-through panels and pills',
    look: { ...DEFAULT_LOOK, accent: 'ocean', uiFont: 'geist', uiCorners: 'round', uiButtons: 'pill', uiIcons: 'line', uiPanels: 'glass', pageNav: 'top', newTabLayout: 'dashboard', assistantLook: 'bubbles' }
  },
  {
    id: 'clear',
    name: 'Clear',
    hint: 'Plain shapes, and letters made to be told apart',
    look: { ...DEFAULT_LOOK, accent: 'ocean', uiFont: 'atkinson', uiCorners: 'round', uiButtons: 'raised', uiPanels: 'raised', assistantLook: 'cards' }
  }
]

/** The look in some settings, and nothing else of them. */
export const lookOf = (settings: Look): Look => Object.fromEntries(LOOK_KEYS.map((key) => [key, settings[key]])) as unknown as Look

export const sameLook = (one: Look, other: Look): boolean => LOOK_KEYS.every((key) => one[key] === other[key])

export const presetOf = (settings: Look): LookPreset | null => LOOK_PRESETS.find(({ look }) => sameLook(look, settings)) ?? null

const HEX = /^#[0-9a-f]{6}$/i
export const isOwnAccent = (value: unknown): value is string => value === '' || (typeof value === 'string' && HEX.test(value))

/** A look the person made and named. */
export interface SavedLook {
  name: string
  look: Look
}

export const MAX_SAVED_LOOKS = 12
export const MAX_LOOK_NAME = 40

/**
 * A saved look can come from a later scTerra on another computer, with choices this one doesn't know. It's kept
 * as it is rather than refused, or this one would write its own list over it (`mergeSettings`), and
 * `knownLook` makes sense of it when it's drawn or put on.
 */
const isLook = (value: unknown): value is Look =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length <= 60 &&
  Object.entries(value).every(([key, part]) => /^[a-z]{1,40}$/i.test(key) && (typeof part === 'boolean' || (typeof part === 'string' && part.length <= 40)))

/** A saved look as this scTerra can draw it: what it doesn't know is left out, and what's missing is as scSpace has it. */
export function knownLook(look: Look): Look {
  const known: Record<keyof Look, boolean> = {
    accent: ACCENTS.some(({ id }) => id === look.accent),
    ownAccent: isOwnAccent(look.ownAccent),
    accentTint: typeof look.accentTint === 'boolean',
    ...(Object.fromEntries((Object.keys(LOOK_CHOICES) as LookChoiceKey[]).map((key) => [key, isLookChoice(key, look[key])])) as Record<LookChoiceKey, boolean>)
  }
  return Object.fromEntries(LOOK_KEYS.map((key) => [key, known[key] ? look[key] : DEFAULT_LOOK[key]])) as unknown as Look
}

export const isSavedLooks = (value: unknown): value is SavedLook[] =>
  Array.isArray(value) &&
  value.length <= MAX_SAVED_LOOKS &&
  new Set(value.map((saved: SavedLook | null) => saved?.name)).size === value.length &&
  value.every((saved: SavedLook | null) => typeof saved?.name === 'string' && saved.name.trim().length > 0 && saved.name.length <= MAX_LOOK_NAME && isLook(saved.look))

/** What a page's root element carries for a look: attributes, and the two numbers of the person's own colour. */
export interface LookMarks {
  marks: Record<string, string>
  values: Record<string, string>
}

/** The attribute each choice is written as. A page takes off any of these that a new look doesn't have. */
export const LOOK_MARKS = {
  uiFont: 'data-font',
  uiCorners: 'data-corners',
  uiButtons: 'data-buttons',
  uiIcons: 'data-icons',
  uiPanels: 'data-panels',
  pageNav: 'data-page-nav',
  pageSpacing: 'data-spacing',
  newTabLayout: 'data-newtab-layout',
  assistantLook: 'data-assistant',
  briefLook: 'data-brief'
} as const satisfies Record<LookChoiceKey, string>

export const ALL_MARKS = ['data-accent', 'data-tint', 'data-performance', ...Object.values(LOOK_MARKS)] as const
export const ALL_VALUES = ['--sc-own-hue', '--sc-own-chroma'] as const

/** Below this a colour is a grey, whose hue is only rounding. */
const GREY = 0.02
/** As strong as the strongest of scTerra's own accents. Stronger ones can't be shown at every lightness the shades need. */
const STRONGEST = 0.13

/** The hue and strength of a colour somebody picked. How light it is isn't used, so words read as well on it as on any accent. */
export function ownShade(colour: string): { hue: number; chroma: number; grey: boolean } {
  const { hue, chroma } = hueOf(colour)
  if (chroma < GREY) return { hue: 255, chroma: 0.008, grey: true }
  return { grey: false, hue: Math.round(hue * 10) / 10, chroma: Math.round(Math.min(STRONGEST, chroma) * 1000) / 1000 }
}

export function lookMarks(settings: Look & Pick<Settings, 'performanceMode'>): LookMarks {
  const own = settings.ownAccent && HEX.test(settings.ownAccent) ? ownShade(settings.ownAccent) : null
  const marks: Record<string, string> = { 'data-accent': own ? (own.grey ? 'grey' : 'own') : settings.accent }
  if (settings.accentTint) marks['data-tint'] = ''
  if (settings.performanceMode) marks['data-performance'] = ''
  for (const key of Object.keys(LOOK_CHOICES) as LookChoiceKey[]) if (settings[key] !== DEFAULT_LOOK[key]) marks[LOOK_MARKS[key]] = settings[key]
  return { marks, values: own ? { '--sc-own-hue': String(own.hue), '--sc-own-chroma': String(own.chroma) } : {} }
}
