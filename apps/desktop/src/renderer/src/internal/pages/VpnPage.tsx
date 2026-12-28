import { ChevronDown, Shield, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, Chip, cx, Icon, IconButton, Input, Select, Switch, Textarea } from '@scbrowser/ui'
import {
  CONTAINERS, containerColour, STARTING_VPN_NOTE, type TunCheck, byPing, parseBypassList, type Settings, type VpnAddResult, type VpnConnection, type VpnGroup, type VpnMethod, type VpnPingProgress, type VpnPings, type VpnScope, type VpnState } from '@scbrowser/shared'
import { Card } from '../Card'
import { PrivateVpnNote } from '../PrivateVpnNote'
import { ConfirmButton } from '../ConfirmButton'
import { api } from '../api'
import { LIST, ROW, ROW_END, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { RowButtons } from '../RowButtons'
import { Row } from '../settingsParts'
import { RemoveVpn, VpnRemoved } from '../VpnInstall'
import { Choice, ChoiceList } from '../../shared/ChoiceList'
import { isComposing } from '../../shared/composing'

/** Subscriptions can hold thousands, and the fastest are what matter. */
const VISIBLE_ROWS = 100
/** A longer list than this starts folded, so what's under it on the page isn't a long way down. */
const FOLDED_ROWS = 8
const PING_REFRESH_MS = 500
const MIN_PING_TIMEOUT = 200
const MAX_PING_TIMEOUT = 30_000

const cleanError = (error: Error) => error.message.replace(/^.*Error: /, '')

function ConnectionRow({ connection, active, ping, groups, onSelect, reload }: { connection: VpnConnection; active: boolean; ping: number | null | undefined; groups: VpnGroup[]; onSelect: () => void; reload: () => void }) {
  return (
    <li className={ROW}>
      <label className="flex min-w-0 flex-1 items-center gap-3">
        {/* A real radio, drawn as ChoiceMark is. */}
        <input
          type="radio"
          name="vpn-connection"
          aria-label={`Use ${connection.name}`}
          checked={active}
          onChange={onSelect}
          className="grid size-5.5 shrink-0 appearance-none place-items-center rounded-sm border-2 border-outline bg-raised before:size-2.5 before:rounded-xs checked:border-accent checked:before:bg-accent"
        />
        <span className={ROW_TEXT}>
          <span className={ROW_TITLE}>{connection.name}</span>
          <span className={ROW_META}>
            {connection.protocol} · {connection.host}:{connection.port}
          </span>
        </span>
      </label>
      <RowButtons kept={ping !== undefined && <span className={ROW_END}>{ping === null ? 'Not working' : `${ping} ms`}</span>}>
        {groups.length > 0 && (
          <Select
            aria-label={`Group for ${connection.name}`}
            className="mr-1 w-40"
            value={connection.groupId ?? ''}
            onChange={(e) => void api().invoke('vpn:move', connection.id, e.target.value || null).then(reload)}
          >
            <option value="">No group</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </Select>
        )}
        <IconButton size="sm" label={`Remove ${connection.name}`} onClick={() => void api().invoke('vpn:remove', connection.id).then(reload)}>
          <X size={16} />
        </IconButton>
      </RowButtons>
    </li>
  )
}

function ConnectionList({ title, group, connections, state, pings, progress, startPing, reload }: { title: string; group: VpnGroup | null; connections: VpnConnection[]; state: VpnState; pings: VpnPings; progress: VpnPingProgress; startPing: (ids: string[]) => void; reload: () => void }) {
  const [filter, setFilter] = useState('')
  const [hideDead, setHideDead] = useState(false)
  const [whole, setWhole] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const shown = useMemo(() => {
    const needle = filter.toLowerCase()
    return byPing(connections.filter((c) => `${c.name} ${c.host}`.toLowerCase().includes(needle) && !(hideDead && pings[c.id] === null)), pings)
  }, [connections, filter, pings, hideDead])

  const select = (id: string) => void api().invoke('vpn:select', id).then(reload)
  const fastest = shown[0] && pings[shown[0].id] ? shown[0] : null

  // Someone looking for one sees every match.
  const visible = shown.slice(0, whole || filter.trim() ? VISIBLE_ROWS : FOLDED_ROWS)

  return (
    <Card
      plain
      label={title}
      title={
        <>
          {title} <span className="font-regular text-ink-2 tabular-nums">{connections.length}</span>
        </>
      }
      bodyClassName="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={progress.running || connections.length === 0} onClick={() => startPing(connections.map(({ id }) => id))}>
          Ping
        </Button>
        {fastest && (
          <Button size="sm" onClick={() => select(fastest.id)}>
            Use fastest
          </Button>
        )}
        {connections.some((c) => pings[c.id] === null) && (
          <Button size="sm" variant="ghost" aria-pressed={hideDead} onClick={() => setHideDead(!hideDead)}>
            {hideDead ? 'Show all' : 'Hide not working'}
          </Button>
        )}
        {group?.subscription && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setProblem(null)
              void api().invoke('vpn:refresh', group.id).then(reload).catch((error: Error) => setProblem(cleanError(error)))
            }}
          >
            Refresh
          </Button>
        )}
        {group && (
          // A subscription takes its connections with it; a group made by hand leaves them on the list.
          <ConfirmButton size="sm" variant="ghost" confirmLabel={group.subscription ? 'Delete with its connections?' : 'Delete only the group?'} onConfirm={() => void api().invoke('vpn:remove-group', group.id).then(reload)}>
            Delete group
          </ConfirmButton>
        )}
      </div>
      {problem && (
        <p role="alert" className="sc-error mt-0">
          {problem}
        </p>
      )}
      {connections.length > 10 && <Input aria-label={`Find in ${title}`} placeholder="Find by name or address" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      {visible.length > 0 && (
        <ul className={cx(LIST, '-mx-2')}>
          {visible.map((connection) => (
            <ConnectionRow key={connection.id} connection={connection} active={connection.id === state.activeId} ping={pings[connection.id]} groups={state.groups} onSelect={() => select(connection.id)} reload={reload} />
          ))}
        </ul>
      )}
      {!filter.trim() && shown.length > FOLDED_ROWS && (
        <Button variant="ghost" size="sm" aria-expanded={whole} className="-ml-2.5 self-start" onClick={() => setWhole(!whole)}>
          {whole ? 'Show fewer' : shown.length > VISIBLE_ROWS ? `Show ${VISIBLE_ROWS}` : `Show all ${shown.length}`}
          <ChevronDown aria-hidden size={16} className={cx('transition-transform', whole && 'rotate-180')} />
        </Button>
      )}
      {shown.length > VISIBLE_ROWS && (whole || filter.trim()) && <p className="text-sm text-ink-2">Showing the first {VISIBLE_ROWS}. Ping to bring the fastest to the top, or search.</p>}
    </Card>
  )
}

