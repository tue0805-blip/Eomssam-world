import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Timer, Trophy } from 'lucide-react'
import Leaderboard from '../components/Leaderboard'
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
type Result = { is_correct: boolean; points: number }

function Round({ roomId, userId }: { roomId: string; userId: string }) {
  const [question, setQuestion] = useState<Question | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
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
      const { data, error } = await db.rpc('get_active_question', { p_room_id: roomId }).maybeSingle<Question>()
      if (error) throw error
      if (cancelled || !data) return
      const end = performance.now() + data.time_limit_seconds * 1000 +
        Date.parse(data.question_started_at) - Date.parse(data.server_time)
      const tick = () => {
        const time = Math.max(0, Math.ceil((end - performance.now()) / 1000))
        setSeconds(time)
        if (!time) window.clearInterval(timer)
      }
      timer = window.setInterval(tick, 250)
      tick()
      setQuestion(data)
      const prior = await db.from('submissions').select('is_correct,points').eq('room_id', roomId)
        .eq('question_id', data.id).eq('player_id', userId).maybeSingle()
      if (prior.error) throw prior.error
      if (!cancelled) setResult(prior.data)
    }
    load().catch(err => { if (!cancelled) setError(errorText(err)) })
      .finally(() => { if (!cancelled) setBusy(false) })
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [roomId, userId, retry])

  async function answer(index: number) {
    if (!question || result || busy) return
    setBusy(true)
    setError('')
    const { data, error } = await getClient().rpc('submit_answer', {
      p_room_id: roomId, p_question_id: question.id, p_selected_index: index,
    }).single<Result>()
    if (error) setError(errorText(error))
    else setResult(data)
    setBusy(false)
  }

  if (!question && busy) return <p role="status">문제를 불러오는 중…</p>
  return (
    <>
      {question && <h2 className="text-2xl font-extrabold wrap-anywhere">{question.prompt}</h2>}
      {error && <p className="error" role="alert">{error}</p>}
      {error && <button className="btn secondary" onClick={() => setRetry(value => value + 1)}>문제 다시 불러오기</button>}
      {result ? (
        <p className="rounded-xl bg-violet-50 p-5 text-xl font-extrabold" role="status">
          {result.is_correct ? '정답이에요!' : '아쉬워요!'} +{result.points.toLocaleString()}점
        </p>
      ) : !error && question && seconds > 0 ? (
        <>
          <p className="flex items-center gap-2 font-bold text-brand"><Timer size={20} />{seconds}초 남음</p>
          <div className="grid gap-3">
            {question.options.map((option, i) => (
              <button key={i} className="rounded-xl border-2 p-4 font-bold text-left wrap-anywhere hover:bg-violet-100"
                disabled={busy} onClick={() => answer(i)}>{i + 1}. {option}</button>
            ))}
          </div>
          <small>보기를 선택하면 바로 제출됩니다.</small>
        </>
      ) : !error && <p>시간이 끝났어요. 다음 문제를 기다려 주세요.</p>}
    </>
  )
}

function PlayerRoom({ pin, userId }: { pin: string; userId: string }) {
  const { room, players, error, loading } = useRoom(pin)
  if (loading) return <p role="status" className="m-auto">방을 확인하는 중…</p>
  if (!room && error) return <p className="error m-auto" role="alert">{error}</p>
  if (!room) return <Navigate replace to={'/?pin=' + pin} />
  if (room.host_id === userId) return <Navigate replace to={'/teacher?pin=' + pin} />

  return (
    <main className="mx-auto grid w-full max-w-5xl items-start gap-6 px-5 py-10 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <section className="panel grid gap-5 p-6 sm:p-8">
        <h1 className="font-bold text-brand">방 PIN {pin} {room.status === 'playing' && ' · 문제 ' + (room.current_question_index + 1)}</h1>
        {error && <p role="alert" className="error">{error}</p>}
        {room.status === 'waiting' && <>
          <h2 className="text-2xl font-black">입장 완료!</h2>
          <p>선생님이 퀴즈를 시작하면 여기에 문제가 나타나요.</p>
        </>}
        {room.status === 'playing' && <Round key={room.current_question_index} roomId={room.id} userId={userId} />}
        {room.status === 'finished' && <>
          <Trophy fill="#ffd640" size={46}/>
          <h2 className="text-2xl font-black">퀴즈가 끝났어요!</h2>
          <p>리더보드에서 최종 순위를 확인하세요.</p>
          <Link className="btn" to="/">홈으로</Link>
        </>}
      </section>
      <Leaderboard players={players} />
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
