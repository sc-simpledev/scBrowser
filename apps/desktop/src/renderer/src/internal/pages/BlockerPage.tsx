import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Chip, cx, IconButton, Input, Notice, Select, Switch } from '@scbrowser/ui'
import { DEFAULT_BLOCKER, toDomain, type BlockerConfig, type BlockRule, type Settings } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { CARD_ROW, LIST, ROW, ROW_TITLE } from '../lists'
import { PageActions } from '../PageHeader'
import { Row, RowSelect } from '../settingsParts'
import { SiteTile } from '../SiteTile'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WORK_WEEK = [1, 2, 3, 4, 5]

/** A list of short text entries, with a box to add more. `sites` starts each with its tile. */
function ListEditor({ label, placeholder, items, sites, clean, onChange }: { label: string; placeholder: string; items: string[]; sites?: boolean; clean: (text: string) => string | null; onChange: (items: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const value = clean(draft)
  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 && (
        <ul className={cx(LIST, '-mx-2')}>
          {items.map((item) => (
            <li key={item} className={cx(ROW, 'min-h-11')}>
              {sites && <SiteTile name={item} />}
              <span className={cx('min-w-0 flex-1', sites ? ROW_TITLE : '[overflow-wrap:anywhere]')}>{item}</span>
              <IconButton size="sm" label={`Remove ${item}`} onClick={() => onChange(items.filter((other) => other !== item))}>
                <X size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!value) return
          onChange([...new Set([...items, value])])
          setDraft('')
        }}
      >
        <Input aria-label={label} placeholder={placeholder} className="min-w-0 flex-1" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" disabled={!value}>
          Add
        </Button>
      </form>
    </div>
  )
}

function RuleRow({ rule, onChange, onRemove }: { rule: BlockRule; onChange: (rule: BlockRule) => void; onRemove: () => void }) {
  return (
    <li className="flex flex-col">
      <div className={cx(CARD_ROW, 'max-[720px]:flex-wrap')}>
        <SiteTile name={rule.domain} />
        <span className={cx(ROW_TITLE, 'min-w-0 flex-1')}>{rule.domain}</span>
        <span className="flex items-center gap-3 max-[720px]:w-full max-[720px]:pl-11">
          <Select aria-label={`When to block ${rule.domain}`} className="max-[720px]:flex-1" value={rule.when} onChange={(e) => onChange({ ...rule, when: e.target.value as BlockRule['when'] })}>
            <option value="always">Always</option>
            <option value="focus">In Focus Mode</option>
            <option value="schedule">At set times</option>
          </Select>
          <IconButton size="sm" label={`Remove ${rule.domain}`} onClick={onRemove}>
            <X size={16} />
          </IconButton>
        </span>
      </div>
      {rule.when === 'schedule' && (
        // Under its site's name, past the tile.
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1 pb-3 pl-11 max-[720px]:pl-0">
          <div role="group" aria-label="Days" className="flex flex-wrap gap-1">
            {DAYS.map((day, index) => {
              const on = rule.days.includes(index)
              return (
                <Chip key={day} on={on} className={cx(!on && 'bg-raised')} onClick={() => onChange({ ...rule, days: on ? rule.days.filter((d) => d !== index) : [...rule.days, index] })}>
                  {day}
                </Chip>
              )
            })}
          </div>
          <div className="flex items-center gap-2">
            <Input type="time" aria-label="From" className="w-36" value={rule.start} onChange={(e) => e.target.value && onChange({ ...rule, start: e.target.value })} />
            <span className="text-ink-2">to</span>
            <Input type="time" aria-label="Until" className="w-36" value={rule.end} onChange={(e) => e.target.value && onChange({ ...rule, end: e.target.value })} />
          </div>
        </div>
      )}
    </li>
  )
}

export function BlockerPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [domain, setDomain] = useState('')

  useEffect(() => {
    const load = () => void api().invoke('settings:get').then(setSettings)
    load()
    document.addEventListener('visibilitychange', load)
    return () => document.removeEventListener('visibilitychange', load)
  }, [])
  // A timed session ends in the background, and nothing tells this page: it looks again as the session
  // ends, and each minute until then so the time left counts down.
  const until = settings?.focusMode ? settings.focusUntil : 0
  useEffect(() => {
    if (until <= 0) return
    const timer = setTimeout(() => void api().invoke('settings:get').then(setSettings), Math.min(Math.max(0, until - Date.now()) + 250, 60_000))
    return () => clearTimeout(timer)
  }, [until, settings])
  if (!settings) return null

  const config = { ...DEFAULT_BLOCKER, ...settings.blocker }
  const setConfig = (patch: Partial<BlockerConfig>) => {
    const blocker = { ...config, ...patch }
    setSettings({ ...settings, blocker })
    void api().invoke('settings:set', { blocker })
  }
  const setFocus = (focusMode: boolean, minutes = 0) => {
    // Turning it on or off by hand ends any timed session; a session sets when it ends.
    const focusUntil = focusMode && minutes > 0 ? Date.now() + minutes * 60_000 : 0
    setSettings({ ...settings, focusMode, focusUntil })
    void api().invoke('settings:set', { focusMode, focusUntil })
  }
  const minutesLeft = settings.focusMode && settings.focusUntil > 0 ? Math.max(1, Math.ceil((settings.focusUntil - Date.now()) / 60_000)) : 0
  const addRule = () => {
    const site = toDomain(domain)
    if (!site) return
    const rule: BlockRule = { id: crypto.randomUUID(), domain: site, when: 'always', days: WORK_WEEK, start: '09:00', end: '17:00' }
    setConfig({ rules: [...config.rules.filter((r) => r.domain !== site), rule] })
    setDomain('')
  }

  return (
    <>
      <PageActions>
        <Switch label="Site blocker" checked={config.enabled} onChange={(enabled) => setConfig({ enabled })} />
      </PageActions>
      {!config.enabled && <Notice>The site blocker is off, so nothing is blocked, in Focus Mode or at any time.</Notice>}

      <Card title="Blocked sites" description="Each is blocked on the days and hours it says. Subdomains count too: blocking reddit.com also covers old.reddit.com." bodyClassName="flex flex-col gap-3">
        {config.rules.length > 0 && (
          <ul className={LIST}>
            {config.rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                onChange={(next) => setConfig({ rules: config.rules.map((r) => (r.id === rule.id ? next : r)) })}
                onRemove={() => setConfig({ rules: config.rules.filter((r) => r.id !== rule.id) })}
              />
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            addRule()
          }}
        >
          <Input aria-label="Site to block" placeholder="example.com" className="min-w-0 flex-1" value={domain} onChange={(e) => setDomain(e.target.value)} />
          <Button type="submit" variant="primary" disabled={!toDomain(domain)}>
            Block
          </Button>
        </form>
      </Card>

      <div className="flex flex-col gap-10 pt-4">
        <Card plain title="Focus Mode" description={minutesLeft > 0 ? `On, ending by itself in ${minutesLeft} min.` : 'Blocks the sites set to Focus Mode until you turn it off, or for a while.'} actions={<Switch label="Focus Mode" checked={settings.focusMode} onChange={(on) => setFocus(on)} />}>
          <div role="group" aria-label="Focus session" className="flex flex-wrap gap-2">
            {[15, 25, 50].map((minutes) => (
              <Button key={minutes} size="sm" onClick={() => setFocus(true, minutes)}>
                {minutes} min
              </Button>
            ))}
          </div>
        </Card>

        <Card plain title="Allowlist" description="These sites always open, whatever the rules, categories or Focus Mode say.">
          <ListEditor sites label="Site to allow" placeholder="example.com" items={config.allowlist} clean={toDomain} onChange={(allowlist) => setConfig({ allowlist })} />
        </Card>

        <Card plain title="Site categories" description="The AI checks each new site or subdomain against these, once. This uses AI tokens, and sends only the site's name.">
          <Row label="Check categories">
            <RowSelect aria-label="Check categories" value={config.categoryMode} onChange={(e) => setConfig({ categoryMode: e.target.value as BlockerConfig['categoryMode'] })}>
              <option value="off">Never</option>
              <option value="focus">Only in Focus Mode</option>
              <option value="always">Always</option>
            </RowSelect>
          </Row>
          <ListEditor label="New category" placeholder="Social media" items={config.categories} clean={(text) => text.trim().slice(0, 80) || null} onChange={(categories) => setConfig({ categories })} />
        </Card>

        <Card plain title="Messages" description="Shown on the block page. With several, one is picked at random.">
          <ListEditor label="New message" placeholder="Is this really what you meant to do?" items={config.messages} clean={(text) => text.trim().slice(0, 500) || null} onChange={(messages) => setConfig({ messages })} />
        </Card>
      </div>
    </>
  )
}
