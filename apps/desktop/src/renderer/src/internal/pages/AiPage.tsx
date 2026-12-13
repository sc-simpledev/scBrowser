import { Check, Globe, LayoutGrid, MessagesSquare, Plus, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, IconButton, Input, Notice, Select, Switch } from '@scbrowser/ui'
import { DEFAULT_BROWSER_BOOST, DISCORD_BOOST, DISCORD_INVITE_ENDS, timesLabel, type AiBonusState, HOSTED_PROVIDER_ID, MAX_MEMORY_CHARS, SKILL_GALLERY, type MemoryNote, isInsecureEndpoint, PROVIDER_PRESETS, type AiState, type ProviderProtocol, type Skill } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'

const CUSTOM = 'custom'
const numberFormat = new Intl.NumberFormat()

const formatUsd = (amount: number) =>
  amount > 0 && amount < 0.01 ? 'under $0.01' : amount.toLocaleString(undefined, { style: 'currency', currency: 'USD' })

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-text-faint">{hint}</span>}
    </label>
  )
}

/** Whether a chat reply that's ready, or waiting for a yes, tells you while you're elsewhere (1.1.7). */
function NotifyCard() {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => void api().invoke('settings:get').then((settings) => setOn(settings.assistantNotify)), [])
  if (on === null) return null
  return (
    <Card title="Notifications" bodyClassName="flex flex-col gap-3">
      <label className="flex items-center justify-between gap-4 text-sm">
        <span className="min-w-0">
          Tell me when a reply is ready
          <span className="block text-xs text-text-faint">A desktop notification when a chat finishes, or waits for your yes, while you’re in another tab or app.</span>
        </span>
        <Switch
          label="Tell me when a reply is ready"
          checked={on}
          onChange={(assistantNotify) => {
            setOn(assistantNotify)
            void api().invoke('settings:set', { assistantNotify })
          }}
        />
      </label>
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
  const add = () => {
    if (!draft.trim()) return
    void api().invoke('memory:add', draft).then(load)
    setDraft('')
  }
  return (
    <Card title="Memory" description="Notes the assistant is told with every message. Type /remember in the assistant to add one. It never keeps anything without your click." bodyClassName="flex flex-col gap-3">
      {/* The switch sits in its box, like every other setting, rather than beside the heading. */}
      <label className="flex items-center justify-between gap-4 text-sm">
        <span className="min-w-0">
          Use memory
          <span className="block text-xs text-text-faint">Off, the notes stay here but aren’t sent.</span>
        </span>
        <Switch
          label="Use memory"
          checked={on}
          onChange={(aiMemory) => {
            setOn(aiMemory)
            void api().invoke('settings:set', { aiMemory })
          }}
        />
      </label>
      {on && (
        <label className="flex items-center justify-between gap-4 text-sm">
          <span className="min-w-0">
            Suggest things to remember
            <span className="block text-xs text-text-faint">When you mention a lasting preference, a reply may offer to remember it, with a Remember button.</span>
          </span>
          <Switch
            label="Suggest things to remember"
            checked={suggest}
            onChange={(memorySuggestions) => {
              setSuggest(memorySuggestions)
              void api().invoke('settings:set', { memorySuggestions })
            }}
          />
        </label>
      )}
      <form
        className="flex gap-2"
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
      {notes.length > 0 && (
        <ul aria-label="Notes" className="flex flex-col">
          {notes.map((note) => (
            <li key={note.id} className="flex items-center gap-1">
              <Input aria-label="Note" className="min-w-0 flex-1 border-transparent bg-transparent" maxLength={MAX_MEMORY_CHARS} defaultValue={note.text} onBlur={(e) => e.target.value.trim() && e.target.value !== note.text && void api().invoke('memory:update', note.id, e.target.value).then(load)} />
              <IconButton size="sm" label="Remove note" onClick={() => void api().invoke('memory:remove', note.id).then(load)}>
                <X size={13} strokeWidth={1.75} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function AddProvider({ onSaved }: { onSaved: () => void }) {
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
    <Card title="Add a provider" description="Any OpenAI- or Anthropic-compatible service, or one on this computer." bodyClassName="flex flex-col gap-3">
      {/* A form, so Enter in any field adds the provider. */}
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) void save()
        }}
      >
      <Field label="Provider">
        <Select aria-label="Provider" value={preset} onChange={(e) => setPreset(e.target.value)}>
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
            <Select aria-label="API format" value={protocol} onChange={(e) => setProtocol(e.target.value as ProviderProtocol)}>
              <option value="openai">OpenAI-compatible</option>
              <option value="anthropic">Anthropic-compatible</option>
            </Select>
          </Field>
          <Field label="Extra headers" hint="One per line, as Name: value. Stored encrypted.">
            <textarea
              aria-label="Extra headers"
              rows={2}
              spellCheck={false}
              value={headers}
              onChange={(e) => setHeaders(e.target.value)}
              className="rounded-md bg-field px-2.5 py-1.5 font-mono text-xs text-text outline-none focus-visible:outline-2 focus-visible:outline-focus-ring"
            />
          </Field>
          <Field label="Models" hint="Only needed if the endpoint can't list its models. Separate with spaces.">
            <Input aria-label="Models" value={models} onChange={(e) => setModels(e.target.value)} />
          </Field>
        </>
      )}
      {(!chosen || chosen.needsKey) && (
        <Field label="API key" hint="Encrypted on this device and sent only to this provider.">
          <Input aria-label="API key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
        </Field>
      )}
      {isInsecureEndpoint(address) && (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-danger">
          <TriangleAlert aria-hidden size={12} strokeWidth={1.75} />
          This address isn't encrypted, so your key and pages can be read on the network.
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" variant="primary" disabled={!ready}>
          Add provider
        </Button>
      </div>
      </form>
    </Card>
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
    <li className="flex flex-col gap-2 px-5 py-3.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{provider.name}</div>
          <div className="truncate text-xs text-text-faint">{provider.baseUrl}</div>
        </div>
        <Button size="sm" onClick={() => void load()}>
          Test connection
        </Button>
        <IconButton
          label={`Remove ${provider.name}`}
          onClick={() => void api().invoke('ai:remove-provider', provider.id).then(onChange)}
        >
          <X size={14} strokeWidth={1.75} />
        </IconButton>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : (
        checked && <p className="text-xs text-text-faint">Connected, {models.length} {models.length === 1 ? 'model' : 'models'} available</p>
      )}
      <div className="flex items-center justify-between gap-4">
        <span className="text-xs text-text-muted">Model for chat</span>
        <Select
          aria-label={`Chat model for ${provider.name}`}
          className="w-52"
          value={selected}
          onChange={(e) =>
            void api().invoke('ai:set-role', 'chat', { providerId: provider.id, model: e.target.value }).then(onChange)
          }
        >
          <option value="">Not used for chat</option>
          {options.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-xs text-text-muted">Model for quick tasks</span>
        <Select
          aria-label={`Quick model for ${provider.name}`}
          className="w-52"
          value={state.roles.fast?.providerId === provider.id ? state.roles.fast.model : ''}
          onChange={(e) =>
            void api().invoke('ai:set-role', 'fast', { providerId: provider.id, model: e.target.value }).then(onChange)
          }
        >
          <option value="">Same as chat</option>
          {options.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </Select>
      </div>
      {usage && (
        <p className="text-xs text-text-faint">
          Used {numberFormat.format(usage.inputTokens)} input and {numberFormat.format(usage.outputTokens)} output tokens
          {usage.estimatedUsd !== null && provider.firstParty && `, about ${formatUsd(usage.estimatedUsd)} at list prices`}
        </p>
      )}
    </li>
  )
}

function HostedCard({ onChange }: { onChange: () => void }) {
  return (
    <Card
      title="scTerra AI"
      description="No key needed, with daily limits. Messages and pages you share go to our server and its AI provider, and we don't store them."
      actions={
        <Button variant="primary" className="mt-1 mr-1.5" onClick={() => void api().invoke('ai:enable-hosted').then(onChange)}>
          Use scTerra AI
        </Button>
      }
    />
  )
}

const inviteEnds = new Date(DISCORD_INVITE_ENDS.year, DISCORD_INVITE_ENDS.month - 1, DISCORD_INVITE_ENDS.day).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const onWindows = navigator.userAgent.includes('Windows')

/** One way to earn more, with its button or a tick once it's done. */
function BonusRow({ icon, title, hint, done, doneLabel, action }: { icon: ReactNode; title: string; hint: ReactNode; done: boolean; doneLabel: string; action: ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-5 py-3.5">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-hover text-text-muted">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        <div className="text-xs text-text-muted">{hint}</div>
      </div>
      {done ? (
        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-link">
          <Check aria-hidden size={13} strokeWidth={2} />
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
      title="More scTerra AI"
      description={`Make scTerra your default browser for ${timesLabel(DEFAULT_BROWSER_BOOST)} scTerra AI’s daily limits${showDiscord ? `, then join the scSpace Discord for ${timesLabel(most)}` : ''}. Your own API keys have no limits of ours.`}
      flush
    >
      <ul aria-label="Ways to get more scTerra AI" className="flex flex-col divide-y divide-border">
        <BonusRow
          icon={<Globe size={15} strokeWidth={1.75} />}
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
              variant="primary"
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
            icon={<MessagesSquare size={15} strokeWidth={1.75} />}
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
      <p role="status" className="border-t border-border px-5 py-3 text-xs text-text-muted">
        {bonus.multiplier > 1 ? `scTerra AI now gives you ${timesLabel(bonus.multiplier)} its usual daily limits.` : 'scTerra AI gives you its usual daily limits.'}
      </p>
    </Card>
  )
}

/** Ready-made skills not added yet, each one click away. */
function SkillGallery({ skills, onAdd }: { skills: Skill[]; onAdd: (skill: (typeof SKILL_GALLERY)[number]) => void }) {
  const have = new Set(skills.map((skill) => skill.name.toLowerCase()))
  const left = SKILL_GALLERY.filter((skill) => !have.has(skill.name.toLowerCase()))
  if (left.length === 0) return <p className="px-1 text-xs text-text-faint">You've added every skill in the gallery.</p>
  return (
    <ul aria-label="Skill gallery" className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1.5">
      {left.map((skill) => (
        <li key={skill.name}>
          <button
            type="button"
            title={skill.prompt}
            aria-label={`Add ${skill.name}: ${skill.description}`}
            onClick={() => onAdd(skill)}
            className="group flex w-full items-center gap-2 rounded-md border border-border px-2.5 py-2 text-left transition-colors hover:border-border-strong hover:bg-surface-hover"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{skill.name}</span>
              <span className="block truncate text-xs text-text-faint">{skill.description}</span>
            </span>
            <Plus aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-text-faint group-hover:text-text" />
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
      title="Skills"
      description="Saved prompts. Type / in the assistant to run one."
      flush
      actions={
        !adding && (
          <>
            <Button size="sm" variant="ghost" aria-pressed={browsing} onClick={() => setBrowsing(!browsing)}>
              <LayoutGrid aria-hidden size={14} strokeWidth={1.75} />
              Gallery
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
              <Plus aria-hidden size={14} strokeWidth={1.75} />
              New skill
            </Button>
          </>
        )
      }
    >
      {skills.length === 0 && !browsing && !adding && <p className="px-5 py-4 text-xs text-text-faint">No skills yet. Add one of your own, or pick some from the gallery.</p>}
      {skills.length > 0 && (
        <ul className="flex flex-col divide-y divide-border">
          {skills.map((skill) => (
            <li key={skill.id} className="group flex min-h-12 items-center gap-2 px-5 py-2 hover:bg-surface-hover">
              <div className="min-w-0 flex-1">
                <div className="truncate">{skill.name}</div>
                <div className="truncate text-xs text-text-faint">{skill.prompt}</div>
              </div>
              <IconButton label={`Delete ${skill.name}`} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => save(skills.filter((s) => s.id !== skill.id))}>
                <X size={14} strokeWidth={1.75} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {browsing && !adding && (
        <div className="flex flex-col gap-2 px-5 py-4">
          <p className="text-xs font-medium text-text-muted">Add from the gallery</p>
          <SkillGallery skills={skills} onAdd={(skill) => save([...skills, { id: crypto.randomUUID(), name: skill.name, prompt: skill.prompt }])} />
        </div>
      )}
      {adding && (
        <form
          className="flex flex-col gap-2 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim() || !prompt.trim()) return
            save([...skills, { id: crypto.randomUUID(), name: name.trim(), prompt: prompt.trim() }])
            close()
          }}
        >
          <Input aria-label="Skill name" placeholder="Name, such as Key points" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <Input aria-label="Skill prompt" placeholder="What it asks, such as List the key points of this page" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          <div className="flex justify-end gap-1.5">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!name.trim() || !prompt.trim()}>
              Add skill
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

export function AiPage() {
  const [state, setState] = useState<AiState | null>(null)
  const load = useCallback(() => void api().invoke('ai:state').then(setState), [])
  useEffect(load, [load])

  if (!state) return null
  return (
    <>
      {!state.keysProtected && (
        <Notice tone="problem" icon={<TriangleAlert size={13} strokeWidth={1.75} />}>
          No system keyring was found, so saved keys are only lightly protected on this device.
        </Notice>
      )}
      {state.hostedAvailable && !state.providers.some((p) => p.id === HOSTED_PROVIDER_ID) && <HostedCard onChange={load} />}
      {state.hostedAvailable && <BonusCard />}
      {state.providers.length > 0 && (
        <Card title="Providers" description="Where the assistant’s models come from. Pick a model for chat from one of them." flush>
          <ul aria-label="Providers" className="flex flex-col divide-y divide-border">
            {state.providers.map((provider) => (
              <ProviderRow key={provider.id} provider={provider} state={state} onChange={load} />
            ))}
          </ul>
        </Card>
      )}
      {state.providers.length === 0 ? (
        <AddProvider onSaved={load} />
      ) : (
        <details>
          <summary className="flex h-8 cursor-default list-none items-center gap-1.5 text-text-muted hover:text-text [&::-webkit-details-marker]:hidden">
            <Plus aria-hidden size={14} strokeWidth={1.75} />
            Add another provider
          </summary>
          <div className="pt-2">
            <AddProvider onSaved={load} />
          </div>
        </details>
      )}
      <SkillsEditor skills={state.skills} onChange={load} />
      <MemoryEditor />
      <NotifyCard />
      {state.disabledHosts.length > 0 && (
        <Card title="AI is off for these sites" label="Sites with AI off" description="The assistant can’t read these pages until you allow them again." flush>
          <ul className="flex flex-col divide-y divide-border">
            {state.disabledHosts.map((host) => (
              <li key={host} className="flex min-h-11 items-center justify-between gap-2 px-5 py-1.5 last:rounded-b-[inherit] hover:bg-surface-hover">
                <span className="min-w-0 truncate">{host}</span>
                <Button size="sm" variant="ghost" onClick={() => void api().invoke('ai:set-site', host, false).then(load)}>
                  Allow
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}