const ROUTE_NOTES: Record<string, string> = {
  browser: 'Only scTerra uses this, not other apps.',
  proxy: 'Apps that follow the system proxy use this. Your setting is put back when the VPN turns off.',
  tun: 'Every app on this computer uses this.'
}

/** Whether other apps really go through the VPN, checked once TUN is up. */
function TunCheckNote({ check }: { check: TunCheck }) {
  const text =
    check.state === 'checking'
      ? 'Checking that other apps go through the VPN…'
      : check.state === 'through'
        ? `Checked: other apps go through the VPN. The internet sees ${check.ip}.`
        : check.state === 'leaking'
          ? `Other apps still show your own address (${check.ip}), so they may not be going through the VPN. Try reconnecting, or use the system proxy.`
          : 'Couldn’t check whether other apps go through the VPN.'
  const Mark = check.state === 'through' ? ShieldCheck : check.state === 'leaking' ? ShieldAlert : Shield
  return (
    <p role="status" className={cx('flex items-start gap-3', check.state === 'leaking' ? 'text-danger' : check.state !== 'through' && 'text-ink-2')}>
      <Mark aria-hidden size={18} className={cx('mt-0.5 shrink-0', check.state === 'through' && 'text-accent')} />
      {text}
    </p>
  )
}

type VpnSettings = Pick<Settings, 'vpnAutoConnect' | 'vpnAutoFastest' | 'vpnFailover' | 'vpnPrivateWindows' | 'vpnBypass' | 'vpnDirectContainers'>

