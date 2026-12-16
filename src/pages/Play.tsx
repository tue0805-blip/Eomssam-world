import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { CheckCircle2, Timer } from 'lucide-react'
import Leaderboard, { FinalResults } from '../components/Leaderboard'
import { useUser } from '../lib/auth'
import { errorText, getClient } from '../lib/supabase'
import { useRoom } from '../lib/useRoom'

type Question = {
  id: string
  prompt: string
  options: string[]
  time_limit_seconds: number
  question_started_at: string
  server_time: string
}

type Reveal = Pick<Question, 'id' | 'prompt' | 'options'> & { correct_index: number }
type Result = { is_correct: boolean; points: number; selected_index: number }
type RoundProps = { roomId: string; userId: string }

function RevealedAnswer({ roomId, userId }: RoundProps) {
  const [question, setQuestion] = useState<Reveal>()
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      const db = getClient()
      const revealed = await db.rpc('get_revealed_answer', { p_room_id: roomId }).single<Reveal>()
      if (revealed.error) throw revealed.error
      const own = await db.from('submissions').select('is_correct,points,selected_index')
        .eq('room_id', roomId).eq('question_id', revealed.data.id).eq('player_id', userId).maybeSingle<Result>()
      if (own.error) throw own.error
      if (!cancelled) {
        setQuestion(revealed.data)
        setResult(own.data)
      }
    }
    load().catch(err => { if (!cancelled) setError(errorText(err)) })
    return () => { cancelled = true }
  }, [roomId, userId])

  if (error) return <p role="alert" className="error">{error}</p>
  if (!question) return <p role="status">정답을 불러오는 중…</p>
  return (
    <>
      <h2 className="text-2xl font-extrabold whitespace-pre-line wrap-anywhere">{question.prompt}</h2>
      <div className="rounded-2xl bg-emerald-100 p-5 text-emerald-950">
        <strong className="flex items-center gap-2"><CheckCircle2 size={20} />정답 · {question.correct_index + 1}번</strong>
        <p className="mt-2 text-xl font-bold wrap-anywhere">{question.options[question.correct_index]}</p>
      </div>
      <p role="status" className="font-extrabold text-lg">
        {result ? (result.is_correct ? '맞혔어요!' : '내 답은 ' + (result.selected_index + 1) + '번이에요.') +
          ' +' + result.points.toLocaleString() + '점' : '제출한 답이 없어요.'}
      </p>
    </>
  )
}

function Round({ roomId }: { roomId: string }) {
  const [question, setQuestion] = useState<Question | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setBusy(true)
    setError('')
    setQuestion(null)
    let cancelled = false
    let timer: number | undefined
    async function load() {
      const db = getClient()
      const requested = performance.now()
      let midpoint = requested
      const [active, prior] = await Promise.all([
        db.rpc('get_active_question', { p_room_id: roomId }).maybeSingle<Question>().then(response => {
          midpoint = (requested + performance.now()) / 2
          return response
        }),
        db.rpc('has_submitted', { p_room_id: roomId }),
      ])
      if (prior.error) throw prior.error
      if (active.error) throw active.error
      if (cancelled) return
      setSubmitted(prior.data)
      const data = active.data
      if (!data || prior.data) return
      const end = midpoint + data.time_limit_seconds * 1000 +
        Date.parse(data.question_started_at) - Date.parse(data.server_time)
      const tick = () => {
        const time = Math.max(0, Math.ceil((end - performance.now()) / 1000))
        setSeconds(time)
        if (!time) window.clearInterval(timer)
      }
      timer = window.setInterval(tick, 250)
      tick()
      setQuestion(data)
    }
    load().catch(err => { if (!cancelled) setError(errorText(err)) })
      .finally(() => { if (!cancelled) setBusy(false) })
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [roomId, retry])

  async function answer(index: number) {
    if (!question || submitted || busy) return
    setBusy(true)
    const { error } = await getClient().rpc('submit_answer', {
      p_room_id: roomId, p_question_id: question.id, p_selected_index: index,
    })
    if (error && error.code !== '23505') setError(errorText(error))
    else setSubmitted(true)
    setBusy(false)
  }

  if (error) return <>
    <p className="error" role="alert">{error}</p>
    <button className="btn secondary" onClick={() => setRetry(value => value + 1)}>문제 다시 불러오기</button>
  </>
  if (submitted) return <p className="rounded-2xl bg-violet-50 p-6 text-xl font-bold" role="status">제출 완료! 정답 공개를 기다려 주세요.</p>
  if (!question && busy) return <p role="status">문제를 불러오는 중…</p>
  if (!question || !seconds) return <p>시간이 끝났어요. 정답 공개를 기다려 주세요.</p>
  return (
    <>
      <h2 className="text-2xl font-extrabold whitespace-pre-line wrap-anywhere">{question.prompt}</h2>
      <p className="flex items-center gap-2 font-bold text-brand"><Timer size={20} />{seconds}초 남음</p>
      <div className="grid gap-3">
        {question.options.map((option, i) => (
          <button key={i} className="rounded-xl border-2 p-4 font-bold text-left wrap-anywhere hover:bg-violet-100"
            disabled={busy} onClick={() => answer(i)}>{i + 1}. {option}</button>
        ))}
      </div>
      <small>보기를 선택하면 바로 제출됩니다.</small>
    </>
  )
}

