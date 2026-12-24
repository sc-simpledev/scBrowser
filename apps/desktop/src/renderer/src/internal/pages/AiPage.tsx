import { ChevronDown, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, cx, Icon, IconButton, Input, Notice, Select, Switch, Textarea } from '@scbrowser/ui'
import { DEFAULT_BROWSER_BOOST, DISCORD_BOOST, DISCORD_INVITE_ENDS, timesLabel, type AiBonusState, HOSTED_PROVIDER_ID, MAX_MEMORY_CHARS, SKILL_GALLERY, type MemoryNote, isInsecureEndpoint, PROVIDER_PRESETS, type AiState, type ProviderProtocol, type Skill } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { ConfirmCross } from '../ConfirmButton'
import { EmptyState } from '../EmptyState'
import { Field, FIELD_PAIR } from '../Field'
import { LIST, ROW, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { RowButtons } from '../RowButtons'
import { Row } from '../settingsParts'
import { SiteTile } from '../SiteTile'

const CUSTOM = 'custom'
const numberFormat = new Intl.NumberFormat()

const formatUsd = (amount: number) =>
  amount > 0 && amount < 0.01 ? 'under $0.01' : amount.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

/** Whether a chat reply that's ready, or waiting for a yes, tells you while you're elsewhere (1.1.7). */
function NotifyCard() {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => void api().invoke('settings:get').then((settings) => setOn(settings.assistantNotify)), [])
  if (on === null) return null
  return (
    <Card plain title="Notifications" flush>
      <Row label="Tell me when a reply is ready" hint="A desktop notification when a chat finishes, or waits for your yes, while you’re in another tab or app.">
        <Switch
          label="Tell me when a reply is ready"
          checked={on}
          onChange={(assistantNotify) => {
            setOn(assistantNotify)
            void api().invoke('settings:set', { assistantNotify })
          }}
        />
      </Row>
    </Card>
  )
}

