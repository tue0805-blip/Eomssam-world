import { useEffect, useState } from 'react'
import { ArrowRight, ChartColumn, Check, Coins, DoorOpen, LibraryBig, Plus, Presentation, Timer } from 'lucide-react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useUser } from '../lib/auth'
import { errorText, getClient } from '../lib/supabase'
import { useCreateRoom, useQuizzes } from '../lib/quizzes'

const stages = { waiting: '대기 중', playing: '진행 중', revealed: '정답 공개' }
const modes = [
  { id: 'classic', title: '클래식 퀴즈', subtitle: '교사 진행', icon: Presentation },
  { id: 'gold_quest', title: '골드 퀘스트', subtitle: '제한 시간 보물상자', icon: Coins },
] as const
const durationOptions = [3, 5, 7, 10, 'custom'] as const
type Mode = typeof modes[number]['id']
type Duration = typeof durationOptions[number]
type OpenRoom = { pin: string; quiz_set_id: string; status: keyof typeof stages; game_mode: Mode }
type PastRoom = { id: string; pin: string; created_at: string; quiz_sets: { title: string }; game_mode: Mode }
const pageSize = 5
const roomDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function ModeBadge({ mode }: { mode: Mode }) {
  return mode === 'gold_quest'
    ? <span className="w-fit shrink-0 rounded-md bg-amber-100 px-2 py-1 text-xs font-extrabold text-amber-950">골드 퀘스트</span>
    : <span className="w-fit shrink-0 rounded-md bg-violet-100 px-2 py-1 text-xs font-extrabold text-violet-900">클래식</span>
}

function GameSetup({ quizId, creation }: { quizId: string; creation: ReturnType<typeof useCreateRoom> }) {
  const [mode, setMode] = useState<Mode>('classic')
  const [duration, setDuration] = useState<Duration>(5)
  const [custom, setCustom] = useState('')
  const [allowStealSwap, setAllowStealSwap] = useState(true)
  const minutes = duration === 'custom' ? Number(custom) : duration
  const gold = mode === 'gold_quest'
  const valid = !gold || (Number.isInteger(minutes) && minutes >= 1 && minutes <= 60)

  return (
    <form className="grid min-w-0 gap-5" onSubmit={e => {
      e.preventDefault()
      if (valid) void creation.createRoom(quizId, gold ? { durationSec: minutes * 60, allowStealSwap } : undefined)
    }}>
      <fieldset disabled={creation.creating} className="min-w-0">
        <legend className="mb-2 text-[17px] font-bold">게임 모드</legend>
        <div className="grid grid-cols-2 gap-3">
          {modes.map(({ id, icon: Icon, title, subtitle }) => {
            const selected = mode === id
            const isGold = id === 'gold_quest'
            return (
              <label key={id} className={'grid cursor-pointer content-start gap-1 rounded-2xl border-2 p-3 focus-within:ring-3 focus-within:ring-brand/50 sm:p-4 ' +
                (selected ? 'border-ink shadow-[3px_3px_var(--color-ink)] ' + (isGold ? 'bg-amber-100' : 'bg-violet-100')
                  : 'border-gray-200 hover:border-gray-400')}>
                <input type="radio" name="game_mode" value={id} checked={selected} onChange={() => setMode(id)} className="sr-only" />
                <span className="mb-1 flex items-center justify-between">
                  <Icon size={28} className={isGold ? 'fill-amber-300' : 'text-brand'} />
                  <span className={'grid size-5 place-items-center rounded-full border-2 ' +
                    (selected ? 'border-ink bg-ink text-white' : 'border-gray-300')}>
                    {selected && <Check size={14} strokeWidth={4} />}
                  </span>
                </span>
                <strong className="text-base font-extrabold sm:text-lg">{title}</strong>
                <span className="text-xs font-semibold text-gray-600 sm:text-sm">{subtitle}</span>
              </label>
            )
          })}
        </div>
      </fieldset>
      {gold && (
        <fieldset disabled={creation.creating} className="grid min-w-0 gap-3">
          <legend className="mb-2 flex items-center gap-1.5 font-bold"><Timer size={18} />제한 시간</legend>
          <div className="grid grid-cols-[repeat(4,minmax(0,1fr))_1.7fr] gap-1.5">
            {durationOptions.map(option => (
              <label key={option} className={'grid min-h-11 cursor-pointer place-items-center rounded-xl border-2 text-center focus-within:ring-3 focus-within:ring-brand/50 ' +
                (duration === option ? 'border-ink bg-amber-300' : 'border-gray-200 hover:bg-amber-50')}>
                <input type="radio" name="duration" value={option} checked={duration === option}
                  onChange={() => setDuration(option)} className="sr-only" />
                <span className="text-sm font-bold sm:text-base">{option === 'custom' ? '직접 입력' : option + '분'}</span>
              </label>
            ))}
          </div>
          {duration === 'custom' && (
            <label className="grid gap-1">
              <span className="text-sm">직접 입력 (분)</span>
              <input className="field" type="number" min={1} max={60} step={1} inputMode="numeric"
                placeholder="1~60" value={custom} required onChange={e => setCustom(e.target.value)} />
              {!valid && custom && <span role="alert" className="error">1~60 사이의 정수로 입력해 주세요.</span>}
            </label>
          )}
          <button type="button" role="switch" aria-checked={allowStealSwap} onClick={() => setAllowStealSwap(v => !v)}
            className="flex min-h-12 items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 font-bold">
            뺏기·바꾸기 허용
            <span className={'flex h-7 w-12 items-center rounded-full border-2 p-0.5 ' +
              (allowStealSwap ? 'justify-end bg-amber-300' : 'bg-gray-200')}>
              <span className="size-5 rounded-full border-2 bg-white" />
            </span>
          </button>
        </fieldset>
      )}
      {creation.error && <p role="alert" className="error">{creation.error}</p>}
      <button type="submit" className="btn" disabled={creation.creating || !valid}>
        {creation.creating ? '방을 여는 중…' : '방 열기'} <ArrowRight size={20} />
      </button>
    </form>
  )
}