/** The VPN's own settings, saved as each one changes so there's nothing to forget to press. */
function useVpnSettings() {
  const [settings, setSettings] = useState<VpnSettings | null>(null)
  useEffect(() => void api().invoke('settings:get').then(setSettings), [])
  const change = (patch: Partial<VpnSettings>) => {
    setSettings((current) => current && { ...current, ...patch })
    void api().invoke('settings:set', patch)
  }
  return { settings, change }
}

/** What goes through it. Just the browser by default: anything wider is a deliberate choice, with the cost of each spelled out. */
function Coverage({ state, setState, reload, usesTun, settings, change }: { state: VpnState; setState: (state: VpnState) => void; reload: () => void; usesTun: boolean; settings: VpnSettings | null; change: (patch: Partial<VpnSettings>) => void }) {
  // Shown straight away, as reconnecting can take a while, or wait on a password.
  const set = (scope: VpnScope, method: VpnMethod) => {
    setState({ ...state, scope, method })
    void api().invoke('vpn:set-route', scope, method).then(reload)
  }
  const computerWide = state.scope === 'computer'
  return (
    <Card plain title="What it covers" label="What the VPN covers" bodyClassName="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        {/* Each reconnects at once, for the whole computer in one of them, so the arrow keys don't pick what they pass. */}
        <ChoiceList label="What it covers" pickOnMove={false}>
          <Choice label="Just scTerra" note="Your other apps keep their normal connection." checked={!computerWide} onSelect={() => set('browser', state.method)} />
          <Choice label="This whole computer" note="Other apps go through the connection too." checked={computerWide} onSelect={() => set('computer', state.method)} />
        </ChoiceList>
        {computerWide && (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium tracking-normal text-ink-nav">How other apps go through it</h3>
            <ChoiceList label="How other apps go through it" pickOnMove={false}>
              <Choice label="System proxy" note={state.unavailable.proxy ?? 'Needs no password. Apps that ignore the system proxy, and most command-line tools, stay on your normal connection.'} checked={state.method === 'proxy'} disabled={!!state.unavailable.proxy} onSelect={() => set('computer', 'proxy')} />
              <Choice label="TUN" note={state.unavailable.tun ?? 'Catches every app through a virtual network device. Asks for your password each time it connects, and pings go through the connection while it’s on.'} checked={state.method === 'tun'} disabled={!!state.unavailable.tun} onSelect={() => set('computer', 'tun')} />
            </ChoiceList>
            {state.tunCheck && <TunCheckNote check={state.tunCheck} />}
          </div>
        )}
      </div>
      {settings && (
        <>
          <Row label="Private windows" hint="Their pages go through the VPN while it’s on. If scTerra closes and leaves one open, its pages wait rather than go out without it.">
            <Switch label="Private windows" checked={settings.vpnPrivateWindows} onChange={(vpnPrivateWindows) => change({ vpnPrivateWindows })} />
          </Row>
          <SkipList value={settings.vpnBypass} onSave={(vpnBypass) => change({ vpnBypass })}>
            Subdomains are included. These sites see your real address{computerWide ? '. This only applies inside scTerra, not to other apps' : ''}{usesTun ? ', though with TUN they still go through the connection' : ''}.
          </SkipList>
          <div role="group" aria-label="Containers" className="flex flex-col gap-2">
            <h3 className="text-sm font-medium tracking-normal text-ink-nav">Containers that use the VPN</h3>
            <div className="flex flex-wrap gap-1.5">
              {CONTAINERS.map((container) => {
                const on = !settings.vpnDirectContainers.includes(container.id)
                return (
                  <Chip
                    key={container.id}
                    on={on}
                    className={cx(!on && 'bg-panel')}
                    onClick={() => change({ vpnDirectContainers: on ? [...settings.vpnDirectContainers, container.id] : settings.vpnDirectContainers.filter((id) => id !== container.id) })}
                  >
                    {on ? <Icon name="tick" size={14} /> : null}
                    {container.name}
                    <span aria-hidden className="size-2 rounded-xs" style={{ background: containerColour(container.hue) }} />
                  </Chip>
                )
              })}
            </div>
            <p className="max-w-[68ch] text-sm text-ink-2">
              {computerWide ? 'With the whole computer covered, every container goes through the connection.' : 'Turn one off to send its tabs directly, with your real address, like a bank in its own container.'}
            </p>
          </div>
        </>
      )}
    </Card>
  )
}

