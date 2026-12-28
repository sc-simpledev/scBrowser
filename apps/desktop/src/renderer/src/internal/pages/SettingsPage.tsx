import { X } from 'lucide-react'
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Chip, cx, Icon, Input, Logo, Select, Switch } from '@scbrowser/ui'
import {
  ACCENTS,
  ARCHIVE_CHOICES,
  ZOOM_CHOICES,
  DEFAULT_SETTINGS,
  PERFORMANCE_SLEEP_MINUTES,
  PERMISSION_LABELS,
  REPLY_STYLES,
  DEFAULT_NEW_TAB,
  MEDIA_FOLDS,
  SEARCH_ENGINES,
  SECURE_DNS,
  SUGGESTION_SOURCES,
  TOOLBAR_ITEMS,
  TOOLBAR_SLOTS,
  TRANSLATE_LANGUAGES,
  canCoverPage,
  cleanRuleMatch,
  fullToolbarOrder,
  isKeywordWord,
  isSearchKeyword,
  type AdminRights,
  type CrashEntry,
  type DownloadRule,
  type ExtensionInfo,
  type ImportResult,
  type ImportSource,
  type InternalCommands,
  type PermissionDecision,
  type Settings,
  type SitePermission,
  type SyncStatus,
  type UpdateState,
  type WebApp
} from '@scbrowser/shared'
import { type AllowedApp, chatSite, CHAT_SITES, SITE_COLOURS, APPS_DISCLAIMER, DEFAULT_BROWSER_BOOST, timesLabel, APPS_STOP_KEY_LABEL, drmStatusText, SIDEBAR_COLORS, SITE_CONTENT_BLOCKS, siteBlockWord, sidebarBackground, WHATS_NEW, type DrmStatus } from '@scbrowser/shared'
import { PageHeader } from '../PageHeader'
import { api } from '../api'
import { COLOUR_WHEEL, FIRST_OWN_COLOUR } from '../ColorPicker'
import { ConfirmButton } from '../ConfirmButton'
import { VPN_INSTALLED_EVENT } from '../VpnInstall'
import { settingsGroups, type SettingsGroupId } from '../settingsGroups'
import { ChipToggles, LinkRow, Row, RowSelect, Searchable, SearchScope, Section } from '../settingsParts'
import { SettingsShell, type Update } from '../SettingsShell'
import { DESIGN_PREFIX, designGroups } from '../designGroups'
import { DESIGN_PAGES } from './DesignSections'
import { BlockingRows } from './BlockingRows'
import { ForgetOnClose, MiniAppsSection, PageTweaks } from './SiteSettings'
import { useSlashSearch } from '../useSlashSearch'
import { SudoLevels, useTerminalSudo } from '../terminal/SudoLevels'
import { ClearDataPanel, GestureList, HomePageRow, KeyboardPage, platform, SiteList, StartupPages } from './SettingsExtras'

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

const open = (address: string) => void api().invoke('browser:open', address)


const UPDATE_WORDS: Record<UpdateState['phase'], string> = {
  idle: 'Updates arrive in the background.',
  checking: 'Checking for a new version…',
  current: 'You have the latest version.',
  available: 'Downloading a new version…',
  downloading: 'Downloading a new version…',
  ready: 'A new version is ready.',
  manual: 'A new version is available to download.',
  installing: 'Installing the update…',
  error: "Couldn't check for updates."
}

function UpdatesSection({ settings, update }: { settings: Settings; update: Update }) {
  const [state, setState] = useState<UpdateState | null>(null)
  const busy = state?.phase === 'checking' || state?.phase === 'available' || state?.phase === 'downloading' || state?.phase === 'installing'
  useEffect(() => {
    const refresh = () => void api().invoke('updates:state').then(setState)
    refresh()
    // Quickly while something is happening, so the progress moves; otherwise now and then.
    const timer = setInterval(refresh, busy ? 1000 : 5000)
    return () => clearInterval(timer)
  }, [busy])
  if (!state) return null
  const hint =
    state.phase === 'downloading' && state.percent !== null
      ? `Downloading version ${state.version ?? ''}, ${state.percent}%`
      : state.phase === 'ready' && settings.updateOnQuit && state.installsOnQuit
        ? `Version ${state.version} goes in when you next close scTerra.`
        : state.phase === 'ready' || state.phase === 'manual'
          ? `Version ${state.version} is ready.`
        : (state.error ?? UPDATE_WORDS[state.phase])
  return (
    <Section title="Updates">
      {state.supported ? (
        <>
          <Row setting="autoUpdate" label="Update automatically" hint="Downloads new versions in the background.">
            <Switch label="Update automatically" checked={settings.autoUpdate} onChange={(autoUpdate) => update({ autoUpdate })} />
          </Row>
          <GoBackRow busy={busy} onState={setState} />
          {state.installsOnQuit && (
            <Row setting="updateOnQuit" label="Wait until I close scTerra" hint="No Restart button in the toolbar. A downloaded update goes in the next time you close the browser." keywords="restart later quit">
              <Switch label="Wait until I close scTerra" checked={settings.updateOnQuit} onChange={(updateOnQuit) => update({ updateOnQuit })} />
            </Row>
          )}
          <Row label="Version" hint={hint} keywords="update check">
            {state.phase === 'ready' || state.phase === 'manual' ? (
              <Button variant="primary" onClick={() => void api().invoke('updates:install')}>
                {state.phase === 'ready' ? 'Restart to update' : 'Get it'}
              </Button>
            ) : (
              <Button disabled={busy} onClick={() => void api().invoke('updates:check').then(setState)}>
                Check now
              </Button>
            )}
          </Row>
        </>
      ) : (
        <Row label="This copy can’t update itself" hint="Install a release to get updates." />
      )}
    </Section>
  )
}

/**
 * Remember admin rights (Linux): the password is asked for once, then updates and whole-computer VPN
 * go ahead without it. Off unless chosen, as any program run by this account could then do the same.
 */
function AdminRightsSection() {
  const [rights, setRights] = useState<AdminRights | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => void api().invoke('admin:state').then(setRights), [])
  if (!rights) return null
  const windows = rights.platform === 'windows'
  const change = async (on: boolean) => {
    setBusy(true)
    setNote(on ? (windows ? 'Waiting for Windows’ prompt…' : 'Waiting for your password…') : null)
    const next = await api().invoke('admin:set', on)
    setRights(next)
    setNote(next.reason ?? null)
    setBusy(false)
  }
  return (
    <Section
      title="Administrator rights"
      description={windows ? 'Turning on the whole-computer VPN (TUN) needs Windows’ administrator prompt. Updates don’t.' : 'Installing a .deb update and turning on whole-computer VPN (TUN) need an administrator’s password.'}
      keywords="admin sudo root password pkexec polkit elevated permissions tun vpn deb uac windows prompt"
    >
      <Row
        label="Remember admin rights"
        hint={
          note ??
          (rights.supported
            ? windows
              ? rights.enabled
                ? 'On. TUN starts without Windows’ prompt. After an update that changes the VPN core, the prompt shows once more.'
                : 'Shows Windows’ prompt once, then not again for TUN. Any program you run could then turn TUN on or off too, so keep it for a computer only you use.'
              : rights.enabled
                ? 'On. Updates install, and TUN starts, without asking for your password.'
                : 'Asks for your password once, then not again for updates or TUN. Any program you run could then do those two things too, so keep it for a computer only you use.'
            : rights.reason)
        }
      >
        {rights.supported && <Switch label="Remember admin rights" checked={rights.enabled} disabled={busy} onChange={(on) => void change(on)} />}
      </Row>
    </Section>
  )
}

/**
 * scTerminal: a terminal in a tab. On Linux its sudo can run through Remember admin rights, as root,
 * asking as chosen here; each change to that asks for the administrator's password.
 */
