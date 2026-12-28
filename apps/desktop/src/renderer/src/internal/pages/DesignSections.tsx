import { X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, Chip, cx, Icon, Input, RadioGroup, Switch } from '@scbrowser/ui'
import {
  ACCENTS,
  canCoverPage,
  DEFAULT_NEW_TAB,
  fullToolbarOrder,
  GRAPHITE,
  knownLook,
  LOOK_KEYS,
  LOOK_PRESETS,
  lookOf,
  MAX_LOOK_NAME,
  MAX_SAVED_LOOKS,
  MEDIA_FOLDS,
  ownShade,
  sameLook,
  SIDEBAR_COLORS,
  sidebarBackground,
  SITE_COLOURS,
  TOOLBAR_ITEMS,
  TOOLBAR_SLOTS,
  ZOOM_CHOICES,
  type Look,
  type Settings
} from '@scbrowser/shared'
import { api } from '../api'
import { COLOUR_WHEEL, ColorPicker, FIRST_OWN_COLOUR } from '../ColorPicker'
import { ConfirmCross } from '../ConfirmButton'
import { LookChoice, Tiles } from '../design/Choices'
import { AssistantSample, BriefSample, ButtonSample, CornerSample, FontSample, IconSample, NavSample, NewTabSample, PanelSample, SpacingSample, WindowSample } from '../design/LookSample'
import type { DesignGroupId } from '../designGroups'
import type { GroupPage, Update } from '../SettingsShell'
import { ChipToggles, LinkRow, Row, RowSelect, Searchable, Section } from '../settingsParts'
import { platform } from './SettingsExtras'
import { PageTweaks } from './SiteSettings'

interface PartProps {
  settings: Settings
  update: Update
}

const open = (address: string) => void api().invoke('browser:open', address)

const LOOK_WORDS = `appearance presets themes skins looks ${LOOK_PRESETS.map(({ name, hint }) => `${name} ${hint}`).join(' ')}`

