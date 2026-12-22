import { Check, MessageCircleQuestion } from 'lucide-react'
import { useState } from 'react'
import { Button, cx } from '@scbrowser/ui'
import type { CoderQuestion, CoderQuestionAnswer } from '@scbrowser/shared'
import { CHAT_CARD } from './chatLook'
import { Choice, ChoiceList, ChoiceMark } from './ChoiceList'
import { isComposing } from './composing'

export interface QuestionCardProps {
  questions: CoderQuestion[]
  /** Undefined while waiting; null when closed without answering; else what was picked per question. */
  answers: CoderQuestionAnswer[] | null | undefined
  onAnswer: (answers: CoderQuestionAnswer[] | null) => void
  /** Who's asking, for the card's heading. */
  asker?: string
  /** The words of the button that closes it unanswered. */
  skipLabel?: string
}

/** A short line of what was answered, once it has been. */
function Answered({ questions, answers }: { questions: CoderQuestion[]; answers: CoderQuestionAnswer[] | null }) {
  return (
    <section aria-label="Your answers" className="flex flex-col gap-1.5">
      {answers === null ? (
        <p className="flex items-center gap-2 text-ink-2">
          <MessageCircleQuestion aria-hidden size={16} className="shrink-0" />
          <span className="min-w-0 truncate">Skipped: {questions.map((question) => question.question).join(' · ')}</span>
        </p>
      ) : (
        questions.map((question, index) => (
          <p key={index} className="flex min-w-0 items-baseline gap-2">
            <Check aria-hidden size={14} className="shrink-0 translate-y-0.5 text-accent" />
            <span className="min-w-0 flex-1">
              <span className="text-ink-2">{question.question}</span> <span className="font-medium">{(answers[index] ?? []).join(', ') || 'Skipped'}</span>
            </span>
          </p>
        ))
      )}
    </section>
  )
}

/**
 * Questions the AI asks, each with choices and room to write something else. One at a time when
 * there are several, with their headers as tabs. Shared by Terra Code and the assistant's chat.
 */
export function QuestionCard({ questions, answers, onAnswer, asker = 'A question for you', skipLabel = 'Skip' }: QuestionCardProps) {
  const [tab, setTab] = useState(0)
  const [picked, setPicked] = useState<string[][]>(() => questions.map(() => []))
  const [other, setOther] = useState<string[]>(() => questions.map(() => ''))
  const [otherOn, setOtherOn] = useState<boolean[]>(() => questions.map((question) => question.options.length === 0))
  if (answers !== undefined) return <Answered questions={questions} answers={answers} />

  const question = questions[tab]!
  const many = questions.length > 1
  const answerFor = (index: number) => [...(picked[index] ?? []), ...(otherOn[index] && other[index]?.trim() ? [other[index]!.trim()] : [])]
  const has = (index: number) => answerFor(index).length > 0
  const last = tab === questions.length - 1
  const choose = (label: string) => {
    setPicked((current) => current.map((list, index) => (index !== tab ? list : question.multiSelect ? (list.includes(label) ? list.filter((one) => one !== label) : [...list, label]) : [label])))
    if (!question.multiSelect) setOtherOn((current) => current.map((on, index) => (index === tab ? false : on)))
  }
  const chooseOther = () => {
    setOtherOn((current) => current.map((on, index) => (index === tab ? (question.multiSelect ? !on : true) : on)))
    if (!question.multiSelect) setPicked((current) => current.map((list, index) => (index === tab ? [] : list)))
  }
  const submit = () => onAnswer(questions.map((_, index) => answerFor(index)))
  const next = () => (last ? submit() : setTab(tab + 1))
  const kind = question.multiSelect ? 'checkbox' : 'radio'

  return (
    <section role="group" aria-label={asker} className={CHAT_CARD}>
      <div className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
        <span className="min-w-0 flex-1 truncate">{asker}</span>
        {many && (
          <span className="shrink-0 tabular-nums">
            {tab + 1} of {questions.length}
          </span>
        )}
      </div>
      {many && (
        <div role="tablist" aria-label="Questions" className="flex flex-wrap gap-1">
          {questions.map((one, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={index === tab}
              onClick={() => setTab(index)}
              className={cx('flex h-8 items-center gap-1.5 rounded-sm px-2.5 text-sm transition-colors', index === tab ? 'bg-accent-soft font-semibold text-on-accent-soft' : 'text-ink-nav hover:bg-hover')}
            >
              {has(index) && <Check aria-hidden size={12} className="text-accent" />}
              {one.header}
            </button>
          ))}
        </div>
      )}
      <p className="font-semibold">{question.question}</p>
      <ChoiceList label={question.question} multiple={kind === 'checkbox'}>
        {question.options.map((option) => (
          <Choice key={option.label} multiple={kind === 'checkbox'} checked={picked[tab]?.includes(option.label) ?? false} label={option.label} note={option.description} onSelect={() => choose(option.label)} />
        ))}
        <div className={cx('flex min-w-0 items-center gap-3 rounded-md px-3 py-2 transition-colors', otherOn[tab] && 'bg-accent-soft text-on-accent-soft')}>
          <button type="button" role={kind} aria-checked={otherOn[tab] ?? false} aria-label="Something else" onClick={chooseOther} className="flex shrink-0 rounded-sm">
            <ChoiceMark multiple={kind === 'checkbox'} on={otherOn[tab] ?? false} />
          </button>
          <input
            value={other[tab] ?? ''}
            aria-label="Your own answer"
            placeholder={question.options.length ? 'Something else…' : 'Your answer…'}
            onFocus={() => !otherOn[tab] && chooseOther()}
            onChange={(event) => {
              const value = event.target.value
              setOther((current) => current.map((text, index) => (index === tab ? value : text)))
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !isComposing(event) && has(tab)) {
                event.preventDefault()
                next()
              }
            }}
            className="h-7 min-w-0 flex-1 bg-transparent text-ink outline-none"
          />
        </div>
      </ChoiceList>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={next} disabled={!has(tab)}>
          {last ? 'Answer' : 'Next'}
        </Button>
        {many && !last && (
          <Button onClick={submit} disabled={!questions.some((_, index) => has(index))}>
            Answer now
          </Button>
        )}
        <Button variant="ghost" onClick={() => onAnswer(null)}>
          {skipLabel}
        </Button>
      </div>
    </section>
  )
}