function TerminalSection() {
  const [sudo, setSudo] = useTerminalSudo()
  return (
    <div id="scterminal">
      <Section
        title="scTerminal"
        description="A terminal in a tab (sc:terminal), with Terra Code a button away and terra in the shell to ask it. Terra Code’s terminal is the same shell."
        keywords="terminal shell bash cmd command line console sudo root administrator password terra"
      >
        <LinkRow label="Open scTerminal" hint="In your home folder. Ctrl Shift ` opens it too." address="sc://terminal" keywords="new terminal" />
        {sudo?.supported && (
          <Searchable settings={['terminalSudo']} text="sudo in scTerminal root administrator password ask allow off">
            <div className="flex flex-col gap-2 py-3">
              <div>
                <div>sudo in scTerminal</div>
                <div className="max-w-[60ch] text-sm text-ink-2">
                  Other terminals keep your computer’s own sudo. Through scTerra, commands run as root in the folder you typed them in, with your home as HOME.
                </div>
              </div>
              <SudoLevels state={sudo} onChange={setSudo} />
            </div>
          </Searchable>
        )}
      </Section>
    </div>
  )
}

function TabsPage({ settings, update }: { settings: Settings; update: Update }) {
  return (
    <>
      <Section title="Tabs" description="Switching, closing and sleeping." keywords="tab">
        <Row setting="tabCycleOrder" label="Ctrl Tab goes through tabs" hint={settings.tabCycleOrder === 'recent' ? 'The tab you used last comes first, so Ctrl Tab flips between two. Keep Ctrl held and press Tab again to go further back.' : 'In the order they sit.'} keywords="switch cycle mru recent order">
          <RowSelect aria-label="Ctrl Tab goes through tabs" value={settings.tabCycleOrder} onChange={(e) => update({ tabCycleOrder: e.target.value as Settings['tabCycleOrder'] })}>
            <option value="strip">In order</option>
            <option value="recent">Recently used first</option>
          </RowSelect>
        </Row>
        <Row setting="tabPreviews" label="Page previews" hint="Resting the pointer on a tab shows a small picture of its page, taken when you last left it." keywords="hover card thumbnail picture image">
          <Switch label="Page previews" checked={settings.tabPreviews} onChange={(tabPreviews) => update({ tabPreviews })} />
        </Row>
        <Row setting="undoCloseToast" label="Offer to reopen closed tabs" hint="A note with Reopen after you close a tab with its × or a middle click. Ctrl Shift T works either way." keywords="undo close restore toast">
          <Switch label="Offer to reopen closed tabs" checked={settings.undoCloseToast} onChange={(undoCloseToast) => update({ undoCloseToast })} />
        </Row>
        <Row setting="tabSleepButton" label="Sleep button on tabs" hint="A moon beside each tab's close button puts it to sleep, freeing its memory until you open it again.">
          <Switch label="Sleep button on tabs" checked={settings.tabSleepButton} onChange={(tabSleepButton) => update({ tabSleepButton })} />
        </Row>
      </Section>
      <Section title="Links and media" keywords="tabs open">
        <Row setting="linkPreview" label="Preview links with Shift-click" hint="Opens the link over the page, to read without making a tab. Open it as a tab from there if you want to keep it." keywords="peek">
          <Switch label="Preview links with Shift-click" checked={settings.linkPreview} onChange={(linkPreview) => update({ linkPreview })} />
        </Row>
        <Row setting="littleWindow" label="Little window for links from other apps" hint="A link from chat or mail opens in a small window of its own, so a quick look doesn’t add a tab. “Open in scTerra” moves it into the browser." keywords="little arc quick look external default browser">
          <Switch label="Little window for links from other apps" checked={settings.littleWindow} onChange={(littleWindow) => update({ littleWindow })} />
        </Row>
        <Row setting="mediaControls" label="Now playing" hint={`When a tab you aren't looking at plays sound or video, a small control ${settings.tabLayout === 'vertical' ? 'under the tabs' : 'in the toolbar'} plays or pauses it, floats it or changes its speed. A new tab shows what's playing as well.`} keywords="media music video player controls pause speed mini player">
          <Switch label="Now playing" checked={settings.mediaControls} onChange={(mediaControls) => update({ mediaControls })} />
        </Row>
        <Row setting="autoPictureInPicture" label="Float videos when you switch tabs" hint="A playing video moves into picture in picture when you leave its tab, and back into the page when you return." keywords="picture in picture pip video float automatic">
          <Switch label="Float videos when you switch tabs" checked={settings.autoPictureInPicture} onChange={(autoPictureInPicture) => update({ autoPictureInPicture })} />
        </Row>
      </Section>
      <Section title="Bookmarks">
        <LinkRow label="Your bookmarks" hint="Folders, search, importing and tidying up." address="sc://bookmarks" keywords="manage organise folders import export favourites favorites" />
      </Section>
      <Section title="Layout">
        <LinkRow label="Tabs, sidebar, bookmarks bar and toolbar" hint="Down the side or across the top, what hides, and which buttons show. These are part of Design." address="sc://design/#layout" />
      </Section>
    </>
  )
}