function PlayerRoom({ pin, userId }: { pin: string; userId: string }) {
  const { room, players, kicked, error, loading } = useRoom(pin)
  if (kicked) return <main className="panel m-auto p-7 text-center">
    <p className="mb-5 font-bold" role="alert">선생님이 이 방에서 내보냈어요.</p>
    <Link className="btn" to="/">홈으로</Link>
  </main>
  if (loading) return <p role="status" className="m-auto">방을 확인하는 중…</p>
  if (error) return <p className="error m-auto" role="alert">{error}</p>
  if (!room) return <Navigate replace to={'/?pin=' + pin} />
  if (room.host_id === userId) return <Navigate replace to={'/teacher/room/' + pin} />

  if (room.status === 'finished') return (
    <main className="mx-auto grid w-full max-w-6xl gap-6 px-5 py-8">
      <h1 className="text-3xl font-black">퀴즈가 끝났어요!</h1>
      <FinalResults players={players} />
      <Link className="btn justify-self-center" to="/">홈으로</Link>
    </main>
  )
  return (
    <main className={'mx-auto grid w-full items-start gap-6 px-5 py-10 ' +
      (room.status === 'revealed' ? 'max-w-5xl md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]' : 'max-w-2xl')}>
      <section className="panel grid min-w-0 gap-5 p-6 sm:p-8">
        <h1 className="font-bold text-brand">방 PIN {pin} {room.status !== 'waiting' && ' · 문제 ' + (room.current_question_index + 1)}</h1>
        {room.status === 'waiting' && <>
          <h2 className="text-2xl font-black">입장 완료!</h2>
          <p>선생님이 퀴즈를 시작하면 여기에 문제가 나타나요.</p>
          <div className="flex gap-2 flex-wrap">
            {players.map(p => <span key={p.player_id} className={'rounded-xl font-bold p-3 wrap-anywhere ' +
              (p.player_id === userId ? 'bg-brand text-white' : 'bg-violet-100')}>{p.nickname}</span>)}
          </div>
        </>}
        {room.status === 'playing' && <Round key={room.current_question_index} roomId={room.id} />}
        {room.status === 'revealed' && <RevealedAnswer key={room.current_question_index} roomId={room.id} userId={userId} />}
      </section>
      {room.status === 'revealed' && <Leaderboard players={players} />}
    </main>
  )
}

export default function Play() {
  const { pin } = useParams()
  const user = useUser()
  if (!pin || !/^\d{6}$/.test(pin)) return <Navigate replace to="/" />
  if (!user) return <Navigate replace to={'/?pin=' + pin} />
  return <PlayerRoom key={pin + user.id} pin={pin} userId={user.id} />
}
