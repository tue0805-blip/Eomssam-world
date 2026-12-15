import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, DoorOpen, Play, Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Leaderboard from '../components/Leaderboard'
import { useUser } from '../lib/auth'
import { getClient } from '../lib/supabase'
import { useRoom } from '../lib/useRoom'

type QuizSummary = { id: string; title: string; questions: { count: number }[] }
type OpenRoom = { pin: string; quiz_set_id: string; status: string }
type Quiz = {
  title: string
  questions: { position: number; prompt: string; options: string[]; time_limit_seconds: number }[]
}

function RoomList() {
  const navigate = useNavigate()
  const userId = useUser()?.id
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([])
  const [rooms, setRooms] = useState<OpenRoom[]>([])
  const [quizId, setQuizId] = useState('')
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const db = getClient()
    Promise.all([
      db.from('quiz_sets').select('id, title, questions(count)').order('created_at', { ascending: false }),
      db.from('game_rooms').select('pin, quiz_set_id, status').eq('host_id', userId).in('status', ['waiting', 'playing'])
        .order('created_at', { ascending: false }),
    ]).then(([sets, openRooms]) => {
      if (cancelled) return
      setLoading(false)
      if (sets.error || openRooms.error) {
        setError('목록을 불러오지 못했어요. 새로고침해 주세요.')
        return
      }
      setQuizzes(sets.data)
      setRooms(openRooms.data)
      setQuizId(sets.data.find(set => set.questions[0]?.count)?.id ?? '')
    })
    return () => { cancelled = true }
  }, [userId])

  async function openRoom() {
    setError('')
    setCreating(true)
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0')
    const { error } = await getClient().from('game_rooms').insert({ quiz_set_id: quizId, pin })
    if (!error) {
      navigate(`?pin=${pin}`)
      return
    }
    setCreating(false)
    setError(error.code === '23505' ? '방 PIN이 겹쳤어요. 다시 시도해 주세요.' : '방을 열지 못했어요. 퀴즈와 연결 상태를 확인해 주세요.')
  }

  if (loading) return <p role="status">퀴즈 목록을 불러오는 중…</p>
  return (
    <>
      <h1 className="mb-6 text-3xl font-black">교사 대시보드</h1>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <section className="panel grid min-w-0 gap-5 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-extrabold"><Plus /> 새 방 열기</h2>
          <label className="grid min-w-0 gap-2 font-bold">
            퀴즈 선택
            <select className="field w-full min-w-0" value={quizId} onChange={e => setQuizId(e.target.value)} disabled={creating || !quizId}>
              {!quizId && <option value="">사용 가능한 퀴즈가 없어요</option>}
              {quizzes.map(set => (
                <option key={set.id} value={set.id} disabled={!set.questions[0]?.count}>
                  {set.title} · {set.questions[0]?.count ?? 0}문항
                </option>
              ))}
            </select>
          </label>
          {!quizId && !error && <p>Supabase에서 내 계정으로 퀴즈 세트와 문항을 먼저 등록해 주세요.</p>}
          {error && <p role="alert" className="error">{error}</p>}
          <button className="btn" onClick={openRoom} disabled={!quizId || creating}>
            {creating ? '방을 여는 중…' : '방 열기'} <ArrowRight size={20} />
          </button>
        </section>
        <section className="panel grid min-w-0 gap-4 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-extrabold"><DoorOpen /> 열린 방</h2>
          {!rooms.length && !error && <p>아직 열린 방이 없어요.</p>}
          {rooms.map(room => (
            <Link key={room.pin} to={`?pin=${room.pin}`}
              className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border-2 p-4 hover:bg-violet-50">
              <span className="min-w-0">
                <strong className="block truncate">{quizzes.find(set => set.id === room.quiz_set_id)?.title}</strong>
                <span className="text-sm font-bold text-brand">
                  PIN {room.pin} · {room.status === 'playing' ? '진행 중' : '대기 중'}
                </span>
              </span>
              <ArrowRight className="shrink-0" size={20} />
            </Link>
          ))}
        </section>
      </div>
    </>
  )
}