/** Ready-made looks and the person's own. Putting one on changes every part of a look at once, so what was there can be put back. */
function LooksPart({ settings, update }: PartProps) {
  const look = lookOf(settings)
  const [before, setBefore] = useState<{ look: Look; now: Look; name: string } | null>(null)
  const [name, setName] = useState('')
  const saved = settings.savedLooks
  const wear = (next: Look, called: string) => {
    if (sameLook(next, look)) return
    // Going through several, Undo is still the one from before the first.
    setBefore((kept) => ({ look: kept && sameLook(kept.now, look) ? kept.look : look, now: next, name: called }))
    update(next)
  }
  // Changed by hand since, there's nothing left to undo that wouldn't lose it.
  const undo = before && sameLook(before.now, look) && !sameLook(before.look, look) ? before : null
  const called = name.trim()
  const taken = saved.some((one) => one.name === called)
  const full = saved.length >= MAX_SAVED_LOOKS && !taken
  return (
    <>
      <Section title="Ready-made" description="Each changes the colour, font, shapes and layouts together. Light or dark, your tabs and your new tab’s widgets stay as they are.">
        <Searchable settings={[...LOOK_KEYS]} text={LOOK_WORDS}>
          <div className="flex flex-col gap-3 pt-2">
            <Tiles
              wide
              label="Ready-made looks"
              value={LOOK_PRESETS.find((preset) => sameLook(preset.look, look))?.id ?? null}
              tiles={LOOK_PRESETS.map((preset) => ({ id: preset.id, name: preset.name, hint: preset.hint, sample: <WindowSample look={preset.look} /> }))}
              onPick={(id) => {
                const preset = LOOK_PRESETS.find((one) => one.id === id)!
                wear(preset.look, preset.name)
              }}
            />
            <div role="status" className="flex min-h-9 flex-wrap items-center gap-3 text-sm text-ink-2 empty:hidden">
              {undo && (
                <>
                  {undo.name} is on.
                  <Button
                    size="sm"
                    onClick={() => {
                      update(undo.look)
                      setBefore(null)
                    }}
                  >
                    Undo
                  </Button>
                </>
              )}
            </div>
          </div>
        </Searchable>
      </Section>
      <Section title="Yours" description="Keep how scTerra looks now, to come back to after trying something else.">
        <Searchable settings={['savedLooks']} text="save keep my own look name yours custom">
          <div className="flex flex-col gap-4 pt-2">
            {saved.length > 0 && (
              <ul aria-label="Your looks" className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                {saved.map((one) => {
                  const its = knownLook(one.look)
                  const on = sameLook(its, look)
                  return (
                    <li key={one.name} className={cx('relative flex min-w-0 flex-col rounded-md', on ? 'bg-accent-soft text-on-accent-soft' : 'bg-soft')}>
                      <button type="button" aria-pressed={on} aria-label={`Put on ${one.name}`} onClick={() => wear(its, one.name)} className="flex flex-col gap-2 rounded-md p-1.5 pb-2 text-left hover:bg-soft-hover">
                        <WindowSample look={its} />
                        <span className="flex min-h-7 items-center gap-2 pr-9 pl-1.5">
                          <span className="min-w-0 truncate font-semibold">{one.name}</span>
                          {on && <Icon name="tick" size={16} className="shrink-0" />}
                        </span>
                      </button>
                      <span className="absolute right-1.5 bottom-2">
                        <ConfirmCross label={`Delete ${one.name}`} onConfirm={() => update({ savedLooks: saved.filter((other) => other.name !== one.name) })} />
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (!called || full) return
                update({ savedLooks: taken ? saved.map((one) => (one.name === called ? { name: called, look } : one)) : [...saved, { name: called, look }] })
                setName('')
              }}
            >
              <Input aria-label="Name for this look" placeholder="Name this look" maxLength={MAX_LOOK_NAME} className="max-w-64" value={name} onChange={(event) => setName(event.target.value)} />
              <Button type="submit" disabled={!called || full}>
                {taken ? 'Save over it' : 'Save this look'}
              </Button>
              {full && <span className="text-sm text-ink-2">You have {MAX_SAVED_LOOKS}, as many as there’s room for. Delete one, or save over it by its name.</span>}
            </form>
          </div>
        </Searchable>
      </Section>
    </>
  )
}

// The outline marks the chosen one, so it says where the keyboard is too.
const SWATCH = 'grid size-9 place-items-center rounded-sm outline-2 outline-offset-2 transition-[outline-color] focus-visible:outline-3 focus-visible:outline-focus-ring has-focus-visible:outline-3 has-focus-visible:outline-focus-ring'

/** How often a colour being dragged is saved. Each is written down and drawn in every window. */
const DRAG_MS = 80

/** The tint: scTerra's accents, grey, or any colour at all. */
function Tint({ settings, update }: PartProps) {
  const { accent, ownAccent } = settings
  const own = ownAccent !== '' && ownAccent !== GRAPHITE
  const value = ownAccent === GRAPHITE ? 'graphite' : own ? 'own' : accent
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; colour: string } | null>(null)
  const save = useRef(update)
  save.current = update
  // Left half way through a drag, the last colour is still kept.
  useEffect(
    () => () => {
      if (!waiting.current) return
      clearTimeout(waiting.current.timer)
      save.current({ ownAccent: waiting.current.colour })
    },
    []
  )
  const drag = (colour: string) => {
    if (waiting.current) return void (waiting.current.colour = colour)
    waiting.current = {
      colour,
      timer: setTimeout(() => {
        const { colour: last } = waiting.current!
        waiting.current = null
        save.current({ ownAccent: last })
      }, DRAG_MS)
    }
  }
  const swatch = (id: string, name: string, onPick: () => void, props: { swatch?: string; style?: CSSProperties; className?: string }) => (
    <button
      key={id}
      type="button"
      role="radio"
      aria-checked={value === id}
      aria-label={name}
      title={name}
      onClick={onPick}
      data-swatch={props.swatch}
      style={props.style}
      className={cx(SWATCH, 'text-on-accent', props.className, value === id ? 'outline-focus-ring' : 'outline-transparent')}
    >
      {value === id && <Icon name="tick" size={16} />}
    </button>
  )
  const shade = (colour: string) => {
    const { hue, chroma } = ownShade(colour)
    return { '--swatch-hue': hue, '--swatch-chroma': chroma } as CSSProperties
  }
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup label="Tint colour" className="flex flex-wrap items-center gap-2.5 p-1">
        {ACCENTS.map(({ id, name }) => swatch(id, name, () => update({ accent: id, ownAccent: '' }), { swatch: id, className: 'sc-accent-swatch' }))}
        {swatch('graphite', 'Graphite', () => update({ ownAccent: GRAPHITE }), { style: shade(GRAPHITE), className: 'sc-accent-swatch' })}
        {swatch('own', 'Your own colour', () => !own && update({ ownAccent: FIRST_OWN_COLOUR }), own ? { style: shade(ownAccent), className: 'sc-accent-swatch' } : { style: { background: COLOUR_WHEEL } })}
      </RadioGroup>
      {own && (
        <div className="max-w-80">
          <ColorPicker value={ownAccent} onChange={drag} />
          <p className="text-sm text-ink-2">scTerra takes the colour and how strong it is. How light each shade is stays as it was, so words are easy to read whatever you pick.</p>
        </div>
      )}
    </div>
  )
}

function ColourPart({ settings, update }: PartProps) {
  return (
    <Section title="Colours">
      <Row setting="theme" label="Theme" keywords="colour scheme dark light mode night">
        <RowSelect aria-label="Theme" value={settings.theme} onChange={(e) => update({ theme: e.target.value as Settings['theme'] })}>
          <option value="system">Match system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </RowSelect>
      </Row>
      <Row wide setting={settings.ownAccent ? 'ownAccent' : 'accent'} label="Tint colour" hint="Buttons, links and whatever is switched on." keywords="color accent highlight theme teal ember ocean forest iris rose graphite grey own custom">
        <Tint settings={settings} update={update} />
      </Row>
      <Row setting="accentTint" label="Tint the toolbar and tabs" hint="A wash of the tint behind them, and behind the bars of scTerra’s pages." keywords="color accent tint">
        <Switch label="Tint the toolbar and tabs" checked={settings.accentTint} onChange={(accentTint) => update({ accentTint })} />
      </Row>
      {/* Tabs across the top have no sidebar to colour. */}
      {settings.tabLayout === 'vertical' && (
        <Row setting="sidebarColor" label="Sidebar colour" hint="A wash of colour behind the tabs, which suits light and dark." keywords="sidebar color colour tint background">
          <SidebarColors value={settings.sidebarColor} onChange={(sidebarColor) => update({ sidebarColor })} />
        </Row>
      )}
      <Row
        setting="siteColours"
        label="Site colours"
        hint={
          settings.siteColours === 'window'
            ? 'Tabs, sidebar, assistant and menus take on the colour of the website in front. Sites in black, white or grey keep your own colours.'
            : settings.siteColours === 'toolbar'
              ? 'The toolbar takes on the colour of the website in front. Sites in black, white or grey keep your own colours.'
              : 'scTerra can take on the colour of the website in front.'
        }
        keywords="color website tint theme toolbar sidebar assistant window"
      >
        <RowSelect aria-label="Site colours" value={settings.siteColours} onChange={(e) => update({ siteColours: e.target.value as Settings['siteColours'] })}>
          {SITE_COLOURS.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </RowSelect>
      </Row>
    </Section>
  )
}

const FontPart = (props: PartProps) => (
  <Section title="Font" untitled>
    <LookChoice {...props} setting="uiFont" heading="Font" hint="For scTerra itself. Websites keep their own." keywords="typeface letters text serif rounded monospace dyslexia readable" sample={(look) => <FontSample look={look} />} />
  </Section>
)

const ButtonsPart = (props: PartProps) => (
  <>
    <Section title="Buttons" untitled>
      <LookChoice {...props} setting="uiButtons" heading="Buttons" keywords="shape pill gradient shadow" sample={(look) => <ButtonSample look={look} />} />
    </Section>
    <Section title="Corners" untitled>
      <LookChoice {...props} setting="uiCorners" heading="Corners" keywords="round rounded square radius" sample={(look) => <CornerSample look={look} />} />
    </Section>
  </>
)

const IconsPart = (props: PartProps) => (
  <Section title="Icons" untitled>
    <LookChoice {...props} setting="uiIcons" heading="Icons" keywords="symbols pictures outline filled" sample={(look) => <IconSample look={look} />} />
  </Section>
)

const PagesPart = (props: PartProps) => (
  <>
    <Section title="Panels" untitled>
      <LookChoice {...props} setting="uiPanels" label="Panels and popups" heading="Panels and popups" hint="The boxes on scTerra’s pages, and what pops up over them." keywords="cards menus shadow glass gradient transparent blur border" sample={(look) => <PanelSample look={look} />} />
    </Section>
    <Section title="scTerra’s pages" description="History, bookmarks, settings and the rest of the sc:// pages.">
      <LookChoice {...props} setting="pageNav" label="Menu" keywords="navigation sidebar icons top bar sc pages" sample={(look) => <NavSample look={look} />} />
      <LookChoice {...props} setting="pageSpacing" label="Spacing" keywords="density compact comfortable size" sample={(look) => <SpacingSample look={look} />} />
    </Section>
  </>
)

function NewTabPart({ settings, update }: PartProps) {
  // Saved whole, so it goes on what's saved now: a new tab may have changed its notes since this page read them.
  const foldMedia = (mediaFold: number) =>
    void api()
      .invoke('settings:get')
      .then(({ newTab }) => update({ newTab: { ...DEFAULT_NEW_TAB, ...newTab, mediaFold } }))
  return (
    <>
      <Section title="Layout" untitled>
        <LookChoice settings={settings} update={update} setting="newTabLayout" label="Layout" heading="Layout" keywords="new tab page dashboard split quiet stack columns" sample={(look) => <NewTabSample look={look} />} />
      </Section>
      <Section title="What’s on it">
        <Row label="Widgets, background and layout" keywords="wallpaper picture clock shortcuts logo media now playing fold collapse">
          <Button onClick={() => open('sc://newtab/?customise=1')}>Customise</Button>
        </Row>
        <Row label="Fold Now playing" hint="A new tab shows what's playing in your other tabs. With this many or more it shows one, and the rest open under it." keywords="media music video collapse 3 or more">
          <RowSelect aria-label="Fold Now playing" value={settings.newTab.mediaFold ?? DEFAULT_NEW_TAB.mediaFold} onChange={(e) => foldMedia(Number(e.target.value))}>
            {MEDIA_FOLDS.map((count) => (
              <option key={count} value={count}>
                {count === 0 ? 'Never' : `${count} or more`}
              </option>
            ))}
          </RowSelect>
        </Row>
      </Section>
    </>
  )
}

const AssistantPart = (props: PartProps) => (
  <Section title="Conversations" untitled>
    <LookChoice {...props} setting="assistantLook" label="Assistant" heading="Conversations" hint="On the assistant’s page and in the side panel." keywords="chat ai bubbles messages side panel" sample={(look) => <AssistantSample look={look} />} />
    <LinkRow label="How it replies, and what’s in the side panel" hint="Its style and what it may do are in Settings, under AI." address="sc://settings/#ai" keywords="reply style claude chatgpt" />
  </Section>
)

const BriefsPart = (props: PartProps) => (
  <Section title="Reading a brief" untitled>
    <LookChoice {...props} setting="briefLook" label="Briefs" heading="Reading a brief" keywords="brief newspaper article news notebook" sample={(look) => <BriefSample look={look} />} />
    <LinkRow label="Your briefs" hint="What scAI writes for you, and when." address="sc://briefs" />
  </Section>
)

function LayoutPart({ settings, update }: PartProps) {
  return (
    <>
      <Section title="Tabs" keywords="layout sidebar">
        <Row setting="tabLayout" label="Tab layout" keywords="vertical horizontal side">
          <RowSelect aria-label="Tab layout" value={settings.tabLayout} onChange={(e) => update({ tabLayout: e.target.value as Settings['tabLayout'] })}>
            <option value="horizontal">Across the top</option>
            <option value="vertical">Down the side</option>
          </RowSelect>
        </Row>
        {settings.tabLayout === 'vertical' && (
          <Row setting="sidebarAutoHide" label="Hide the sidebar until the pointer reaches it" hint="The tabs slide out when the pointer touches the window's left edge, and tuck away again when it leaves, like Dia." keywords="auto hide sidebar reveal hover edge dia">
            <Switch label="Hide the sidebar until the pointer reaches it" checked={settings.sidebarAutoHide} onChange={(sidebarAutoHide) => update({ sidebarAutoHide })} />
          </Row>
        )}
        {settings.tabLayout === 'vertical' && settings.sidebarAutoHide && canCoverPage(platform()) && (
          <Row setting="sidebarOverPage" label="Show it over the page" hint="The page stays where it is and the sidebar covers its left side, rather than moving the page along." keywords="sidebar cover overlap float push over page">
            <Switch label="Show it over the page" checked={settings.sidebarOverPage} onChange={(sidebarOverPage) => update({ sidebarOverPage })} />
          </Row>
        )}
        {settings.tabLayout === 'vertical' && (
          <Row setting="toolbarAutoHide" label="Hide the toolbar until needed" hint="The page gets the window's whole height. The toolbar comes down when the pointer reaches the top edge, or with Ctrl L, and the window's buttons move to the top of the sidebar." keywords="compact mode zen arc address bar full height hide toolbar">
            <Switch label="Hide the toolbar until needed" checked={settings.toolbarAutoHide} onChange={(toolbarAutoHide) => update({ toolbarAutoHide })} />
          </Row>
        )}
        <Row
          setting="sidebarTimer"
          label={settings.tabLayout === 'vertical' ? 'Focus timer in the sidebar' : 'Focus timer in the toolbar'}
          hint={settings.tabLayout === 'vertical' ? 'The focus timer sits under the tabs, to start and stop it from any page.' : 'The focus timer stays in the toolbar with its own play button, to start and stop it from any page.'}
          keywords="timer pomodoro study focus sidebar toolbar"
        >
          <Switch label={settings.tabLayout === 'vertical' ? 'Focus timer in the sidebar' : 'Focus timer in the toolbar'} checked={settings.sidebarTimer} onChange={(sidebarTimer) => update({ sidebarTimer })} />
        </Row>
      </Section>
      <Section title="Bookmarks">
        <Row setting="bookmarksBar" label="Show bookmarks" keywords="bar favourites favorites">
          <RowSelect aria-label="Show bookmarks bar" value={settings.bookmarksBar} onChange={(e) => update({ bookmarksBar: e.target.value as Settings['bookmarksBar'] })}>
            <option value="always">Always</option>
            <option value="new-tab">On new tabs</option>
            <option value="bookmarks-page">Only on the bookmarks page</option>
          </RowSelect>
        </Row>
        <Row setting="bookmarksLayout" label="Layout" hint={settings.bookmarksLayout === 'vertical' ? 'Icons and folders down the side, like Arc and Dia.' : 'A row under the toolbar.'} keywords="bar vertical horizontal side">
          <RowSelect aria-label="Bookmarks layout" value={settings.bookmarksLayout} onChange={(e) => update({ bookmarksLayout: e.target.value as Settings['bookmarksLayout'] })}>
            <option value="horizontal">Along the top</option>
            <option value="vertical">Down the side</option>
          </RowSelect>
        </Row>
      </Section>
      <Section title="Toolbar">
        <Row setting="hiddenToolbarItems" label="Buttons" hint="Choose which to show." keywords={TOOLBAR_ITEMS.map((item) => item.name).join(' ')}>
          <ChipToggles
            label="Toolbar buttons"
            options={TOOLBAR_ITEMS}
            isOn={(id) => !settings.hiddenToolbarItems.includes(id)}
            onToggle={(id, show) => {
              const others = settings.hiddenToolbarItems.filter((item) => item !== id)
              update({ hiddenToolbarItems: show ? others : [...others, id] })
            }}
          />
        </Row>
        <Row label="Arrange the toolbar" hint="Drag any button in the toolbar to a new place." keywords="order move">
          <Button variant="ghost" disabled={fullToolbarOrder(settings.toolbarOrder).join() === TOOLBAR_SLOTS.join()} onClick={() => update({ toolbarOrder: [...TOOLBAR_SLOTS] })}>
            Reset
          </Button>
        </Row>
        <Row setting="profilesButton" label="Profiles button" hint="Adds a button beside the assistant for switching profiles.">
          <Switch label="Show profiles in the toolbar" checked={settings.profilesButton} onChange={(profilesButton) => update({ profilesButton })} />
        </Row>
        <Row setting="homeButton" label="Home button" hint="Beside Reload, to go to your home page." keywords="house start">
          <Switch label="Home button" checked={settings.homeButton} onChange={(homeButton) => update({ homeButton })} />
        </Row>
      </Section>
    </>
  )
}

function WebsitesPart({ settings, update }: PartProps) {
  return (
    <>
      <Section title="Page zoom and text" keywords="font size bigger smaller larger read">
        <Row setting="defaultZoom" label="Page zoom" hint="For every site you haven’t zoomed yourself. Ctrl 0 comes back to this." keywords="scale magnify">
          <RowSelect aria-label="Page zoom" value={settings.defaultZoom} onChange={(e) => update({ defaultZoom: Number(e.target.value) })}>
            {ZOOM_CHOICES.map((zoom) => (
              <option key={zoom} value={zoom}>
                {zoom}%
              </option>
            ))}
          </RowSelect>
        </Row>
        <ZoomedSites />
        <Row setting="fontSize" label="Text size" hint="For text a site doesn’t size itself. Tabs take it as they open or wake." keywords="font">
          <RowSelect aria-label="Text size" value={settings.fontSize} onChange={(e) => update({ fontSize: Number(e.target.value) })}>
            {[
              [12, 'Small'],
              [14, 'A little small'],
              [16, 'Medium'],
              [18, 'A little large'],
              [20, 'Large'],
              [24, 'Very large']
            ].map(([size, name]) => (
              <option key={size} value={size}>
                {name}
              </option>
            ))}
          </RowSelect>
        </Row>
        <Row setting="minimumFontSize" label="Smallest text" hint="No text on a page is drawn smaller than this. Tabs take it as they open or wake." keywords="font minimum tiny">
          <RowSelect aria-label="Smallest text" value={settings.minimumFontSize} onChange={(e) => update({ minimumFontSize: Number(e.target.value) })}>
            <option value={0}>As the site sets it</option>
            {[9, 10, 12, 14, 16, 18].map((size) => (
              <option key={size} value={size}>
                {size} pixels
              </option>
            ))}
          </RowSelect>
        </Row>
      </Section>
      <Section title="Page tweaks" description="Parts of sites you've hidden, and your own CSS for them." keywords="hide element css style">
        <Searchable settings={['hiddenElements', 'siteCss']} text={`hidden parts own css ${Object.keys(settings.hiddenElements).join(' ')} ${Object.keys(settings.siteCss).join(' ')}`}>
          <PageTweaks settings={settings} update={update} />
        </Searchable>
      </Section>
    </>
  )
}

/** The sidebar's colour: a row of swatches, then one of the person's own, which opens the system's own picker and so is a Tab stop of its own. */
function SidebarColors({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const custom = value !== 'default' && !SIDEBAR_COLORS.some((color) => color.id === value)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <RadioGroup label="Sidebar colour" className="flex flex-wrap items-center gap-1.5">
        {SIDEBAR_COLORS.map((color) => (
          <button
            key={color.id}
            type="button"
            role="radio"
            aria-checked={value === color.id}
            aria-label={color.name}
            title={color.name}
            onClick={() => onChange(color.id)}
            className={cx(SWATCH, value === color.id ? 'outline-accent' : 'outline-transparent')}
            style={{ background: sidebarBackground(color.id) ?? 'var(--sc-frame)' }}
          >
            {value === color.id && <Icon name="tick" size={14} />}
          </button>
        ))}
      </RadioGroup>
      <label title="Your own" className={cx(SWATCH, 'relative cursor-pointer overflow-hidden', custom ? 'outline-accent' : 'outline-transparent')} style={{ background: custom ? (sidebarBackground(value) ?? undefined) : COLOUR_WHEEL }}>
        {custom && <Icon name="tick" size={14} />}
        <input type="color" aria-label={custom ? 'Your own colour, in use' : 'Your own colour'} value={custom ? value : FIRST_OWN_COLOUR} onChange={(event) => onChange(event.target.value.toLowerCase())} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  )
}

/** Every site you zoomed, with its level; pressing one puts it back to the zoom above (1.1.7). */
function ZoomedSites() {
  const [sites, setSites] = useState<{ site: string; percent: number }[]>([])
  useEffect(() => void api().invoke('zoom:sites').then(setSites), [])
  if (sites.length === 0) return null
  return (
    <Row label="Sites you zoomed" hint="Each keeps its own zoom. Press one to put it back to the zoom above." keywords="zoom site reset">
      <ul aria-label="Sites you zoomed" className="flex max-w-96 flex-wrap justify-end gap-1.5">
        {sites.map(({ site, percent }) => (
          <li key={site}>
            <Chip
              on={false}
              size="sm"
              title={`Reset ${site} to the default zoom`}
              onClick={() => {
                setSites((now) => now.filter((one) => one.site !== site))
                void api().invoke('zoom:forget', site)
              }}
            >
              <span className="max-w-40 truncate">{site}</span>
              <span className="text-ink-2 tabular-nums">{percent}%</span>
              <X aria-hidden size={14} className="text-ink-2" />
            </Chip>
          </li>
        ))}
      </ul>
    </Row>
  )
}

/** Each part of sc://design. Settings' search goes through them too. */
export const DESIGN_PAGES: Record<DesignGroupId, GroupPage> = {
  looks: LooksPart,
  colour: ColourPart,
  text: FontPart,
  buttons: ButtonsPart,
  icons: IconsPart,
  pages: PagesPart,
  newtab: NewTabPart,
  assistant: AssistantPart,
  briefs: BriefsPart,
  layout: LayoutPart,
  websites: WebsitesPart
}