function SearchPage({ settings, update }: { settings: Settings; update: Update }) {
  const engine = SEARCH_ENGINES.find((e) => e.id === settings.searchEngine)
  return (
    <>
      <Section title="Search engine">
        <Row setting="searchEngine" label="Search with" keywords="search engine default google duckduckgo bing">
          <RowSelect aria-label="Search engine" value={settings.searchEngine} onChange={(e) => update({ searchEngine: e.target.value })}>
            {SEARCH_ENGINES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </RowSelect>
        </Row>
        <Row setting="searchSuggestions" label="Search suggestions" hint={engine?.suggestTemplate ? `Sends what you type in the address bar to ${engine.name}.` : `${engine?.name ?? 'This engine'} doesn't offer suggestions.`}>
          <Switch label="Search suggestions" checked={settings.searchSuggestions} onChange={(searchSuggestions) => update({ searchSuggestions })} />
        </Row>
      </Section>
      <Section title="Address bar">
        <Row setting="suggestionSources" label="Also suggest" hint="What the address bar offers as you type." keywords={`omnibox ${SUGGESTION_SOURCES.map((source) => source.name).join(' ')}`}>
          <ChipToggles
            label="Address bar suggestions"
            options={SUGGESTION_SOURCES}
            isOn={(id) => settings.suggestionSources.includes(id)}
            onToggle={(id, on) => update({ suggestionSources: on ? [...settings.suggestionSources, id] : settings.suggestionSources.filter((other) => other !== id) })}
          />
        </Row>
        <Row setting="fullAddresses" label="Always show full addresses" hint="Keep https:// and the whole path in the address bar, instead of just the site and page." keywords="url https www full address bar">
          <Switch label="Always show full addresses" checked={settings.fullAddresses} onChange={(fullAddresses) => update({ fullAddresses })} />
        </Row>
        <Row setting="addressAutofill" label="Complete addresses as you type" hint="Fills in the rest of a site you've bookmarked, visited or have open. Backspace or Delete takes it away." keywords="autofill autocomplete inline complete omnibox">
          <Switch label="Complete addresses as you type" checked={settings.addressAutofill} onChange={(addressAutofill) => update({ addressAutofill })} />
        </Row>
        <Row setting="typeToSearch" label="Type on a new tab to search" hint="What you type on a new tab goes straight to its search box, with nothing to click first." keywords="start typing jump search box new tab focus">
          <Switch label="Type on a new tab to search" checked={settings.typeToSearch} onChange={(typeToSearch) => update({ typeToSearch })} />
        </Row>
        <Row setting="addressCalculator" label="Calculator" hint="Type a sum like 7*8 to see the answer. Picking it copies the answer." keywords="maths math calculator sum arithmetic omnibox">
          <Switch label="Calculator" checked={settings.addressCalculator} onChange={(addressCalculator) => update({ addressCalculator })} />
        </Row>
      </Section>
      <Section title="Search keywords" description="Type a keyword, a space and your search in the address bar to search that site, like yt cats. Tab after the keyword adds the space." keywords="site search shortcut keyword youtube wikipedia github">
        <Searchable settings={['searchKeywords']} text={`keywords ${settings.searchKeywords.map((entry) => `${entry.keyword} ${entry.name}`).join(' ')}`}>
          <KeywordsEditor settings={settings} update={update} />
        </Searchable>
      </Section>
    </>
  )
}

/** Words that search one site: a list to remove from, and a row to add one. */
function KeywordsEditor({ settings, update }: { settings: Settings; update: Update }) {
  const [keyword, setKeyword] = useState('')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const keywords = settings.searchKeywords
  const changed = JSON.stringify(keywords) !== JSON.stringify(DEFAULT_SETTINGS.searchKeywords)
  return (
    <div className="flex flex-col">
      {keywords.map((entry) => (
        <div key={entry.keyword} className="flex min-h-14 items-center gap-3 py-1.5">
          <span className="w-14 shrink-0">
            <kbd className="sc-kbd max-w-full truncate">{entry.keyword}</kbd>
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate">{entry.name}</div>
            <div className="truncate text-sm text-ink-2">{entry.template.replace(/^https?:\/\/(www\.)?/, '')}</div>
          </div>
          <Button variant="ghost" onClick={() => update({ searchKeywords: keywords.filter((other) => other.keyword !== entry.keyword) })}>
            Remove
          </Button>
        </div>
      ))}
      <form
        className="flex flex-wrap items-center gap-2 py-3"
        onSubmit={(e) => {
          e.preventDefault()
          const entry = { keyword: keyword.trim().toLowerCase(), name: name.trim(), template: address.trim() }
          if (!isKeywordWord(entry.keyword)) return setProblem('A keyword is one short word of letters or numbers, like yt.')
          if (keywords.some((other) => other.keyword === entry.keyword)) return setProblem(`${entry.keyword} is already a keyword.`)
          if (!isSearchKeyword(entry)) return setProblem('Enter a name, and a full web address with %s where the search goes.')
          setProblem(null)
          update({ searchKeywords: [...keywords, entry] })
          setKeyword('')
          setName('')
          setAddress('')
        }}
      >
        <Input aria-label="Keyword" placeholder="yt" className="w-20! shrink-0" value={keyword} onChange={(e) => setKeyword(e.target.value)} aria-invalid={!!problem} />
        <Input aria-label="Site name" placeholder="YouTube" className="w-36! min-w-0" value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Search address" placeholder="https://example.com/search?q=%s" className="min-w-0 flex-1 basis-56" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Button type="submit" disabled={!keyword.trim() || !address.trim()}>
          Add
        </Button>
        {changed && (
          <Button variant="ghost" onClick={() => update({ searchKeywords: DEFAULT_SETTINGS.searchKeywords })}>
            Reset
          </Button>
        )}
        {problem && (
          <span role="alert" className="sc-error mt-0 w-full">
            {problem}
          </span>
        )}
      </form>
    </div>
  )
}

const RULE_KIND_WORDS = { type: 'files', site: 'from' } as const

/** Folders for some downloads: a kind of file, or anything from a site. The first rule that fits wins. */
function DownloadRulesEditor({ settings, update }: { settings: Settings; update: Update }) {
  const [kind, setKind] = useState<DownloadRule['kind']>('type')
  const [match, setMatch] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const rules = settings.downloadRules
  return (
    <div className="flex flex-col">
      {rules.map((rule, index) => (
        <div key={`${rule.kind}:${rule.match}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-1 py-1.5">
          <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
            <div>{rule.kind === 'type' ? `.${rule.match} ${RULE_KIND_WORDS.type}` : `${RULE_KIND_WORDS.site} ${rule.match}`}</div>
            <div className="text-sm text-ink-2">{rule.folder}</div>
          </div>
          <Button variant="ghost" onClick={() => update({ downloadRules: rules.filter((_, other) => other !== index) })}>
            Remove
          </Button>
        </div>
      ))}
      <form
        className="flex flex-wrap items-center gap-2 py-3"
        onSubmit={(e) => {
          e.preventDefault()
          const clean = cleanRuleMatch(kind, match)
          if (!clean) return setProblem(kind === 'type' ? 'Enter a file type, like pdf' : 'Enter a site, like example.com')
          setProblem(null)
          void api()
            .invoke('settings:pick-download-dir')
            .then((folder) => {
              if (!folder) return
              update({ downloadRules: [...rules.filter((rule) => !(rule.kind === kind && rule.match === clean)), { kind, match: clean, folder }] })
              setMatch('')
            })
        }}
      >
        <Select aria-label="Rule for" className="shrink-0" value={kind} onChange={(e) => setKind(e.target.value as DownloadRule['kind'])}>
          <option value="type">File type</option>
          <option value="site">Site</option>
        </Select>
        <Input aria-label={kind === 'type' ? 'File type' : 'Site'} placeholder={kind === 'type' ? 'pdf' : 'example.com'} className="min-w-0 flex-1" value={match} onChange={(e) => setMatch(e.target.value)} aria-invalid={!!problem} />
        <Button type="submit" disabled={!match.trim()}>
          Choose folder
        </Button>
        {problem && (
          <span role="alert" className="sc-error mt-0 w-full">
            {problem}
          </span>
        )}
      </form>
    </div>
  )
}

/** Whether links from other apps come here, and a way to have them do so. */
function DefaultBrowserRow() {
  const [isDefault, setIsDefault] = useState(false)
  useEffect(() => void api().invoke('browser:is-default').then(setIsDefault), [])
  return (
    <Row label="Default browser" hint={isDefault ? `scTerra is your default browser, so scTerra AI gives you ${timesLabel(DEFAULT_BROWSER_BOOST)} its daily limits.` : `Links from other apps open in another browser. As the default, scTerra AI gives you ${timesLabel(DEFAULT_BROWSER_BOOST)} its daily limits.`} keywords="default browser bonus scterra ai limits">
      {!isDefault && (
        <Button onClick={() => void api().invoke('browser:set-default').then(() => api().invoke('browser:is-default')).then(setIsDefault)}>Make default</Button>
      )}
    </Row>
  )
}

function BrowsingPage({ settings, update }: { settings: Settings; update: Update }) {
  const [spellLanguages, setSpellLanguages] = useState<string[]>([])
  useEffect(() => void api().invoke('spelling:languages').then(setSpellLanguages), [])
  return (
    <>
      <Section title="Startup">
        <DefaultBrowserRow />
        <Row setting="startup" label="When scTerra starts" keywords="restore session open">
          <RowSelect aria-label="When scTerra starts" value={settings.startup} onChange={(e) => update({ startup: e.target.value as Settings['startup'] })}>
            <option value="restore">Reopen previous tabs</option>
            <option value="new-tab">Open a new tab</option>
            <option value="pages">Open these pages</option>
          </RowSelect>
        </Row>
        {settings.startup === 'pages' && (
          <Searchable settings={['startupPages']} text={`startup pages ${settings.startupPages.join(' ')}`}>
            <StartupPages settings={settings} update={update} />
          </Searchable>
        )}
        <HomePageRow settings={settings} update={update} />
      </Section>
      <Section title="Look" keywords="appearance theme dark light">
        <LinkRow label="Colours, fonts, shapes and layouts" hint="Everything about how scTerra looks has a page of its own, Design." address="sc://design" />
      </Section>
      <Section title="Mouse" keywords="mouse buttons">
        <Row setting="middleClickScroll" label="Scroll with the middle button" hint="Press the wheel on a page, then move the pointer to scroll that way, faster the further you go. Press again to stop." keywords="autoscroll auto scroll wheel click">
          <Switch label="Scroll with the middle button" checked={settings.middleClickScroll} onChange={(middleClickScroll) => update({ middleClickScroll })} />
        </Row>
        <Row setting="mouseGestures" label="Mouse gestures" hint="Hold the right button and draw on a page. A right click without drawing still opens the menu, once you let go. Pages opened from now on take it." keywords="gesture right drag draw back forward close">
          <Switch label="Mouse gestures" checked={settings.mouseGestures} onChange={(mouseGestures) => update({ mouseGestures })} />
        </Row>
        {settings.mouseGestures && <GestureList />}
        <Row setting="qrDoubleClick" label="Double-click a QR code to read it" hint="Shows what a code in a picture says, and opens nothing by itself. A right click on the picture has Read QR code either way." keywords="qr code scan picture image barcode">
          <Switch label="Double-click a QR code to read it" checked={settings.qrDoubleClick} onChange={(qrDoubleClick) => update({ qrDoubleClick })} />
        </Row>
      </Section>
      <Section title="Pages">
        <Row setting="blockAutoplay" label="Block autoplay" hint="Sound and video wait until you press play or click the page, as in Safari and Firefox. Muted video still plays. Applies to pages as they load. Change it for one site from the padlock." keywords="autoplay video sound audio mute play">
          <Switch label="Block autoplay" checked={settings.blockAutoplay} onChange={(blockAutoplay) => update({ blockAutoplay })} />
        </Row>
        {Object.entries(settings.siteAutoplay)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([site, choice]) => (
            <Row key={site} label={site} hint={choice === 'allow' ? 'Autoplay allowed on this site' : 'Autoplay blocked on this site'} keywords="autoplay site exception">
              <Button
                variant="ghost"
                onClick={() => {
                  const { [site]: _old, ...rest } = settings.siteAutoplay
                  update({ siteAutoplay: rest })
                }}
              >
                Use the setting
              </Button>
            </Row>
          ))}
        <Row setting="jsonViewer" label="JSON viewer" hint="Pages of JSON show folded and coloured, with Raw and Copy." keywords="developer api json pretty">
          <Switch label="JSON viewer" checked={settings.jsonViewer} onChange={(jsonViewer) => update({ jsonViewer })} />
        </Row>
      </Section>
      <Section title="Downloads">
        <Row setting="downloadDir" label="Save files to" hint={settings.downloadDir || 'Downloads folder'} keywords="folder location">
          <Button onClick={() => void api().invoke('settings:pick-download-dir').then((downloadDir) => downloadDir && update({ downloadDir }))}>Change</Button>
        </Row>
        <Row setting="askWhereToSave" label="Ask where to save each file">
          <Switch label="Ask where to save each file" checked={settings.askWhereToSave} onChange={(askWhereToSave) => update({ askWhereToSave })} />
        </Row>
      </Section>
      <Section title="Download rules" description="Send some downloads to a folder of their own, by kind of file or by the site they come from." keywords="downloads folder sort organise pdf">
        <Searchable settings={['downloadRules']} text={`rules folder ${settings.downloadRules.map((rule) => `${rule.match} ${rule.folder}`).join(' ')}`}>
          <DownloadRulesEditor settings={settings} update={update} />
        </Searchable>
      </Section>
      <Section title="Spelling">
        <Row setting="spellCheck" label="Check spelling" hint="The dictionary is downloaded once from Google. What you type stays on this computer." keywords="spell checker">
          <Switch label="Check spelling" checked={settings.spellCheck} onChange={(spellCheck) => update({ spellCheck })} />
        </Row>
        {spellLanguages.length > 0 && settings.spellCheck && (
          <Row setting="spellLanguage" label="Language" keywords="dictionary">
            <RowSelect aria-label="Spelling language" value={settings.spellLanguage} onChange={(e) => update({ spellLanguage: e.target.value })}>
              <option value="">Same as this computer</option>
              {spellLanguages.map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </RowSelect>
          </Row>
        )}
      </Section>
    </>
  )
}

function PerformancePage({ settings, update }: { settings: Settings; update: Update }) {
  return (
    <>
      <Section title="Speed">
        <Row setting="performanceMode" label="Performance Mode" hint={`Background tabs sleep after ${PERFORMANCE_SLEEP_MINUTES} minutes, newly opened pages wait for a press before playing sound or video, and scTerra drops its animations and blur.`} keywords="speed fast slow battery animations">
          <Switch
            label="Performance Mode"
            checked={settings.performanceMode}
            onChange={(performanceMode) => update({ performanceMode })}
          />
        </Row>
      </Section>
      <Section title="Memory" keywords="ram">
        <Row setting="sleepAfterMinutes" label="Sleep background tabs" hint={settings.performanceMode ? `Performance Mode sleeps tabs within ${PERFORMANCE_SLEEP_MINUTES} minutes while it's on.` : 'Frees memory. Tabs reload when you open them.'} keywords="discard unload">
          <RowSelect aria-label="Sleep background tabs" value={settings.sleepAfterMinutes} onChange={(e) => update({ sleepAfterMinutes: Number(e.target.value) })}>
            <option value={0}>Never</option>
            <option value={15}>After 15 minutes</option>
            <option value={30}>After 30 minutes</option>
            <option value={60}>After 1 hour</option>
            <option value={120}>After 2 hours</option>
          </RowSelect>
        </Row>
        <Row setting="memorySaver" label="Memory saver" hint="When your computer runs low on memory, the background tabs you looked at longest ago sleep until there's room. Tabs playing sound and the ones you're using stay awake.">
          <Switch label="Memory saver" checked={settings.memorySaver} onChange={(memorySaver) => update({ memorySaver })} />
        </Row>
        <Row setting="archiveAfterDays" label="Archive unused tabs" hint="Closes tabs left unused and keeps them under Archived tabs, to bring back. Pinned and playing tabs stay." keywords="close old tabs">
          <RowSelect aria-label="Archive unused tabs" value={settings.archiveAfterDays} onChange={(e) => update({ archiveAfterDays: Number(e.target.value) as Settings['archiveAfterDays'] })}>
            {ARCHIVE_CHOICES.map((days) => (
              <option key={days} value={days}>
                {days === 0 ? 'Never' : days === 1 ? 'After a day unused' : `After ${days} days unused`}
              </option>
            ))}
          </RowSelect>
        </Row>
        <LinkRow label="Task Manager" hint="What each tab and part of scTerra is using." address="sc://tasks" keywords="cpu processes" />
      </Section>
    </>
  )
}

function PrivacyPage({ settings, update }: { settings: Settings; update: Update }) {
  const [offHosts, setOffHosts] = useState<string[]>([])
  const [crashes, setCrashes] = useState<CrashEntry[]>([])
  const [drm, setDrm] = useState<DrmStatus | null>(null)
  useEffect(() => {
    void api().invoke('drm:status').then(setDrm)
    // A first download finishes while Settings is open.
    const timer = setInterval(() => void api().invoke('drm:status').then(setDrm), 4000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    void api().invoke('privacy:off-hosts').then(setOffHosts)
    void api().invoke('reports:list').then(setCrashes)
  }, [])
  return (
    <>
      <div id="clear-data" className="scroll-mt-4">
        <Section title="Clear browsing data" description="Ctrl Shift Delete opens this." keywords="delete erase wipe history cookies cache">
          <ClearDataPanel />
        </Section>
      </div>
      <Section title="Ads and trackers" keywords="protection privacy">
        <BlockingRows settings={settings} update={update} />
        <Row setting="rejectCookieBanners" label="Reject cookie banners" hint="Presses Reject or Only necessary on cookie banners for you. It never accepts. Sites with tracking protection off are left alone." keywords="consent gdpr">
          <Switch label="Reject cookie banners" checked={settings.rejectCookieBanners} onChange={(rejectCookieBanners) => update({ rejectCookieBanners })} />
        </Row>
        <Row setting="cleanLinks" label="Clean links" hint="Takes tracking tags like utm_source and fbclid off addresses as pages open. Sites where tracking protection is off keep theirs." keywords="utm fbclid gclid tracking parameters query strip">
          <Switch label="Clean links" checked={settings.cleanLinks} onChange={(cleanLinks) => update({ cleanLinks })} />
        </Row>
        <Row setting="globalPrivacyControl" label="Global Privacy Control" hint="Tells every site you don’t want your data sold or shared. Some places, such as California, make sites honour it." keywords="gpc do not track dnt sell share">
          <Switch label="Global Privacy Control" checked={settings.globalPrivacyControl} onChange={(globalPrivacyControl) => update({ globalPrivacyControl })} />
        </Row>
      </Section>
      {offHosts.length > 0 && (
        <Section title="Sites with tracking protection off" keywords="exceptions allowlist">
          {offHosts.map((host) => (
            <Row key={host} label={host}>
              <Button
                variant="ghost"
                onClick={() => {
                  void api().invoke('privacy:toggle-site', host)
                  setOffHosts(offHosts.filter((h) => h !== host))
                }}
              >
                Turn on
              </Button>
            </Row>
          ))}
        </Section>
      )}
      <Section title="Secure connections" keywords="protection network">
        <Row setting="httpsOnly" label="HTTPS-only mode" hint="Moves sites to secure connections, and asks before using an insecure one." keywords="secure ssl">
          <Switch label="HTTPS-only mode" checked={settings.httpsOnly} onChange={(httpsOnly) => update({ httpsOnly })} />
        </Row>
        <Row setting="secureDns" label="Encrypted DNS" hint="Hides which sites you look up from your network. If you pick a service and it can't be reached, pages won't load." keywords="doh dns over https cloudflare quad9 google">
          <RowSelect aria-label="Encrypted DNS" value={settings.secureDns} onChange={(e) => update({ secureDns: e.target.value as Settings['secureDns'] })}>
            {Object.entries(SECURE_DNS).map(([id, { name }]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </RowSelect>
        </Row>
      </Section>
      <Section title="Passwords and sign-ins">
        <LinkRow label="Passwords" hint="Saved logins, two-step codes, autofill and leak checks." address="sc://passwords" keywords="vault login autofill master password addresses" />
        <Row setting="keepSignIns" label="Stay signed in after closing" hint="Some sites sign you in only until the browser closes. This keeps those sign-ins, as Chrome does when it continues where you left off. Applies to sign-ins from now on." keywords="cookies session login">
          <Switch label="Stay signed in after closing" checked={settings.keepSignIns} onChange={(keepSignIns) => update({ keepSignIns })} />
        </Row>
      </Section>
      <Section title="Forget when scTerra closes" description="Their cookies, site data and history are cleared each time scTerra closes." keywords="cookies clear data">
        <Searchable settings={['forgetOnClose']} text={`sites cookies ${settings.forgetOnClose.join(' ')}`}>
          <ForgetOnClose settings={settings} update={update} />
        </Searchable>
      </Section>
      <Section title="Forget when its last tab closes" description="Cookies and site data are cleared once no tab is left on the site, so you're signed out until you go back. History is kept." keywords="cookies clear data cookie autodelete tabs">
        <Searchable settings={['forgetOnTabsClose']} text={`sites cookies tabs ${settings.forgetOnTabsClose.join(' ')}`}>
          <ForgetOnClose settings={settings} update={update} when="tabs" />
        </Searchable>
      </Section>
      <Section title="Protected content" description="Netflix, Spotify, Disney+ and other services encrypt their video and music (DRM). scTerra plays it with Google’s Widevine, downloaded the first time it starts." keywords="drm widevine netflix spotify disney prime video eme encrypted media">
        <Row setting="protectedContent" label="Play protected content" hint={drmStatusText(drm ?? { state: 'off', version: null, error: null }, settings.protectedContent)} keywords="drm widevine">
          <Switch label="Play protected content" checked={settings.protectedContent} onChange={(protectedContent) => update({ protectedContent })} />
        </Row>
      </Section>
      <Section title="More privacy tools">
        <LinkRow label="Site blocker" hint="Block sites by time, Focus Mode or category." address="sc://blocker" keywords="focus study distractions" />
        <Row setting="vpnInstalled" label="VPN" hint={settings.vpnInstalled ? "Send scTerra's traffic through your own connection. Turn this off to remove the VPN: its button, menu rows and Xray core." : 'Removed. Turn this on to install it again, with any connections you kept.'} keywords="proxy xray remove install uninstall">
          <div className="flex items-center gap-2">
            {settings.vpnInstalled && <Button onClick={() => open('sc://vpn')}>Open</Button>}
            <Switch
              label={settings.vpnInstalled ? 'Remove VPN' : 'Install VPN'}
              checked={settings.vpnInstalled}
              onChange={(vpnInstalled) => {
                update({ vpnInstalled })
                window.dispatchEvent(new CustomEvent(VPN_INSTALLED_EVENT, { detail: vpnInstalled }))
              }}
            />
          </div>
        </Row>
        {settings.vpnInstalled && (
          <Row setting="vpnFailover" label="Switch VPN servers when one stops" hint="Checks every second, and moves to the quickest server in the same group that answers, within about 5 seconds." keywords="vpn failover location server down reconnect automatic">
            <Switch label="Switch VPN servers when one stops" checked={settings.vpnFailover} onChange={(vpnFailover) => update({ vpnFailover })} />
          </Row>
        )}
      </Section>
      <Section title="Crash reports and usage" keywords="telemetry diagnostics">
        <Row setting="crashReports" label="Send crash reports" hint="The type of crash, the version and your operating system. Never pages, addresses or messages.">
          <Switch label="Send crash reports" checked={settings.crashReports} onChange={(crashReports) => update({ crashReports })} />
        </Row>
        <Row setting="usageStats" label="Send usage stats" hint="Once a day: only the version and your operating system.">
          <Switch label="Send usage stats" checked={settings.usageStats} onChange={(usageStats) => update({ usageStats })} />
        </Row>
        <Row label={crashes.length === 0 ? 'No crashes recorded' : `${crashes.length} ${crashes.length === 1 ? 'crash' : 'crashes'} recorded on this device`}>
          {crashes.length > 0 && (
            <Button
              variant="ghost"
              onClick={() => {
                void api().invoke('reports:clear')
                setCrashes([])
              }}
            >
              Clear
            </Button>
          )}
        </Row>
        {crashes.slice(0, 5).map((crash) => (
          <Row key={crash.at} label={`${crash.kind}: ${crash.reason}`} hint={new Date(crash.at).toLocaleString()} />
        ))}
      </Section>
    </>
  )
}

/** What sites may do, each list kept where it's changed: the padlock, a tab's menu or the address bar. */
function SitesPage({ settings, update }: { settings: Settings; update: Update }) {
  const [permissions, setPermissions] = useState<PermissionDecision[]>([])
  useEffect(() => void api().invoke('permissions:list').then(setPermissions), [])
  return (
    <>
      <Section title="Allowed and blocked" description="Camera, microphone, location, notifications and the like, as you answered each site." keywords="site permissions camera microphone location notifications allowed blocked">
        {permissions.length === 0 && <Row label="No sites have asked for anything yet" />}
        {permissions.map(({ origin, permission, allowed }) => (
          <Row
            key={`${origin}:${permission}`}
            label={origin}
            hint={permission.startsWith('app:') ? `Allowed to open ${permission.slice(4)}: links` : `${allowed ? 'Allowed' : 'Blocked'} to ${PERMISSION_LABELS[permission as SitePermission]}`}
          >
            <Button
              variant="ghost"
              onClick={() => {
                void api().invoke('permissions:revoke', origin, permission)
                setPermissions(permissions.filter((p) => !(p.origin === origin && p.permission === permission)))
              }}
            >
              Reset
            </Button>
          </Row>
        ))}
      </Section>
      <Section title="Notifications" description="Notifications from sites you allowed are listed under More, Notifications, shown or not. Held ones wait there." keywords="do not disturb dnd quiet focus alerts">
        <Row setting="notificationQuiet" label="Hold notifications" hint="Held notifications never pop up; the site still thinks they were shown.">
          <RowSelect aria-label="Hold notifications" value={settings.notificationQuiet} onChange={(e) => update({ notificationQuiet: e.target.value as Settings['notificationQuiet'] })}>
            <option value="never">Never, show them</option>
            <option value="focus">During focus sessions</option>
            <option value="always">Always: do not disturb</option>
          </RowSelect>
        </Row>
        <Row setting="quietNotificationRequests" label="Quieter requests" hint="A site that asks to send notifications without being clicked gets a crossed bell in the address bar instead of a popup. Press the bell to answer. Once you've refused most sites, every request is quiet." keywords="permission prompt popup ask bell">
          <RowSelect aria-label="Quieter requests" value={settings.quietNotificationRequests} onChange={(e) => update({ quietNotificationRequests: e.target.value as Settings['quietNotificationRequests'] })}>
            <option value="auto">When a site asks unprompted</option>
            <option value="always">For every request</option>
            <option value="never">Never, always ask</option>
          </RowSelect>
        </Row>
      </Section>
      {Object.keys(settings.siteContent).length > 0 && (
        <Section title="Site settings" description="What these sites can’t do. Change one from the padlock in the address bar." keywords="javascript scripts images pictures pop-ups drm block noscript">
          {Object.entries(settings.siteContent)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([site, blocks]) => (
              <Row key={site} label={site} hint={`Blocked: ${SITE_CONTENT_BLOCKS.filter((one) => blocks.includes(one.id)).map((one) => siteBlockWord(one.label)).join(', ')}`}>
                <Button
                  variant="ghost"
                  onClick={() => {
                    const { [site]: _old, ...rest } = settings.siteContent
                    update({ siteContent: rest })
                  }}
                >
                  Allow all
                </Button>
              </Row>
            ))}
        </Section>
      )}
      <Section title="Pop-ups" description="Sites can open pop-ups when you click something on them. Ones that try without a click are stopped, and the address bar offers them. These sites may open them whenever they like." keywords="popup blocker windows new tabs">
        <SiteList sites={settings.popupsAllowed} empty="No sites yet. Allow one from the pop-up button in the address bar." onRemove={(site) => update({ popupsAllowed: settings.popupsAllowed.filter((other) => other !== site) })} />
      </Section>
      {settings.awakeSites.length > 0 && (
        <Section title="Sites kept awake" description="Tabs on these sites never sleep, so mail and chat keep notifying. Keep a site awake from its tab’s menu, under This page and site." keywords="sleep memory saver always active">
          <SiteList sites={settings.awakeSites} empty="" removeLabel="Let it sleep" onRemove={(site) => update({ awakeSites: settings.awakeSites.filter((other) => other !== site) })} />
        </Section>
      )}
      {settings.mutedSites.length > 0 && (
        <Section title="Muted sites" description="Every tab on these sites is muted. Mute or unmute a site from its tab’s menu, under This page and site." keywords="sound audio silence">
          <SiteList sites={settings.mutedSites} empty="" removeLabel="Unmute" onRemove={(site) => update({ mutedSites: settings.mutedSites.filter((other) => other !== site) })} />
        </Section>
      )}
    </>
  )
}

function SyncSection({ settings, update }: { settings: Settings; update: Update }) {
  const [sync, setSync] = useState<SyncStatus | null>(null)
  const [syncFolder, setSyncFolder] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [syncError, setSyncError] = useState<string | null>(null)
  useEffect(() => void api().invoke('sync:status').then(setSync), [])
  const ready = Boolean(syncFolder) && passphrase.length >= 10
  return (
    <Section title="Sync" description="Bookmarks, history and settings, encrypted into a folder you already sync, such as Syncthing or Dropbox.">
      {sync?.folder ? (
        <>
          <Row label={sync.folder} hint={sync.error ?? (sync.lastSync ? `Last synced ${new Date(sync.lastSync).toLocaleString()}` : 'Waiting for the first sync')}>
            <div className="flex gap-2">
              <Button onClick={() => void api().invoke('sync:run').then(setSync)}>Sync now</Button>
              <Button variant="ghost" onClick={() => void api().invoke('sync:disable').then(() => api().invoke('sync:status')).then(setSync)}>
                Turn off
              </Button>
            </div>
          </Row>
          <Row setting="syncHistory" label="Include history">
            <Switch label="Include history" checked={settings.syncHistory} onChange={(syncHistory) => update({ syncHistory })} />
          </Row>
        </>
      ) : (
        <>
          <Row label="Sync folder" hint={syncFolder || 'No folder chosen yet.'}>
            <Button onClick={() => void api().invoke('sync:pick-folder').then((folder) => folder && setSyncFolder(folder))}>Choose</Button>
          </Row>
          <Row label="Passphrase" hint="Use the same one on each device. It can't be recovered if it's lost.">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!ready) return
                setSyncError(null)
                void api()
                  .invoke('sync:enable', syncFolder, passphrase)
                  .then((status) => {
                    setSync(status)
                    setPassphrase('')
                  })
                  .catch((error: Error) => setSyncError(error.message.replace(/^.*Error: /, '')))
              }}
            >
              <Input aria-label="Sync passphrase" type="password" placeholder="10 characters or more" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
              <Button type="submit" disabled={!ready}>
                Turn on
              </Button>
            </form>
          </Row>
          {syncError && <Row label={syncError} tone="danger" />}
        </>
      )}
    </Section>
  )
}

function DataPage({ settings, update }: { settings: Settings; update: Update }) {
  const [sources, setSources] = useState<ImportSource[]>([])
  const [imported, setImported] = useState<Record<string, ImportResult>>({})
  const [importing, setImporting] = useState<string | null>(null)
  const [importProblem, setImportProblem] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<{ current: string; names: string[] }>({ current: '', names: [] })
  const [newProfile, setNewProfile] = useState('')
  useEffect(() => {
    void api().invoke('import:sources').then(setSources)
    void api().invoke('profiles:list').then(setProfiles)
  }, [])
  const profileName = newProfile.trim()
  const validName = /^[\w -]{1,40}$/.test(profileName)
  return (
    <>
      <SyncSection settings={settings} update={update} />
      <Section title="Import from another browser" keywords="chrome firefox edge brave migrate">
        {sources.length === 0 && <Row label="No other browsers found on this computer" />}
        {sources.map((source) => (
          <Row key={source.id} label={source.name} hint={imported[source.id] ? `Added ${imported[source.id]!.bookmarks} bookmarks and ${imported[source.id]!.history} history entries` : 'Bookmarks and history. Passwords are not imported.'}>
            <Button
              disabled={importing !== null}
              onClick={() => {
                setImporting(source.id)
                setImportProblem(null)
                void api()
                  .invoke('import:run', source.id)
                  .then((result) => setImported((all) => ({ ...all, [source.id]: result })))
                  .catch(() => setImportProblem(`Couldn’t read ${source.name}’s files. Close it and try again.`))
                  .finally(() => setImporting(null))
              }}
            >
              {importing === source.id ? 'Importing…' : 'Import'}
            </Button>
          </Row>
        ))}
        {importProblem && <Row label={importProblem} tone="danger" />}
      </Section>
      <Section title="Profiles" description="Each profile has its own tabs, history, bookmarks and logins." keywords="accounts people work personal">
        {profiles.names.map((name) => (
          <Row key={name} label={name} hint={name === profiles.current ? 'This window' : undefined}>
            {name !== profiles.current && (
              <Button variant="ghost" onClick={() => void api().invoke('profiles:open', name)}>
                Open
              </Button>
            )}
          </Row>
        ))}
        <Row label="New profile" hint={profileName && !validName ? 'Letters, numbers, spaces and dashes, up to 40.' : undefined}>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!validName) return
              void api().invoke('profiles:open', profileName)
              setNewProfile('')
            }}
          >
            <Input aria-label="Profile name" placeholder="Name" value={newProfile} onChange={(e) => setNewProfile(e.target.value)} />
            <Button type="submit" disabled={!validName}>
              {profiles.names.includes(profileName) ? 'Open' : 'Create and open'}
            </Button>
          </form>
        </Row>
      </Section>
      <BackupSection />
    </>
  )
}

function ExtensionsSection({ settings, update }: { settings: Settings; update: Update }) {
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([])
  const [extensionError, setExtensionError] = useState<string | null>(null)
  useEffect(() => void api().invoke('extensions:list').then(setExtensions), [])
  return (
    <Section title="Extensions" keywords="add-ons addons plugins chrome">
      {extensions.map((extension) => (
        <Row key={extension.id} label={extension.name} hint={`Version ${extension.version}${extension.newTab ? '. Shows its own new tab page' : ''}`}>
          <div className="flex items-center gap-2">
            <Switch
              label={`Turn on ${extension.name}`}
              checked={extension.enabled}
              onChange={(enabled) => {
                setExtensions((all) => all.map((e) => (e.id === extension.id ? { ...e, enabled } : e)))
                void api().invoke('extensions:set-enabled', extension.id, enabled)
              }}
            />
            <ConfirmButton
              variant="ghost"
              confirmLabel="Remove it?"
              onConfirm={() => {
                void api().invoke('extensions:remove', extension.id)
                setExtensions((all) => all.filter((e) => e.id !== extension.id))
              }}
            >
              Remove
            </ConfirmButton>
          </div>
        </Row>
      ))}
      <Row label="Chrome Web Store" hint="Install most Chrome extensions, including password managers.">
        <Button onClick={() => void api().invoke('extensions:open-store')}>Open</Button>
      </Row>
      <Row label="Add an unpacked extension" hint="Choose a folder holding a Chrome extension." keywords="developer load">
        <Button
          onClick={() => {
            setExtensionError(null)
            void api()
              .invoke('extensions:add')
              .then(() => api().invoke('extensions:list'))
              .then(setExtensions)
              .catch(() => setExtensionError("That folder isn't a working extension."))
          }}
        >
          Add
        </Button>
      </Row>
      {extensionError && <Row label={extensionError} tone="danger" />}
      <Row setting="extensionDisplay" label="Open extensions in" hint={settings.extensionDisplay === 'panel' ? 'Popups, side panels and small windows all open under the Extensions button.' : 'The older way: side panels beside the page, and small windows of their own.'} keywords="popup">
        <RowSelect aria-label="Open extensions in" value={settings.extensionDisplay} onChange={(e) => update({ extensionDisplay: e.target.value as Settings['extensionDisplay'] })}>
          <option value="panel">A panel under the toolbar button</option>
          <option value="window">Their own windows and side panels</option>
        </RowSelect>
      </Row>
      <Row setting="extensionSidePanels" label="Side panels" hint={settings.extensionSidePanels === 'beside' ? 'Side panels, like Sider’s, stay open beside the page while you use it.' : 'Side panels open under the Extensions button, and close when you click the page.'}>
        <RowSelect aria-label="Side panels" value={settings.extensionSidePanels} onChange={(e) => update({ extensionSidePanels: e.target.value as Settings['extensionSidePanels'] })}>
          <option value="beside">Beside the page</option>
          <option value="popover">Under the toolbar button</option>
        </RowSelect>
      </Row>
    </Section>
  )
}

function InstalledApps() {
  const [apps, setApps] = useState<WebApp[]>([])
  useEffect(() => void api().invoke('apps:list').then(setApps), [])
  return (
    <Section title="Installed apps" keywords="pwa web apps sites windows">
      {apps.length === 0 && <Row label="No sites installed yet" hint="In a tab, open the More menu and choose Install this site as an app." />}
      {apps.map((entry) => (
        <Row key={entry.id} label={entry.name} hint={entry.url}>
          <div className="flex gap-2">
            <Button onClick={() => void api().invoke('apps:open', entry.url)}>Open</Button>
            <Button
              variant="ghost"
              onClick={() => {
                void api().invoke('apps:remove', entry.id)
                setApps(apps.filter((other) => other.id !== entry.id))
              }}
            >
              Remove
            </Button>
          </div>
        </Row>
      ))}
    </Section>
  )
}

/**
 * The assistant using apps. Turning it on goes through the main process, which asks with the
 * warning first; turning it off is a plain switch.
 */
function AppsRow({ on, update }: { on: boolean; update: Update }) {
  const [unsupported, setUnsupported] = useState<string | null>(null)
  useEffect(() => {
    void api().invoke('apps:support').then(setUnsupported)
  }, [])
  return (
    <Row
      setting="appControl"
      label="Let it use apps"
      hint={
        <>
          When you ask, the assistant can open an app on this computer and click and type in it, with your yes for each app, once or from then on. Esc, Stop or {APPS_STOP_KEY_LABEL} ends it at any moment.
          <span className="mt-1.5 block font-medium text-ink">{APPS_DISCLAIMER}</span>
          {unsupported && <span className="mt-1.5 block">{unsupported}</span>}
        </>
      }
      keywords="apps desktop computer use control click type open programs automation agent"
    >
      <Switch
        label="Let it use apps"
        checked={on}
        onChange={(next) => {
          if (next) void api().invoke('apps:enable')
          else update({ appControl: false })
        }}
      />
    </Row>
  )
}

/** The apps it opens without asking, only there once one has been allowed. */
function AllowedApps({ apps, update }: { apps: AllowedApp[]; update: Update }) {
  if (apps.length === 0) return null
  return (
    <Searchable settings={['appsAllowed']} text={`always allowed apps ${apps.map(({ name }) => name).join(' ')}`}>
      <div role="group" aria-label="Apps it opens without asking" className="flex flex-col py-3">
        <h3 className="text-md font-medium">Apps it opens without asking</h3>
        <ul className="flex flex-col">
          {apps.map((app) => (
            <li key={`${app.id} ${app.program}`} className="flex min-h-11 items-center justify-between gap-4">
              <span className="min-w-0 truncate" title={app.program}>
                {app.name}
              </span>
              <Button size="sm" aria-label={`Ask again for ${app.name}`} onClick={() => update({ appsAllowed: apps.filter((one) => one !== app) })}>
                Ask again
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Searchable>
  )
}

function AiPage({ settings, update }: { settings: Settings; update: Update }) {
  return (
    <>
      <Section title="Assistant" keywords="ai chat">
        <LinkRow label="AI providers and models" hint="Add your own key, a model on this computer, or use scTerra AI." address="sc://ai" keywords="api key openai anthropic claude ollama skills" />
        <Row setting="assistantSite" label="In the side panel" hint={settings.assistantSite === 'scterra' ? 'The assistant beside a page, from the toolbar. Claude or ChatGPT can take its place, as their own websites.' : `${chatSite(settings.assistantSite)!.host}, signed in with your own account. scTerra doesn’t send it your pages.`} keywords="claude chatgpt openai anthropic sidebar chatbot assistant provider">
          <RowSelect aria-label="In the side panel" value={settings.assistantSite} onChange={(e) => update({ assistantSite: e.target.value as Settings['assistantSite'] })}>
            <option value="scterra">scTerra’s assistant</option>
            {CHAT_SITES.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </RowSelect>
        </Row>
        <Row setting="replyStyle" label="Reply style" hint={REPLY_STYLES.find((style) => style.id === settings.replyStyle)?.description} keywords="tone concise short explanatory steps length">
          <RowSelect aria-label="Reply style" value={settings.replyStyle} onChange={(e) => update({ replyStyle: e.target.value as Settings['replyStyle'] })}>
            {REPLY_STYLES.map((style) => (
              <option key={style.id} value={style.id}>
                {style.name}
              </option>
            ))}
          </RowSelect>
        </Row>
        <Row setting="voiceInput" label="Microphone button" hint="Speak instead of typing. The recording goes only to an AI service you set up here (OpenAI, Gemini, Groq or a Whisper server of your own), and only while you hold it on." keywords="voice speech dictation whisper transcribe talk">
          <Switch label="Microphone button" checked={settings.voiceInput} onChange={(voiceInput) => update({ voiceInput })} />
        </Row>
        <Row setting="assistantStatusLine" label="Status line" hint="Under the assistant's box: this chat's tokens and cost, and how full the model's memory is. /compact sums up a long chat." keywords="tokens cost context usage meter">
          <Switch label="Status line" checked={settings.assistantStatusLine} onChange={(assistantStatusLine) => update({ assistantStatusLine })} />
        </Row>
      </Section>
      <Section title="What it may do" keywords="ai assistant permissions">
        <Row setting="assistantHistory" label="Let it look through my history" hint="When you ask about something you read before, the assistant can search your history by itself. Only page titles and addresses go to the model, never the pages, and sites with AI off are left out." keywords="browsing history search remember article">
          <Switch label="Let it look through my history" checked={settings.assistantHistory} onChange={(assistantHistory) => update({ assistantHistory })} />
        </Row>
        <AppsRow on={settings.appControl} update={update} />
        {settings.appControl && <AllowedApps apps={settings.appsAllowed} update={update} />}
        <Row setting="agentPlanFirst" label="Act on page: plan first" hint="The assistant shows its plan before acting on a page. Once you approve it, steps that only read the page run without asking; clicks and typing still ask." keywords="agent mode approve steps">
          <Switch label="Act on page: plan first" checked={settings.agentPlanFirst} onChange={(agentPlanFirst) => update({ agentPlanFirst })} />
        </Row>
      </Section>
      <Section title="Chats and notes" keywords="ai assistant">
        <Row setting="saveChats" label="Keep chats on this device" hint="Page text sent with a message isn't kept." keywords="history save">
          <Switch label="Keep chats on this device" checked={settings.saveChats} onChange={(saveChats) => update({ saveChats })} />
        </Row>
        <Row label="Saved chats" keywords="delete clear">
          <ConfirmButton variant="ghost" onConfirm={() => void api().invoke('chats:clear')}>
            Delete all
          </ConfirmButton>
        </Row>
        <Row setting="notesFolder" label="Notes folder" hint={settings.notesFolder ? `“Save as a note” writes Markdown files to ${settings.notesFolder}` : '“Save as a note” asks where each time. Pick a folder, such as an Obsidian vault, to save straight there.'} keywords="obsidian markdown save answer note">
          <div className="flex gap-1.5">
            {settings.notesFolder && (
              <Button variant="ghost" onClick={() => update({ notesFolder: '' })}>
                Ask each time
              </Button>
            )}
            <Button onClick={() => void api().invoke('settings:pick-download-dir').then((notesFolder) => notesFolder && update({ notesFolder }))}>{settings.notesFolder ? 'Change' : 'Choose'}</Button>
          </div>
        </Row>
      </Section>
      <Section title="Translation" keywords="translate language">
        <Row setting="translateEngine" label="Translate with" hint={settings.translateEngine === 'google' ? "Free, with no key. The page's text goes to Google when you translate." : 'Uses your AI model and its credit, and only covers the start of long pages.'}>
          <RowSelect aria-label="Translate with" value={settings.translateEngine} onChange={(e) => update({ translateEngine: e.target.value as Settings['translateEngine'] })}>
            <option value="google">Google Translate</option>
            <option value="ai">Your AI model</option>
          </RowSelect>
        </Row>
        <Row setting="translateTo" label="Translate pages into">
          <RowSelect aria-label="Translate pages into" value={settings.translateTo} onChange={(e) => update({ translateTo: e.target.value as Settings['translateTo'] })}>
            {TRANSLATE_LANGUAGES.map((language) => (
              <option key={language}>{language}</option>
            ))}
          </RowSelect>
        </Row>
      </Section>
    </>
  )
}

function ExtensionsPage({ settings, update }: { settings: Settings; update: Update }) {
  return (
    <>
      <ExtensionsSection settings={settings} update={update} />
      <InstalledApps />
      <MiniAppsSection />
    </>
  )
}

function BackupSection() {
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  return (
    <Section title="Back up settings" description="A file of your settings, to keep or to bring to another computer. Passwords, keys and history aren't in it." keywords="export import file backup restore transfer">
      <Row label="Export settings" hint={note && !note.error ? note.text : 'Saves a .json file.'}>
        <Button onClick={() => void api().invoke('settings:export').then((saved) => saved && setNote({ text: 'Saved.' }))}>Export</Button>
      </Row>
      <Row label="Import settings" hint="Replaces the settings the file holds. Folders and this computer's own choices stay.">
        <Button
          onClick={() => {
            setNote(null)
            void api()
              .invoke('settings:import')
              .then((count) => {
                if (count === null) return
                // The whole page reflects the new settings, including its colours.
                location.reload()
              })
              .catch((error: Error) => setNote({ text: error.message.replace(/^.*Error: /, ''), error: true }))
          }}
        >
          Import
        </Button>
      </Row>
      {note?.error && <Row label={note.text} tone="danger" />}
    </Section>
  )
}

/** For when a new version misbehaves: the release before it, put in the same way an update is. */
function GoBackRow({ busy, onState }: { busy: boolean; onState: (state: UpdateState) => void }) {
  const [previous, setPrevious] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    void api()
      .invoke('updates:previous')
      .then(setPrevious)
      .catch(() => setPrevious(null))
  }, [])
  if (!previous) return null
  return (
    <Row
      label={`Go back to version ${previous}`}
      hint={confirming ? 'Automatic updates turn off, so it stays on this version until you check for updates again.' : 'If this version gives you trouble. Your tabs, settings and data stay as they are.'}
      keywords="downgrade rollback previous older version"
    >
      {confirming ? (
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setConfirming(false)
              void api().invoke('updates:rollback', previous).then(onState)
            }}
          >
            Download {previous}
          </Button>
        </div>
      ) : (
        <Button disabled={busy} onClick={() => setConfirming(true)}>
          Go back
        </Button>
      )}
    </Row>
  )
}

/** What leads a version's notes; the rest, mostly fixes, wait behind a button. */
const LEADING_NOTES = 5

/** What recent versions brought. Opening it counts as having seen the note after an update. */
function WhatsNewSection() {
  const [all, setAll] = useState(false)
  const [whole, setWhole] = useState<string | null>(null)
  // A search looks through every note, so what it found has to be there to see.
  const searching = useContext(SearchScope).words.length > 0
  useEffect(() => {
    void api()
      .invoke('updates:state')
      .then((state) => {
        if (state.whatsNew) void api().invoke('updates:seen')
      })
  }, [])
  const shown = all ? WHATS_NEW : WHATS_NEW.slice(0, 1)
  return (
    <div id="whats-new" className="scroll-mt-6 rounded-lg">
      <Section title="What’s new">
        {shown.map((notes) => {
          const cut = !searching && whole !== notes.version && notes.items.length > LEADING_NOTES + 1
          return (
            <Searchable key={notes.version} text={`what's new ${notes.version} ${notes.items.join(' ')}`}>
              <div className="flex flex-col gap-2 py-3">
                <div className="flex items-baseline gap-2">
                  <span className="font-medium">Version {notes.version}</span>
                  <span className="text-sm text-ink-2">{new Date(notes.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                </div>
                <ul className="flex max-w-[72ch] list-disc flex-col gap-1.5 pl-5 text-ink-2">
                  {(cut ? notes.items.slice(0, LEADING_NOTES) : notes.items).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                {cut && (
                  <button type="button" onClick={() => setWhole(notes.version)} className="sc-link self-start">
                    {notes.items.length - LEADING_NOTES} more changes in {notes.version}
                  </button>
                )}
              </div>
            </Searchable>
          )
        })}
        {WHATS_NEW.length > 1 && (
          <div className="-ml-3">
            <Button variant="ghost" onClick={() => setAll(!all)}>
              {all ? 'Show less' : 'Earlier versions'}
            </Button>
          </div>
        )}
      </Section>
    </div>
  )
}

function AboutPage({ settings, update }: { settings: Settings; update: Update }) {
  const [version, setVersion] = useState<ReturnType<InternalCommands['browser:version']> | null>(null)
  useEffect(() => {
    void api().invoke('browser:version').then(setVersion)
  }, [])
  return (
    <>
      <Searchable text="scTerra logo version Chromium Electron">
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <Logo />
          {version && (
            <p>
              Version {version.app}
              <span className="block text-sm text-ink-2">
                Chromium {version.chromium}, Electron {version.electron}
              </span>
            </p>
          )}
        </div>
      </Searchable>
      <UpdatesSection settings={settings} update={update} />
      <WhatsNewSection />
      <AdminRightsSection />
      <TerminalSection />
      <Section title="scTerra">
        <LinkRow label="Flags" hint="Experimental switches, and some just for fun." address="sc://flags" keywords="experiments labs" />
        <Row label="Welcome intro" hint="Browse the World.">
          <Button variant="ghost" onClick={() => void api().invoke('welcome:replay')}>
            Play again
          </Button>
        </Row>
        <Row label="Copyright" hint="All Rights Reserved. Bundled open source parts keep their own licences." keywords="licence license">
          <span className="text-ink-2">© 2026 sc-simpledev</span>
        </Row>
      </Section>
    </>
  )
}

/** Found by a search here as well, though they're at sc://design since 1.3.0. */
const DESIGN = { prefix: DESIGN_PREFIX, address: 'sc://design/', groups: designGroups.list, pages: DESIGN_PAGES }

export const SettingsPage = () => <SettingsShell groups={settingsGroups} pages={GROUP_PAGES} search="Search settings" picker="Settings page" also={DESIGN} />

const GROUP_PAGES: Record<SettingsGroupId, (props: { settings: Settings; update: Update }) => ReactNode> = {
  tabs: TabsPage,
  search: SearchPage,
  browsing: BrowsingPage,
  performance: PerformancePage,
  privacy: PrivacyPage,
  data: DataPage,
  ai: AiPage,
  extensions: ExtensionsPage,
  sites: SitesPage,
  keyboard: KeyboardPage,
  about: AboutPage
}