function RoomHistory({ userId }: { userId: string }) {
  const [page, setPage] = useState(0)
  const [rooms, setRooms] = useState<PastRoom[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    setRooms(null)
    setError('')
    const start = page * pageSize
    getClient().from('game_rooms').select('id,pin,game_mode,created_at,quiz_sets(title)')
      .eq('host_id', userId).eq('status', 'finished')
      .order('created_at', { ascending: false }).order('id').range(start, start + pageSize)
      .overrideTypes<PastRoom[], { merge: false }>()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(errorText(error))
        else setRooms(data)
      })
    return () => { cancelled = true }
  }, [page, userId])

  return (
    <section className="panel mt-6 grid gap-4 p-6 sm:p-8">
      <h2 className="flex items-center gap-2 text-2xl font-extrabold"><ChartColumn /> 결과 리포트</h2>
      {error ? <p role="alert" className="error">{error}</p> : !rooms ? <p role="status">결과 목록을 불러오는 중…</p>
        : !rooms.length && <p>게임이 끝나면 여기에 결과가 표시돼요.</p>}
      {rooms?.slice(0, pageSize).map(room => (
        <Link key={room.id} to={'/teacher/results/' + room.id}
          className="flex min-w-0 items-center gap-3 rounded-2xl border-2 p-4 hover:bg-violet-50">
          <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <ModeBadge mode={room.game_mode} />
            <strong className="truncate">{room.quiz_sets.title}</strong>
            <span className="shrink-0 font-bold text-brand">PIN {room.pin}</span>
            <time className="shrink-0 text-sm text-ink/75 sm:ml-auto" dateTime={room.created_at}>
              {roomDate.format(new Date(room.created_at))} 개설
            </time>
          </span>
          <ArrowRight className="shrink-0" size={20} />
        </Link>
      ))}
      <div className="flex justify-end gap-4 font-bold text-brand empty:hidden">
        {page > 0 && <button className="p-2" onClick={() => setPage(page - 1)}>이전 페이지</button>}
        {rooms && rooms.length > pageSize && <button className="p-2" onClick={() => setPage(page + 1)}>다음 페이지</button>}
      </div>
    </section>
  )
}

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
    getClient().from('game_rooms').select('pin,quiz_set_id,status,game_mode').eq('host_id', userId)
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
      <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
        <section className="panel grid min-w-0 gap-5 p-4 sm:p-8">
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
              <GameSetup quizId={quizId} creation={creation} />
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
              <span className="grid min-w-0 gap-1">
                <ModeBadge mode={room.game_mode} />
                <strong className="block truncate">{quizzes.find(set => set.id === room.quiz_set_id)?.title}</strong>
                <span className="text-sm font-bold text-brand">PIN {room.pin} · {stages[room.status]}</span>
              </span>
              <ArrowRight className="shrink-0" size={20} />
            </Link>
          ))}
        </section>
      </div>
      {userId && <RoomHistory key={userId} userId={userId} />}
    </main>
  )
}
