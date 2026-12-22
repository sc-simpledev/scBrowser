import { Loader, MessageSquareMore, Square, X } from 'lucide-react'
import { Button, Spinner } from '@scbrowser/ui'
import { ANSWER_HEIGHT, type OmniboxAnswer } from '@scbrowser/shared'
import { ReplyContent } from '../shared/ReplyContent'

const act = (action: 'close' | 'continue' | 'stop') => void window.scbOverlay.invoke('overlay:answer-action', action)

/** The address bar's answer. Replies are untrusted, and links only open as new tabs through the main process. */
export function AnswerCard({ answer }: { answer: OmniboxAnswer }) {
  return (
    <section
      aria-label="Answer"
      tabIndex={-1}
      className="sc-popup sc-tooltip flex flex-col overflow-hidden"
      style={{ height: ANSWER_HEIGHT }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') act('close')
      }}
    >
      <header className="flex h-12 shrink-0 items-center gap-2.5 pr-2 pl-4">
        {answer.streaming && <Spinner label="Answering" className="size-3.5" />}
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold tracking-normal">{answer.question}</h2>
        <button type="button" aria-label="Close" onClick={() => act('close')} className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover">
          <X size={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 select-text" role="log" aria-live="polite">
        {answer.error ? (
          <p role="alert" className="text-danger">
            {answer.error}
          </p>
        ) : answer.text ? (
          <ReplyContent text={answer.text} streaming={answer.streaming} onOpenLink={(href) => void window.scbOverlay.invoke('overlay:answer-link', href)} />
        ) : (
          <p className="text-ink-2">Thinking…</p>
        )}
      </div>
      {(answer.streaming || answer.canContinue) && (
        <footer className="flex h-13 shrink-0 items-center justify-end gap-2 px-2">
          {answer.streaming ? (
            <Button size="sm" variant="ghost" onClick={() => act('stop')}>
              <Square aria-hidden size={14} />
              Stop
            </Button>
          ) : (
            answer.text && (
              <Button size="sm" variant="ghost" onClick={() => act('continue')}>
                <MessageSquareMore aria-hidden size={16} />
                Continue in assistant
              </Button>
            )
          )}
        </footer>
      )}
    </section>
  )
}