/** Sites that go round the VPN, tidied and saved when the box is left. */
function SkipList({ value, onSave, children }: { value: string[]; onSave: (sites: string[]) => void; children: ReactNode }) {
  const [text, setText] = useState(value.join('\n'))
  return (
    <label className="flex flex-col">
      <span className="sc-label">Sites that skip the VPN</span>
      <Textarea
        aria-label="Sites that skip the VPN"
        rows={3}
        spellCheck={false}
        placeholder="One per line, like bank.example.com"
        className="font-mono text-sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const sites = parseBypassList(text)
          setText(sites.join('\n'))
          onSave(sites)
        }}
      />
      <span className="mt-1.5 max-w-[68ch] text-sm text-ink-2">{children}</span>
    </label>
  )
}

/** How it turns on and keeps going. */
function Conveniences({ usesTun, settings, change, children }: { usesTun: boolean; settings: VpnSettings; change: (patch: Partial<VpnSettings>) => void; children: ReactNode }) {
  return (
    <Card plain title="Convenience" flush>
      <Row label="Connect when scTerra starts" hint={`Pages wait until it’s connected, and stay blocked if it can’t.${usesTun ? ' With TUN, this asks for your password at every start.' : ''}`}>
        <Switch label="Connect when scTerra starts" checked={settings.vpnAutoConnect} onChange={(vpnAutoConnect) => change({ vpnAutoConnect })} />
      </Row>
      <Row label="Pick the fastest when turning on" hint="Pings the first 300 connections in the same group, and uses the quickest that works.">
        <Switch label="Pick the fastest when turning on" checked={settings.vpnAutoFastest} onChange={(vpnAutoFastest) => change({ vpnAutoFastest })} />
      </Row>
      <Row label="Switch to another server if this one stops" hint="Checks every second and moves to the quickest server that answers, within about 5 seconds. Only moves within the same group.">
        <Switch label="Switch to another server if this one stops" checked={settings.vpnFailover} onChange={(vpnFailover) => change({ vpnFailover })} />
      </Row>
      {children}
    </Card>
  )
}

/** For someone who hasn't added a VPN: free public servers from a community list, named Default. */
function StartingVpn({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Card
      plain
      label="Starting VPN connection"
      title="No VPN of your own yet?"
      description="Use a starting connection from a public list of free servers. It’s added as a group called Default, and scTerra picks the fastest one that works."
      bodyClassName="flex flex-col items-start gap-4"
    >
      <p className="max-w-[68ch] text-sm text-ink-2">{STARTING_VPN_NOTE}</p>
      <Button
        variant="primary"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void api()
            .invoke('vpn:use-default')
            .finally(() => {
              setBusy(false)
              onDone()
            })
        }}
      >
        {busy ? 'Finding a server…' : 'Use starting VPN connection'}
      </Button>
    </Card>
  )
}