function HostRoom({ pin }: { pin: string }) {
  const { room, players, error, loading, refresh } = useRoom(pin)
  const [quiz, setQuiz] = useState<Quiz | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const quizId = room?.quiz_set_id

  useEffect(() => {
    if (!quizId) return
    let cancelled = false
    getClient().from('quiz_sets').select('title, questions(position, prompt, options, time_limit_seconds)')
      .eq('id', quizId).single().then(({ data, error }) => {
        if (cancelled) return
        if (error) setMessage('퀴즈를 불러오지 못했어요. 방 목록에서 다시 입장해 주세요.')
        else setQuiz(data)
      })
    return () => { cancelled = true }
  }, [quizId])

  async function advance(finish = false) {
    if (!room || busy) return
    if (finish && !window.confirm('방을 종료할까요? 종료 후에는 다시 시작할 수 없어요.')) return
    setBusy(true)
    setMessage('')
    const changes = finish ? { status: 'finished' }
      : room.status === 'waiting' ? { status: 'playing' }
      : { current_question_index: room.current_question_index + 1 }

    // Only advance the state shown to this host, even with multiple tabs open.
    const { data, error } = await getClient().from('game_rooms').update(changes)
      .eq('id', room.id).eq('status', room.status).eq('current_question_index', room.current_question_index)
      .select('id').maybeSingle()
    if (error) setMessage(error.message === 'missing_question'
      ? '다음 문항을 찾을 수 없어요. 문항 순서를 확인해 주세요.'
      : '진행 상태를 변경하지 못했어요. 다시 시도해 주세요.')
    else if (!data) setMessage('이미 변경된 방이에요. 현재 진행 상태를 확인해 주세요.')
    refresh()
    setBusy(false)
  }

  if (!room || !quiz) {
    const problem = message || error || (!loading && !room && '방을 찾을 수 없어요.')
    return problem ? <p role="alert" className="error">{problem}</p> : <p role="status">방을 불러오는 중…</p>
  }

  const waiting = room.status === 'waiting'
  const finished = room.status === 'finished'
  const current = room.current_question_index
  const question = quiz.questions.find(item => item.position === current)
  const last = !quiz.questions.some(item => item.position > current)
  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <section className="panel grid gap-5 p-6 sm:p-8">
        <h1 className="text-2xl font-black wrap-anywhere">{quiz.title}</h1>
        {finished ? <p className="font-bold">퀴즈가 끝났어요. 최종 순위를 확인해 보세요!</p> : (
          <>
            <div className="rounded-2xl bg-violet-50 p-4 text-center font-extrabold">
              <p>방 PIN</p>
              <p className="select-all text-4xl tracking-widest text-brand">{pin}</p>
            </div>
            {waiting ? <p>학생들이 입장할 수 있도록 방 PIN을 알려 주세요. 총 {quiz.questions.length}문항이에요.</p>
              : question ? (
                <div className="grid gap-3">
                  <p className="font-bold text-brand">문제 {current + 1} / {quiz.questions.length} · 제한 시간 {question.time_limit_seconds}초</p>
                  <h2 className="text-xl font-extrabold wrap-anywhere">{question.prompt}</h2>
                  <ol className="grid list-inside list-decimal gap-2">
                    {question.options.map((option, i) => <li key={i} className="rounded-xl border-2 p-3 font-bold wrap-anywhere">{option}</li>)}
                  </ol>
                </div>
              ) : <p role="alert" className="error">현재 문항을 찾을 수 없어요.</p>}
            <div className="flex flex-wrap gap-3">
              {(waiting || !last) && <button className="btn grow" onClick={() => advance()} disabled={busy}>
                {waiting ? <><Play size={18} /> 퀴즈 시작</> : <>다음 문제 <ArrowRight size={20} /></>}
              </button>}
              <button className={waiting || !last ? 'btn secondary' : 'btn grow'} onClick={() => advance(true)} disabled={busy}>
                방 종료
              </button>
            </div>
          </>
        )}
        {(error || message) && <p className="error" role="alert">{error || message}</p>}
      </section>
      <Leaderboard players={players} />
    </div>
  )
}

export default function Teacher() {
  const [params] = useSearchParams()
  const pin = params.get('pin')
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10">
      {pin && /^\d{6}$/.test(pin) ? (
        <>
          <Link className="mb-6 inline-flex items-center gap-2 font-bold" to="/teacher"><ArrowLeft size={18} /> 방 목록</Link>
          <HostRoom key={pin} pin={pin} />
        </>
      ) : <RoomList />}
    </main>
  )
}
