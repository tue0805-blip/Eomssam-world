import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Hourglass } from 'lucide-react'
import { readRound, useSnapshot, type PlayProps } from '../lib/play'
import { errorText, getClient } from '../lib/supabase'
import { buildShuffledChoices } from '../lib/choiceShuffle'
import { TimeMeter } from './PlayerHud'
import { useCountdownSound } from '../contexts/SoundContext'

function RemainingTime({ deadline, duration }: { deadline: number; duration: number }) {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 100)
    return () => window.clearInterval(timer)
  }, [])
  const remaining = Math.max(0, Math.min(duration, (deadline - now) / 1000))
  const seconds = Math.ceil(remaining)
  useCountdownSound(seconds)
  return (
    <TimeMeter remaining={remaining} duration={duration} urgent={seconds <= 5}>{seconds}초</TimeMeter>
  )
}

export default function StudentQuestion(props: PlayProps & { offline: boolean; userId: string }) {
  const { room, refresh, offline } = props
  const { data, error, recheck } = useSnapshot(props, readRound)
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [issue, setIssue] = useState('')
  const locked = useRef(false)
  const deadline = data?.deadline ?? 0
  const [expired, setExpired] = useState(false)
  const question = data?.question

  useEffect(() => {
    if (!deadline) return
    const delay = deadline - performance.now()
    setExpired(delay <= 0)
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, delay))
    return () => window.clearTimeout(timer)
  }, [deadline])

  async function answer(index: number) {
    if (locked.current || offline || !question || data.submitted || performance.now() >= deadline) return
    locked.current = true
    setSending(true)
    setIssue('')
    try {
      const { error } = await getClient().rpc('submit_answer', {
        p_room_id: room.id, p_question_id: question.id, p_selected_index: index,
      }).abortSignal(AbortSignal.timeout(8000))
      if (error && error.code !== '23505') throw error
      setSent(true)
    } catch (err) {
      setIssue(errorText(err))
      recheck()
      refresh()
      locked.current = false
    } finally {
      setSending(false)
    }
  }

  const submitted = sent || data?.submitted
  return (
    <section className="panel question-panel grid gap-5 p-4 sm:gap-7 sm:p-8">
      <div className="flex items-center gap-3 sm:gap-5">
        <h1 className="shrink-0 bg-well px-3 py-1.5 font-extrabold text-brand sm:px-4 sm:text-xl">문제 {room.current_question_index + 1}</h1>
        {question && !submitted && !expired &&
          <RemainingTime deadline={deadline} duration={question.time_limit_seconds} />}
        <span className={question && !submitted && !expired ? 'hidden' : 'ml-auto font-bold text-brand'}>PIN {room.pin}</span>
      </div>
      {submitted || (data && (!question || expired) && !sending) ? (
        <div role="status" className="grid justify-items-center gap-3 py-10 text-center sm:py-16">
          {submitted ? <CheckCircle2 className="size-20 text-mint" fill="#0c363d" strokeWidth={1.7} />
            : <Hourglass className="size-16 text-brand" />}
          <h2 className="mt-2 text-3xl font-black">{submitted ? '제출 완료!' : '시간이 끝났어요'}</h2>
          <p className="text-lg font-semibold text-muted">{room.host_type === 'student' ? '모두 제출하거나 시간이 끝나면 결과가 공개됩니다.' : '선생님의 정답 공개를 기다려 주세요.'}</p>
        </div>
      ) : !question ? (
        <p role="status">{error || (issue ? '제출 여부를 확인하고 있어요…' : '문제를 불러오는 중…')}</p>
      ) : <>
        <h2 className="py-1 question-text text-center text-[clamp(1.4rem,4vw,2.4rem)] leading-relaxed font-black whitespace-pre-line wrap-anywhere sm:py-4">
          {question.prompt}
        </h2>
        {issue && <p role="alert" className="error">{issue}</p>}
        <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-5">
          {buildShuffledChoices(question.options, `${room.id}:${question.id}:${props.userId}`, room.shuffle_choices).map(item => (
            <button key={item.originalIndex} type="button" className="play-choice"
              disabled={sending || offline || expired} onClick={() => answer(item.originalIndex)}>
              <span className="choice-number">{item.displayIndex + 1}</span>
              <span className="whitespace-pre-line wrap-anywhere">{item.text}</span>
            </button>
          ))}
        </div>
        <p className="text-center text-sm font-semibold text-muted sm:text-base" role="status">
          {sending ? '답안을 제출하고 있어요…' : '보기를 누르면 바로 제출돼요.'}
        </p>
      </>}
    </section>
  )
}