export function VpnPage() {
  const [state, setState] = useState<VpnState | null>(null)
  const [pings, setPings] = useState<VpnPings>({})
  const [progress, setProgress] = useState<VpnPingProgress>({ running: false, done: 0, total: 0 })
  const [links, setLinks] = useState('')
  const [groupId, setGroupId] = useState('')
  const [subscription, setSubscription] = useState('')
  const [subscriptionName, setSubscriptionName] = useState('')
  const [newGroup, setNewGroup] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [pingTimeout, setPingTimeout] = useState('3000')
  const [grouping, setGrouping] = useState(false)
  const { settings, change } = useVpnSettings()

  const reload = useCallback(
    () =>
      void api()
        .invoke('vpn:state')
        .then((next) => {
          setState(next)
          setPings(next.pings)
        }),
    []
  )
  useEffect(reload, [reload])
  useEffect(() => {
    void api().invoke('settings:get').then(({ vpnPingTimeout }) => setPingTimeout(String(vpnPingTimeout)))
  }, [])
  /** Anything out of range is pulled back to the nearest allowed value. */
  const savePingTimeout = () => {
    const typed = Math.round(Number(pingTimeout)) || 3000
    const vpnPingTimeout = Math.min(MAX_PING_TIMEOUT, Math.max(MIN_PING_TIMEOUT, typed))
    setPingTimeout(String(vpnPingTimeout))
    return api().invoke('settings:set', { vpnPingTimeout })
  }

  // Results arrive as they come in, so long lists show progress.
  useEffect(() => {
    if (!progress.running) return
    const timer = setInterval(() => {
      void api()
        .invoke('vpn:ping-progress')
        .then((next) => {
          setProgress(next)
          reload()
        })
    }, PING_REFRESH_MS)
    return () => clearInterval(timer)
  }, [progress.running, reload])

  if (!state) return null
  if (!state.installed) return <VpnRemoved onInstalled={reload} />

  const startPing = (ids: string[]) => {
    setProgress({ running: true, done: 0, total: ids.length })
    void savePingTimeout().then(() => api().invoke('vpn:ping', ids))
  }

  const report = ({ added, skipped }: VpnAddResult) => {
    setNote(`Added ${added}${skipped > 0 ? `, skipped ${skipped} that scTerra can't use or that went over its 20,000 limit` : ''}.`)
    reload()
  }
  const fail = (error: Error) => setNote(cleanError(error))
  const active = state.connections.find((connection) => connection.id === state.activeId)
  const usesTun = state.scope === 'computer' && state.method === 'tun'

  return (
    <>
      <PrivateVpnNote className="mb-6" />
      <section aria-label="Status" className="sc-panel flex items-center justify-between gap-6">
        <div className="min-w-0">
          <h2 className="text-xl leading-[1.3]">{state.enabled ? 'Connected' : state.connecting ? (usesTun ? 'Waiting for your password…' : 'Connecting…') : 'Off'}</h2>
          {active ? <p className="font-medium [overflow-wrap:anywhere]">{active.name}</p> : <p>Add a connection to get started.</p>}
          <p className="text-sm text-ink-2">{ROUTE_NOTES[state.scope === 'browser' ? 'browser' : state.method]}</p>
          {state.error && (
            <p role="alert" className="sc-error">
              {state.error}
            </p>
          )}
        </div>
        <Switch label="VPN" checked={state.enabled} onChange={(on) => void api().invoke('vpn:set-enabled', on).then(reload)} />
      </section>

      <div className="flex flex-col gap-10 pt-2">
        {state.connections.length === 0 && <StartingVpn onDone={reload} />}

        {progress.running && (
          <section aria-label="Pinging" className="flex items-center gap-4">
            <div role="status" aria-label="Ping progress" className="shrink-0 tabular-nums">
              Pinging {progress.done} of {progress.total}
            </div>
            <span aria-hidden className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-xs bg-track">
              <span className="block h-full rounded-xs bg-accent" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </span>
            <Button
              size="sm"
              onClick={() => {
                void api().invoke('vpn:ping-stop')
                setProgress({ ...progress, running: false })
              }}
            >
              Stop
            </Button>
          </section>
        )}
        {state.groups.map((group) => (
          <ConnectionList
            key={group.id}
            title={group.name}
            group={group}
            connections={state.connections.filter((connection) => connection.groupId === group.id)}
            state={state}
            pings={pings}
            progress={progress}
            startPing={startPing}
            reload={reload}
          />
        ))}
        {state.connections.some((connection) => connection.groupId === null) && (
          <ConnectionList
            title="Connections"
            group={null}
            connections={state.connections.filter((connection) => connection.groupId === null)}
            state={state}
            pings={pings}
            progress={progress}
            startPing={startPing}
            reload={reload}
          />
        )}

        <Card plain title="Add connections" description="Links from a VPN provider, or a subscription that keeps a group up to date." bodyClassName="flex flex-col gap-3">
          <Textarea
            aria-label="Connection links"
            rows={3}
            spellCheck={false}
            placeholder="Paste vless://, vmess://, trojan://, ss://, socks5:// or http:// links, one per line"
            className="font-mono text-sm"
            value={links}
            onChange={(e) => setLinks(e.target.value)}
          />
          <div className="flex gap-2">
            <Select aria-label="Add to group" className="min-w-0 flex-1" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">No group</option>
              {state.groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </Select>
            <Button
              disabled={!links.trim()}
              onClick={() => {
                setNote(null)
                void api()
                  .invoke('vpn:add', links, groupId || null)
                  .then((result) => {
                    setLinks('')
                    report(result)
                  })
                  .catch(fail)
              }}
            >
              Add links
            </Button>
          </div>
          {note && <p role="status">{note}</p>}
          {state.connections.length > 0 && <p className="max-w-[68ch] text-sm text-ink-2">Whoever runs a server can see your unencrypted traffic and which sites you visit, so avoid signing in to anything on free servers.</p>}
          <Button variant="ghost" size="sm" className="-ml-2.5 self-start" aria-expanded={grouping} onClick={() => setGrouping(!grouping)}>
            Subscriptions and groups
            <ChevronDown aria-hidden size={16} className={cx('transition-transform', grouping && 'rotate-180')} />
          </Button>
          {grouping && (
            <>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!/^https?:\/\/./i.test(subscription)) return
                  setNote(null)
                  void api()
                    .invoke('vpn:subscribe', subscription.trim(), subscriptionName)
                    .then((result) => {
                      setSubscription('')
                      setSubscriptionName('')
                      report(result)
                    })
                    .catch(fail)
                }}
              >
                <Input aria-label="Subscription address" placeholder="Subscription address" className="min-w-0 flex-2 basis-48" value={subscription} onChange={(e) => setSubscription(e.target.value)} />
                <Input aria-label="Subscription name" placeholder="Name" className="min-w-0 flex-1 basis-24" value={subscriptionName} onChange={(e) => setSubscriptionName(e.target.value)} />
                <Button type="submit" disabled={!/^https?:\/\/./i.test(subscription)}>
                  Subscribe
                </Button>
              </form>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void api()
                    .invoke('vpn:add-group', newGroup.trim())
                    .then(() => {
                      setNewGroup('')
                      reload()
                    })
                }}
              >
                <Input aria-label="New group name" placeholder="New group" className="min-w-0 flex-1" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
                <Button type="submit" disabled={!newGroup.trim()}>
                  Add group
                </Button>
              </form>
            </>
          )}
        </Card>

        <Coverage state={state} setState={setState} reload={reload} usesTun={usesTun} settings={settings} change={change} />
        {settings && (
          <Conveniences usesTun={usesTun} settings={settings} change={change}>
            <Row label="Ping time limit" hint="Each ping loads a small page through the connection. Past this limit, it counts as not working and the next one starts.">
              <span className="flex items-center gap-2 text-ink-2">
                <Input
                  type="number"
                  aria-label="Ping time limit"
                  className="w-28 text-right tabular-nums"
                  min={MIN_PING_TIMEOUT}
                  max={MAX_PING_TIMEOUT}
                  step={100}
                  value={pingTimeout}
                  onChange={(e) => setPingTimeout(e.target.value)}
                  onBlur={savePingTimeout}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isComposing(e)) savePingTimeout()
                  }}
                />
                ms
              </span>
            </Row>
          </Conveniences>
        )}

        <RemoveVpn onRemoved={reload} />
      </div>
    </>
  )
}
