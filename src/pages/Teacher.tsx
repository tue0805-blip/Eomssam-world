import { useEffect, useState } from 'react'
import { ArrowRight, DoorOpen, LibraryBig, Plus } from 'lucide-react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useUser } from '../lib/auth'
import { errorText, getClient } from '../lib/supabase'
import { useCreateRoom, useQuizzes } from '../lib/quizzes'

const stages = { waiting: '대기 중', playing: '진행 중', revealed: '정답 공개' }
type OpenRoom = { pin: string; quiz_set_id: string; status: keyof typeof stages }

export default function Teacher() {
  const [params] = useSearchParams()
  const oldPin = params.get('pin')
  const userId = useUser()?.id
  const { quizzes, loading, error } = useQuizzes()
  const creation = useCreateRoom()
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null)
  const [roomError, setRoomError] = useState('')
  const [selected, setSelected] = useState('')
  const quizId = selected || quizzes.find(set => set.questions[0]?.count)?.id || ''

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    getClient().from('game_rooms').select('pin,quiz_set_id,status').eq('host_id', userId)
      .in('status', Object.keys(stages)).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setRoomError(errorText(error))
        else setRooms(data)
      })
    return () => { cancelled = true }
  }, [userId])

  if (oldPin && /^\d{6}$/.test(oldPin)) return <Navigate replace to={'/teacher/room/' + oldPin} />

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-8">
      <div className="mb-7 flex items-center gap-4 justify-between flex-wrap">
        <h1 className="text-3xl sm:text-4xl font-black">교사 대시보드</h1>
        <Link className="btn secondary" to="/teacher/quizzes"><LibraryBig size={20} /> 퀴즈 관리</Link>
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <section className="panel grid min-w-0 gap-5 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-2xl font-extrabold"><Plus /> 새 방 열기</h2>
          {loading ? <p role="status">퀴즈를 불러오는 중…</p> : error ? <p role="alert" className="error">{error}</p> :
            quizId ? <>
              <label className="grid min-w-0 gap-2">
                퀴즈 선택
                <select className="field" value={quizId} onChange={e => setSelected(e.target.value)} disabled={creation.creating}>
                  {quizzes.map(set => (
                    <option key={set.id} value={set.id} disabled={!set.questions[0]?.count}>
                      {set.title} · {set.questions[0]?.count ?? 0}문항
                    </option>
                  ))}
                </select>
              </label>
              {creation.error && <p role="alert" className="error">{creation.error}</p>}
              <button className="btn" onClick={() => creation.createRoom(quizId)} disabled={creation.creating}>
                {creation.creating ? '방을 여는 중…' : '방 열기'} <ArrowRight size={20} />
              </button>
            </> : <>
              <p>퀴즈를 만들거나 CSV 파일에서 문항을 불러오세요.</p>
              <Link to="/teacher/quizzes" className="btn">퀴즈 만들기 <ArrowRight size={20} /></Link>
            </>}
        </section>
        <section className="panel grid min-w-0 gap-4 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-2xl font-extrabold"><DoorOpen /> 열린 방</h2>
          {roomError ? <p role="alert" className="error">{roomError}</p> :
            !rooms ? <p role="status">방 목록을 불러오는 중…</p> : !rooms.length && <p>아직 열린 방이 없어요.</p>}
          {rooms?.map(room => (
            <Link key={room.pin} to={'/teacher/room/' + room.pin}
              className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border-2 p-4 hover:bg-violet-50">
              <span className="min-w-0">
                <strong className="block truncate">{quizzes.find(set => set.id === room.quiz_set_id)?.title}</strong>
                <span className="text-sm font-bold text-brand">PIN {room.pin} · {stages[room.status]}</span>
              </span>
              <ArrowRight className="shrink-0" size={20} />
            </Link>
          ))}
        </section>
      </div>
    </main>
  )
}
