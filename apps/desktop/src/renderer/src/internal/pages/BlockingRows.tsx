import { useEffect, useState } from 'react'
import { Button, Textarea } from '@scbrowser/ui'
import { BLOCKING_LANGUAGES, MAX_OWN_RULES, type BlockingLanguage, type BlockingState, type RuleProblem, type Settings } from '@scbrowser/shared'
import { api } from '../api'
import { ChipToggles, Row, RowSelect, Searchable } from '../settingsParts'

const LEVELS: Record<Settings['trackingProtection'], string> = {
  off: 'Nothing is blocked, on any site.',
  standard: 'Blocks ads, trackers and pop-up ads, and closes the gaps they leave on the page.',
  strict: 'Blocks what Standard does, and hides cookie notices, newsletter boxes and other clutter too. If a page loses something it needs, turn protection off there from the address bar.'
}

const count = (rules: string) => rules.split('\n').filter((line) => line.trim() && !line.trim().startsWith('!')).length
const plural = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`

/** How much is blocked, the lists for other languages and the person's own rules. The last two only show where they'd do something. */
export function BlockingRows({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const [state, setState] = useState<BlockingState | null>(null)
  const level = settings.trackingProtection
  useEffect(() => {
    const load = () => void api().invoke('privacy:blocking').then(setState)
    load()
    // The lists may come, or fail to, while this page is open.
    const timer = setInterval(load, 5000)
    return () => clearInterval(timer)
  }, [level])
  return (
    <>
      <Row
        setting="trackingProtection"
        label="Tracking protection"
        hint={state?.missing ? 'The lists of what to block couldn’t be downloaded, so nothing is blocked yet. scTerra keeps trying.' : LEVELS[level]}
        keywords="ad blocker adblock ublock ads trackers standard strict cookie notices annoyances newsletter pop-ups"
      >
        <RowSelect aria-label="Tracking protection" value={level} onChange={(e) => update({ trackingProtection: e.target.value as Settings['trackingProtection'] })}>
          <option value="off">Off</option>
          <option value="standard">Standard</option>
          <option value="strict">Strict</option>
        </RowSelect>
      </Row>
      {level !== 'off' && state && <Languages settings={settings} suggested={state.suggested} update={update} />}
      {level !== 'off' && <OwnRules settings={settings} update={update} />}
    </>
  )
}

function Languages({ settings, suggested, update }: { settings: Settings; suggested: BlockingLanguage[]; update: (patch: Partial<Settings>) => void }) {
  const [open, setOpen] = useState(false)
  const chosen = settings.blockingLanguages ?? suggested
  const names = BLOCKING_LANGUAGES.filter(({ id }) => chosen.includes(id)).map(({ name }) => name)
  const words = names.length ? `${new Intl.ListFormat('en').format(names)}${settings.blockingLanguages ? '' : ', as this computer is'}.` : 'Only in English. Add a language you read, as its sites have ads of their own.'
  return (
    <>
      <Row setting="blockingLanguages" label="Ads in other languages" hint={words} keywords={`blocking lists regional ${BLOCKING_LANGUAGES.map(({ name }) => name).join(' ')}`}>
        <Button aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Done' : 'Choose'}
        </Button>
      </Row>
      {open && (
        <Searchable text="ads in other languages">
          <div className="pt-1 pb-3 [&>*]:justify-start!">
            <ChipToggles label="Languages to block ads in" options={BLOCKING_LANGUAGES} isOn={(id) => chosen.includes(id)} onToggle={(id, on) => update({ blockingLanguages: on ? [...chosen, id] : chosen.filter((other) => other !== id) })} />
          </div>
        </Searchable>
      )}
    </>
  )
}

/** A text box of rules like uBlock Origin's, checked while they're typed and in use as soon as they're saved. */
function OwnRules({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const saved = settings.blockingRules
  const [text, setText] = useState<string | null>(null)
  const [problems, setProblems] = useState<RuleProblem[]>([])
  const checked = text ?? saved
  useEffect(() => {
    if (!checked.trim()) return setProblems([])
    let current = true
    const timer = setTimeout(() => void api().invoke('privacy:check-rules', checked).then((found) => current && setProblems(found)), 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [checked])
  const rules = count(saved)
  const hint = rules === 0 ? 'Written as for uBlock Origin. To hide just one thing, right-click it and pick This site, then Hide part of this page.' : `${plural(rules, 'rule', 'rules')}${text === null && problems.length ? `, ${problems.length} of them can’t be used` : ''}.`
  return (
    <>
      <Row setting={text === null ? 'blockingRules' : undefined} written label="Your own blocking rules" hint={hint} keywords="ublock custom filters my filters block hide element allow">
        {text === null && <Button onClick={() => setText(saved)}>{rules === 0 ? 'Add' : 'Edit'}</Button>}
      </Row>
      {text !== null && (
        <Searchable text="your own blocking rules">
          <form
            className="flex flex-col gap-2 pb-3"
            onSubmit={(e) => {
              e.preventDefault()
              update({ blockingRules: text.trim() })
              setText(null)
            }}
          >
            <Textarea
              aria-label="Your own blocking rules"
              rows={8}
              spellCheck={false}
              autoFocus
              placeholder={'||ads.example.com^\nexample.com##.newsletter\n@@||shop.example^'}
              className="h-auto! font-mono text-sm"
              value={text}
              maxLength={MAX_OWN_RULES}
              aria-invalid={problems.length > 0}
              aria-describedby="own-rules-problems"
              onChange={(e) => setText(e.target.value)}
            />
            <div id="own-rules-problems" role="status" className="flex flex-col gap-1 text-sm">
              {problems.slice(0, 5).map(({ line, why }) => (
                <div key={line} className="text-danger">
                  Line {line}: {why}
                </div>
              ))}
              {problems.length > 5 && <div className="text-ink-2">And {problems.length - 5} more.</div>}
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary">
                Save
              </Button>
              <Button variant="ghost" onClick={() => setText(null)}>
                Cancel
              </Button>
              {problems.length > 0 && <span className="text-sm text-ink-2">Lines with a problem are kept, and do nothing.</span>}
            </div>
          </form>
        </Searchable>
      )}
    </>
  )
}
