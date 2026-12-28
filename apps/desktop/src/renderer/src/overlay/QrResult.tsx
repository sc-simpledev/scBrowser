import { QrCode, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@scbrowser/ui'
import { QR_NOTES, QR_RESULT_POPUP, qrCopyText, qrResultHeight, type QrFinding, type QrResultState } from '@scbrowser/shared'
import { useQuestion } from './useQuestion'

/** As for app links: the page decides when this comes up, so a click it lured there mustn't land on Open. */
const ARM_DELAY_MS = 500

const TITLES: Record<string, string> = { mailto: 'Email address', tel: 'Phone number', sms: 'Text message' }

const titleOf = (finding: QrFinding) =>
  finding.kind === 'web' ? finding.host : finding.kind === 'wifi' ? finding.name : finding.kind === 'app' ? (TITLES[finding.scheme] ?? `A ${finding.scheme}: link`) : 'Text in a QR code'

const answer = (choice: 'open' | 'copy' | 'close') => void window.scbOverlay.invoke('overlay:qr-answer', choice)

/** What a QR code in a picture says, only ever as text. Nothing opens until Open is pressed. */
export function QrResult({ result, x, y }: { result: QrResultState; x: number; y: number }) {
  const { finding } = result
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  const question = useQuestion(() => answer('close'))
  const opens = finding.kind === 'web' || finding.kind === 'app'
  return (
    <div
      {...question}
      role="dialog"
      aria-label="QR code"
      className="sc-popup sc-tooltip absolute flex flex-col gap-2 p-4 outline-none"
      style={{ left: x, top: y, width: QR_RESULT_POPUP.width, height: qrResultHeight(result) }}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <QrCode aria-hidden size={18} className="mt-0.5 shrink-0 text-ink-nav" />
        {/* The site is what matters in an address, so it's what's read first, and never cut short. */}
        <div className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{titleOf(finding)}</div>
        <button type="button" aria-label="Close" onClick={() => answer('close')} className="-mt-0.5 -mr-1.5 grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover">
          <X aria-hidden size={16} />
        </button>
      </div>
      {/* Above the address and out of its scrolling, so a long one can't push them out of sight. */}
      {finding.kind === 'web' && finding.notes.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1 text-sm text-danger">
          {finding.notes.map((note) => (
            <div key={note}>{QR_NOTES[note]}</div>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto text-sm whitespace-pre-wrap [overflow-wrap:anywhere]" tabIndex={0}>
        {finding.kind === 'wifi' ? (
          <>
            <div className="text-ink-2">{finding.password ? 'A WiFi network. Its password is' : 'A WiFi network with no password.'}</div>
            {finding.password && <div className="font-mono">{finding.password}</div>}
          </>
        ) : (
          (finding.kind === 'text' ? finding.text : finding.url)
        )}
      </div>
      <div className="flex justify-end gap-2">
        {qrCopyText(finding) !== null && (
          <Button size="sm" onClick={() => answer('copy')}>
            {finding.kind === 'wifi' ? 'Copy password' : 'Copy'}
          </Button>
        )}
        {opens && (
          <Button size="sm" variant="primary" disabled={!armed} onClick={() => answer('open')}>
            {finding.kind === 'web' ? 'Open' : 'Open in an app'}
          </Button>
        )}
      </div>
    </div>
  )
}