/** Notes for the assistant: written here or with /remember, and sent with each message while on. */
function MemoryEditor() {
  const [notes, setNotes] = useState<MemoryNote[]>([])
  const [on, setOn] = useState(true)
  const [suggest, setSuggest] = useState(true)
  const [draft, setDraft] = useState('')
  const load = () => void api().invoke('memory:list').then(setNotes)
  useEffect(() => {
    load()
    void api().invoke('settings:get').then((settings) => {
      setOn(settings.aiMemory)
      setSuggest(settings.memorySuggestions)
    })
  }, [])
  const [full, setFull] = useState(false)
  const add = () => {
    if (!draft.trim()) return
    void api().invoke('memory:add', draft).then((note) => {
      setFull(!note)
      // With no room for it, the words stay to be added once there is.
      if (!note) return
      setDraft('')
      load()
    })
  }
  return (
    <Card plain title="Memory" description="Notes the assistant is told with every message. Type /remember in the assistant to add one. It never keeps anything without your click." flush>
      <Row label="Use memory" hint="Off, the notes stay here but aren’t sent.">
        <Switch
          label="Use memory"
          checked={on}
          onChange={(aiMemory) => {
            setOn(aiMemory)
            void api().invoke('settings:set', { aiMemory })
          }}
        />
      </Row>
      {on && (
        <Row label="Suggest things to remember" hint="When you mention a lasting preference, a reply may offer to remember it, with a Remember button.">
          <Switch
            label="Suggest things to remember"
            checked={suggest}
            onChange={(memorySuggestions) => {
              setSuggest(memorySuggestions)
              void api().invoke('settings:set', { memorySuggestions })
            }}
          />
        </Row>
      )}
      <form
        className="flex gap-2 pt-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Input aria-label="New note" className="min-w-0 flex-1" maxLength={MAX_MEMORY_CHARS} placeholder="I prefer short answers" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" disabled={!draft.trim()}>
          Add
        </Button>
      </form>
      {full && (
        <p role="alert" className="sc-error">
          Your notes are full. Remove some to make room.
        </p>
      )}
      {notes.length > 0 && (
        <ul aria-label="Notes" className={cx(LIST, 'gap-1 pt-2')}>
          {notes.map((note) => (
            <li key={note.id} className="group flex items-center gap-2">
              {/* Changed in place, so it's only drawn as a box while it's pointed at or typed in. */}
              <Input
                aria-label="Note"
                className="min-w-0 flex-1 border-transparent bg-transparent text-ellipsis group-hover:border-outline focus:border-outline"
                maxLength={MAX_MEMORY_CHARS}
                defaultValue={note.text}
                onBlur={(e) => e.target.value.trim() && e.target.value !== note.text && void api().invoke('memory:update', note.id, e.target.value).then(load)}
              />
              <IconButton size="sm" label="Remove note" className="mr-2" onClick={() => void api().invoke('memory:remove', note.id).then(() => (setFull(false), load()))}>
                <X size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** `main`: adding one is what the page is for right now, so its button is the teal one. */
function AddProvider({ onSaved, main }: { onSaved: () => void; main: boolean }) {
  const [preset, setPreset] = useState(PROVIDER_PRESETS[0]!.id)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [protocol, setProtocol] = useState<ProviderProtocol>('openai')
  const [apiKey, setApiKey] = useState('')
  const [headers, setHeaders] = useState('')
  const [models, setModels] = useState('')
  const [error, setError] = useState<string | null>(null)

  const chosen = PROVIDER_PRESETS.find((p) => p.id === preset)
  const address = chosen?.baseUrl ?? baseUrl
  // A hosted provider without its key would only fail on the first message.
  const ready = Boolean(address) && !(chosen?.needsKey && !apiKey.trim())

  const save = async () => {
    setError(null)
    try {
      await api().invoke('ai:save-provider', {
        id: null,
        name: chosen?.name ?? name,
        protocol: chosen?.protocol ?? protocol,
        baseUrl: address,
        models: models.split(/[\s,]+/).filter(Boolean),
        apiKey,
        headers
      })
      setApiKey('')
      setHeaders('')
      setName('')
      setBaseUrl('')
      setModels('')
      onSaved()
    } catch (failure) {
      // Electron prefixes remote errors with the channel; keep only the message.
      setError(failure instanceof Error ? failure.message.replace(/^.*Error: /, '') : "Couldn't save this provider.")
    }
  }

  return (
    // A form, so Enter in any field adds the provider.
    <form
      aria-label="Add a provider"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) void save()
      }}
    >
      <div className={FIELD_PAIR}>
        <Field label="Provider">
          <Select aria-label="Provider" className="w-full" value={preset} onChange={(e) => setPreset(e.target.value)}>
            {PROVIDER_PRESETS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
            <option value={CUSTOM}>Custom endpoint</option>
          </Select>
        </Field>
        {!chosen && (
          <>
            <Field label="Name">
              <Input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Base URL" hint="For example https://gateway.example.com/v1">
              <Input aria-label="Base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            </Field>
            <Field label="API format">
              <Select aria-label="API format" className="w-full" value={protocol} onChange={(e) => setProtocol(e.target.value as ProviderProtocol)}>
                <option value="openai">OpenAI-compatible</option>
                <option value="anthropic">Anthropic-compatible</option>
              </Select>
            </Field>
          </>
        )}
        {(!chosen || chosen.needsKey) && (
          <Field label="API key" hint="Encrypted on this device and sent only to this provider.">
            <Input aria-label="API key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </Field>
        )}
        {!chosen && (
          <>
            <Field label="Models" hint="Only needed if the endpoint can't list its models. Separate with spaces.">
              <Input aria-label="Models" value={models} onChange={(e) => setModels(e.target.value)} />
            </Field>
            <Field label="Extra headers" hint="One per line, as Name: value. Stored encrypted." className="col-span-full">
              <Textarea aria-label="Extra headers" rows={2} spellCheck={false} value={headers} onChange={(e) => setHeaders(e.target.value)} className="font-mono text-sm" />
            </Field>
          </>
        )}
      </div>
      {isInsecureEndpoint(address) && (
        <Notice tone="problem" icon={<TriangleAlert size={16} />}>
          This address isn't encrypted, so your key and pages can be read on the network.
        </Notice>
      )}
      {error && (
        <p role="alert" className="sc-error mt-0">
          {error}
        </p>
      )}
      <Button type="submit" variant={main ? 'primary' : 'secondary'} className="self-start" disabled={!ready}>
        Add provider
      </Button>
    </form>
  )
}

function ProviderRow({ provider, state, onChange }: { provider: AiState['providers'][number]; state: AiState; onChange: () => void }) {
  const [models, setModels] = useState<string[]>(provider.models)
  const [error, setError] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const chat = state.roles.chat
  const usage = state.usage[provider.id]
  const selected = chat?.providerId === provider.id ? chat.model : ''

  const load = useCallback(async () => {
    const result = await api().invoke('ai:models', provider.id)
    setModels(result.models)
    setError(result.error)
    setChecked(true)
  }, [provider.id])

  useEffect(() => void load(), [load])

  const options = selected && !models.includes(selected) ? [selected, ...models] : models

  return (
    <li className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SiteTile name={provider.name} />
        <div className={cx(ROW_TEXT, 'min-w-40')}>
          <span className={ROW_TITLE}>{provider.name}</span>
          <span className={ROW_META}>{provider.baseUrl}</span>
        </div>
        <span className="flex items-center gap-1">
          <Button size="sm" onClick={() => void load()}>
            Test connection
          </Button>
          <ConfirmCross large label={`Remove ${provider.name}`} confirmLabel="Remove?" onConfirm={() => void api().invoke('ai:remove-provider', provider.id).then(onChange)} />
        </span>
      </div>
      <div className={FIELD_PAIR}>
        <Field label="Model for chat">
          <Select aria-label={`Chat model for ${provider.name}`} className="w-full" value={selected} onChange={(e) => void api().invoke('ai:set-role', 'chat', { providerId: provider.id, model: e.target.value }).then(onChange)}>
            <option value="">Not used for chat</option>
            {options.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Model for quick tasks">
          <Select
            aria-label={`Quick model for ${provider.name}`}
            className="w-full"
            value={state.roles.fast?.providerId === provider.id ? state.roles.fast.model : ''}
            onChange={(e) => void api().invoke('ai:set-role', 'fast', { providerId: provider.id, model: e.target.value }).then(onChange)}
          >
            <option value="">Same as chat</option>
            {options.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {(error || checked || usage) && (
        <div className="text-sm text-ink-2">
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : (
            checked && (
              <p>
                Connected, {models.length} {models.length === 1 ? 'model' : 'models'} available
              </p>
            )
          )}
          {usage && (
            <p>
              Used {numberFormat.format(usage.inputTokens)} input and {numberFormat.format(usage.outputTokens)} output tokens
              {usage.estimatedUsd !== null && provider.firstParty && `, about ${formatUsd(usage.estimatedUsd)} at list prices`}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

function HostedCard({ onChange }: { onChange: () => void }) {
  return (
    <Card title="scTerra AI" description="No key needed, with daily limits. Messages and pages you share go to our server and its AI provider, and we don't store them.">
      <Button variant="primary" onClick={() => void api().invoke('ai:enable-hosted').then(onChange)}>
        Use scTerra AI
      </Button>
    </Card>
  )
}

const inviteEnds = new Date(DISCORD_INVITE_ENDS.year, DISCORD_INVITE_ENDS.month - 1, DISCORD_INVITE_ENDS.day).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const onWindows = navigator.userAgent.includes('Windows')

/** One way to earn more, with its button or a tick once it's done. */
function BonusRow({ title, hint, done, doneLabel, action }: { title: string; hint: ReactNode; done: boolean; doneLabel: string; action: ReactNode }) {
  return (
    <li className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
      <div className="min-w-0 flex-1 basis-48">
        <div>{title}</div>
        <div className="max-w-[60ch] text-sm text-ink-2">{hint}</div>
      </div>
      {done ? (
        <span className="flex shrink-0 items-center gap-2 font-medium">
          <Icon name="tick" size={16} className="text-accent" />
          {doneLabel}
        </span>
      ) : (
        action
      )}
    </li>
  )
}

/**
 * More scTerra AI for making scTerra the default browser, and twice that with the scSpace Discord
 * (1.1.6). The first start after an update opens this page at it. Checked again whenever the page
 * comes back into view, as the default is changed in the system's own settings.
 */
function BonusCard() {
  const [bonus, setBonus] = useState<AiBonusState | null>(null)
  const [asked, setAsked] = useState(false)
  const scrolled = useRef(false)
  useEffect(() => {
    const load = () => void api().invoke('bonus:state').then(setBonus)
    load()
    const again = () => document.visibilityState === 'visible' && load()
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', again)
    }
  }, [])
  useEffect(() => {
    if (!bonus || scrolled.current || location.hash !== '#bonus') return
    scrolled.current = true
    document.getElementById('bonus')?.scrollIntoView({ block: 'start' })
  }, [bonus])
  if (!bonus) return null
  const most = DEFAULT_BROWSER_BOOST * DISCORD_BOOST
  const showDiscord = bonus.discord || bonus.discordOpen
  return (
    <Card
      id="bonus"
      plain
      title="More scTerra AI"
      description={`Make scTerra your default browser for ${timesLabel(DEFAULT_BROWSER_BOOST)} scTerra AI’s daily limits${showDiscord ? `, then join the scSpace Discord for ${timesLabel(most)}` : ''}. Your own API keys have no limits of ours.`}
      flush
    >
      <ul aria-label="Ways to get more scTerra AI" className="flex flex-col">
        <BonusRow
          title="Make scTerra your default browser"
          hint={
            asked && !bonus.isDefault && onWindows
              ? 'In the Windows settings that opened, pick scTerra under Web browser, then come back here.'
              : `${timesLabel(DEFAULT_BROWSER_BOOST)} the daily limits, for as long as links from other apps open in scTerra.`
          }
          done={bonus.isDefault}
          doneLabel="Default browser"
          action={
            <Button
              size="sm"
              disabled={!bonus.canSetDefault}
              title={bonus.canSetDefault ? undefined : 'Only an installed scTerra can be the default browser.'}
              onClick={() => {
                setAsked(true)
                void api().invoke('bonus:make-default').then(setBonus)
              }}
            >
              Make default
            </Button>
          }
        />
        {showDiscord && (
          <BonusRow
            title="Join the scSpace Discord"
            hint={bonus.isDefault ? `Twice that again: ${timesLabel(most)} the daily limits. The invitation works until ${inviteEnds}.` : `Twice the default browser’s, so ${timesLabel(most)}, once scTerra is your default. The invitation works until ${inviteEnds}.`}
            done={bonus.discord}
            doneLabel="Joined"
            action={
              <Button size="sm" onClick={() => void api().invoke('bonus:join-discord').then(setBonus)}>
                Join on Discord
              </Button>
            }
          />
        )}
      </ul>
      <p role="status" className="text-sm text-ink-2">
        {bonus.multiplier > 1 ? `scTerra AI now gives you ${timesLabel(bonus.multiplier)} its usual daily limits.` : 'scTerra AI gives you its usual daily limits.'}
      </p>
    </Card>
  )
}

/** Ready-made skills not added yet, each one click away. */
function SkillGallery({ skills, onAdd }: { skills: Skill[]; onAdd: (skill: (typeof SKILL_GALLERY)[number]) => void }) {
  const have = new Set(skills.map((skill) => skill.name.toLowerCase()))
  const left = SKILL_GALLERY.filter((skill) => !have.has(skill.name.toLowerCase()))
  if (left.length === 0) return <EmptyState>You've added every skill in the gallery.</EmptyState>
  return (
    <ul aria-label="Skill gallery" className="-mx-2 grid grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-x-2">
      {left.map((skill) => (
        <li key={skill.name}>
          <button type="button" title={skill.prompt} aria-label={`Add ${skill.name}: ${skill.description}`} onClick={() => onAdd(skill)} className={cx(ROW, 'w-full text-left')}>
            <span className={ROW_TEXT}>
              <span className={ROW_TITLE}>{skill.name}</span>
              <span className={ROW_META}>{skill.description}</span>
            </span>
            <Icon name="plus" size={16} className="text-accent-ink" />
          </button>
        </li>
      ))}
    </ul>
  )
}

function SkillsEditor({ skills, onChange }: { skills: Skill[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false)
  // Someone with no skills yet sees the gallery straight away.
  const [browsing, setBrowsing] = useState(skills.length === 0)
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const save = (next: Skill[]) => void api().invoke('ai:save-skills', next).then(onChange)
  const close = () => {
    setAdding(false)
    setName('')
    setPrompt('')
  }

  return (
    <Card
      plain
      title="Skills"
      description="Saved prompts. Type / in the assistant to run one."
      bodyClassName="flex flex-col gap-4"
      actions={
        !adding && (
          <>
            <Button size="sm" variant="ghost" aria-pressed={browsing} className="aria-pressed:bg-accent-soft" onClick={() => setBrowsing(!browsing)}>
              Gallery
            </Button>
            <Button size="sm" onClick={() => setAdding(true)}>
              New skill
            </Button>
          </>
        )
      }
    >
      {skills.length === 0 && !browsing && !adding && <EmptyState>No skills yet: add one of your own, or pick some from the gallery.</EmptyState>}
      {skills.length > 0 && (
        <ul className={cx(LIST, '-mx-2')}>
          {skills.map((skill) => (
            <li key={skill.id} className={ROW}>
              <span className={ROW_TEXT}>
                <span className={ROW_TITLE}>{skill.name}</span>
                <span className={ROW_META}>{skill.prompt}</span>
              </span>
              <RowButtons>
                <IconButton size="sm" label={`Delete ${skill.name}`} onClick={() => save(skills.filter((s) => s.id !== skill.id))}>
                  <X size={16} />
                </IconButton>
              </RowButtons>
            </li>
          ))}
        </ul>
      )}
      {browsing && !adding && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium tracking-normal text-ink-nav">Add from the gallery</h3>
          <SkillGallery skills={skills} onAdd={(skill) => save([...skills, { id: crypto.randomUUID(), name: skill.name, prompt: skill.prompt }])} />
        </div>
      )}
      {adding && (
        <form
          aria-label="New skill"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim() || !prompt.trim()) return
            save([...skills, { id: crypto.randomUUID(), name: name.trim(), prompt: prompt.trim() }])
            close()
          }}
        >
          <Field label="Name">
            <Input aria-label="Skill name" placeholder="Such as Key points" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="What it asks">
            <Input aria-label="Skill prompt" placeholder="Such as List the key points of this page" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={!name.trim() || !prompt.trim()}>
              Add skill
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

export function AiPage() {
  const [state, setState] = useState<AiState | null>(null)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => void api().invoke('ai:state').then(setState), [])
  useEffect(load, [load])

  if (!state) return null
  const offerHosted = state.hostedAvailable && !state.providers.some((p) => p.id === HOSTED_PROVIDER_ID)
  const none = state.providers.length === 0
  return (
    <>
      {!state.keysProtected && (
        <Notice tone="problem" icon={<TriangleAlert size={16} />}>
          No system keyring was found, so saved keys are only lightly protected on this device.
        </Notice>
      )}
      <div className="flex flex-col gap-4">
        {offerHosted && <HostedCard onChange={load} />}
        {none ? (
          <Card title="Add a provider" description="Any OpenAI- or Anthropic-compatible service, or one on this computer.">
            <AddProvider main={!offerHosted} onSaved={load} />
          </Card>
        ) : (
          <Card title="Providers" description="Where the assistant’s models come from. Pick a model for chat from one of them." bodyClassName="flex flex-col gap-10">
            <ul aria-label="Providers" className="flex flex-col gap-10">
              {state.providers.map((provider) => (
                <ProviderRow key={provider.id} provider={provider} state={state} onChange={load} />
              ))}
            </ul>
            <div className="flex flex-col gap-4">
              <Button variant="ghost" className="-ml-3 self-start" aria-expanded={adding} onClick={() => setAdding(!adding)}>
                Add another provider
                <ChevronDown aria-hidden size={16} className={cx('transition-transform', adding && 'rotate-180')} />
              </Button>
              {adding && (
                <>
                  <p className="-mt-2 text-sm text-ink-2">Any OpenAI- or Anthropic-compatible service, or one on this computer.</p>
                  <AddProvider
                    main={!offerHosted}
                    onSaved={() => {
                      setAdding(false)
                      load()
                    }}
                  />
                </>
              )}
            </div>
          </Card>
        )}
      </div>
      <div className="flex flex-col gap-10 pt-4">
        {state.hostedAvailable && <BonusCard />}
        <SkillsEditor skills={state.skills} onChange={load} />
        <MemoryEditor />
        <NotifyCard />
        {state.disabledHosts.length > 0 && (
          <Card plain title="AI is off for these sites" label="Sites with AI off" description="The assistant can’t read these pages until you allow them again." flush>
            <ul className={cx(LIST, '-mx-2')}>
              {state.disabledHosts.map((host) => (
                <li key={host} className={ROW}>
                  <SiteTile name={host} />
                  <span className={cx(ROW_TITLE, 'min-w-0 flex-1')}>{host}</span>
                  <Button size="sm" onClick={() => void api().invoke('ai:set-site', host, false).then(load)}>
                    Allow
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  )
}
