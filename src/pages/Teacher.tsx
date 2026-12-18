import { useEffect, useState } from 'react'
import { ArrowRight, ChartColumn, Check, LibraryBig, Timer } from 'lucide-react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { PixelAtom, PixelBolt, PixelChestClosed, PixelFlask, PixelPlanet } from '../components/pixel/PixelIcons'
import TeacherWorkspace from '../components/StudentRoster'
import { useUser } from '../lib/auth'
import { errorText, getClient } from '../lib/supabase'
import { useCreateRoom, useQuizzes } from '../lib/quizzes'

const stages = { waiting: '대기 중', playing: '진행 중', revealed: '정답 공개' }
const modes = [
  { id: 'classic', title: '클래식 퀴즈', subtitle: '교사 진행', icon: PixelAtom },
  { id: 'gold_quest', title: '골드 퀘스트', subtitle: '제한 시간 보물상자', icon: PixelChestClosed },
  { id: 'battle_royale', title: '배틀로얄', subtitle: '1:1 에너지 서바이벌', icon: PixelBolt },
] as const
const durationOptions = [3, 5, 7, 10, 'custom'] as const
type Mode = typeof modes[number]['id']
// Only link rooms with a playable controller and report in this client.
const supportedModes = modes.map(mode => mode.id)
type Duration = typeof durationOptions[number]
type OpenRoom = { pin: string; quiz_set_id: string; status: keyof typeof stages; game_mode: Mode }
type PastRoom = { id: string; pin: string; created_at: string; quiz_sets: { title: string }; game_mode: Mode }
const pageSize = 5
const roomDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function ModeBadge({ mode }: { mode: Mode }) {
  if (mode === 'battle_royale') return <span className="w-fit shrink-0 bg-magic/20 px-2 py-1 text-xs font-extrabold text-lilac">배틀로얄</span>
  return mode === 'gold_quest'
    ? <span className="w-fit shrink-0 bg-gold/15 px-2 py-1 text-xs font-extrabold text-gold">골드 퀘스트</span>
    : <span className="w-fit shrink-0 bg-plasma/15 px-2 py-1 text-xs font-extrabold text-brand">클래식</span>
}

function GameSetup({ quizId, creation }: { quizId: string; creation: ReturnType<typeof useCreateRoom> }) {
  const [mode, setMode] = useState<Mode>('classic')
  const [duration, setDuration] = useState<Duration>(5)
  const [custom, setCustom] = useState('')
  const [allowStealSwap, setAllowStealSwap] = useState(true)
  const [shuffle, setShuffle] = useState(true)
  const [targetTimeout, setTargetTimeout] = useState(15)
  const [energy, setEnergy] = useState(5)
  const [automatic, setAutomatic] = useState(true)
  const minutes = duration === 'custom' ? Number(custom) : duration
  const gold = mode === 'gold_quest'
  const valid = !gold || (Number.isInteger(minutes) && minutes >= 1 && minutes <= 60)

  return (
    <form className="grid min-w-0 gap-5" onSubmit={e => {
      e.preventDefault()
      if (valid) void creation.createRoom(quizId, mode === 'battle_royale' ? { energy, automatic }
        : gold ? { durationSec: minutes * 60, allowStealSwap, targetTimeout } : undefined, shuffle)
    }}>
      <fieldset disabled={creation.creating} className="min-w-0">
        <legend className="mb-2 text-[17px] font-bold">게임 모드</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {modes.map(({ id, icon: Icon, title, subtitle }) => {
            const selected = mode === id
            const isGold = id === 'gold_quest'
            return (
              <label key={id} className={'grid cursor-pointer content-start gap-1 border-2 p-2.5 focus-within:ring-3 focus-within:ring-brand/50 sm:p-4 ' +
                (id === 'battle_royale' ? 'col-span-2 sm:col-span-1 ' : '') +
                (selected ? (isGold ? 'border-gold bg-gold/15' : id === 'battle_royale' ? 'border-lilac bg-magic/20' : 'border-brand bg-plasma/15')
                  : 'border-line bg-well hover:border-brand')}>
                <input type="radio" name="game_mode" value={id} checked={selected} onChange={() => setMode(id)} className="sr-only" />
                <span className="mb-1 flex items-center justify-between">
                  <Icon size={36} />
                  <span className={'grid size-5 place-items-center border-2 ' +
                    (selected ? 'border-ink bg-well text-white' : 'border-line')}>
                    {selected && <Check size={14} strokeWidth={4} />}
                  </span>
                </span>
                <strong className="text-base font-extrabold sm:text-lg">{title}</strong>
                <span className="text-xs font-semibold text-muted sm:text-sm">{subtitle}</span>
              </label>
            )
          })}
        </div>
      </fieldset>
      <button type="button" role="switch" aria-checked={shuffle} disabled={creation.creating}
        onClick={() => setShuffle(v => !v)}
        className="flex min-h-14 items-center justify-between gap-2 border-2 bg-well px-3 py-2 text-left">
        <span>정답 선지 랜덤 섞기
          <span className="mt-1 block font-sans text-sm text-muted">
            {shuffle ? '학생마다 보기 순서와 색상을 섞습니다.' : '모두 같은 순서로 보기를 봅니다.'}
          </span>
        </span>
        <span className={'border-2 px-2 py-1 font-pixel ' + (shuffle ? 'border-mint bg-mint/10 text-mint' : 'text-muted')}>
          {shuffle ? 'ON' : 'OFF'}
        </span>
      </button>
      {mode === 'battle_royale' && (
        <fieldset disabled={creation.creating} className="grid min-w-0 gap-3">
          <legend className="mb-3 text-sm font-bold text-lilac">정확도와 속도로 맞붙는 동시 1대1 탈락 대결 · 권장 7분</legend>
          <strong className="font-pixel">초기 에너지 (HP)</strong>
          <div className="grid grid-cols-3 gap-2">
            {([3, 5, 7] as const).map(hp => (
              <label key={hp} className={'cursor-pointer border-2 px-1 py-2 text-center focus-within:ring-2 focus-within:ring-brand ' +
                (energy === hp ? 'border-gold bg-gold/10 text-gold' : 'border-line bg-well')}>
                <input className="sr-only" type="radio" name="energy" value={hp} checked={energy === hp} onChange={() => setEnergy(hp)} />
                <span className="block text-lg">{hp}칸</span>
                <span className="mx-auto my-1.5 flex max-w-20 gap-0.5" aria-hidden="true">
                  {Array.from({ length: hp }, (_, i) => <i className="h-2 flex-1 bg-current" key={i} />)}
                </span>
                <span className="text-xs">{hp === 3 ? '스피드전' : hp === 5 ? '표준 · 추천' : '장기전'}</span>
              </label>
            ))}
          </div>
          <button type="button" role="switch" aria-checked={automatic} onClick={() => setAutomatic(v => !v)}
            className="flex min-h-12 items-center justify-between gap-2 border-2 bg-well px-3">
            라운드 자동 진행 <span className={automatic ? 'text-mint' : 'text-muted'}>{automatic ? 'ON' : 'OFF'}</span>
          </button>
          <p className="text-sm text-muted">{automatic ? '대진 3초 → 문제 → 전원 응답 또는 시간 종료 후 정산 → 결과 4초' : '선생님이 단계마다 직접 진행합니다.'}</p>
        </fieldset>
      )}
      {gold && (
        <fieldset disabled={creation.creating} className="grid min-w-0 gap-3">
          <legend className="mb-2 flex items-center gap-1.5 font-bold"><Timer size={18} />제한 시간</legend>
          <div className="grid grid-cols-[repeat(4,minmax(0,1fr))_1.7fr] gap-1.5">
            {durationOptions.map(option => (
              <label key={option} className={'grid min-h-11 cursor-pointer place-items-center border-2 text-center focus-within:ring-3 focus-within:ring-brand/50 ' +
                (duration === option ? 'border-ink bg-gold text-night' : 'border-line hover:bg-gold/10')}>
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
            className="flex min-h-12 items-center justify-between gap-2 bg-gold/10 px-3 font-bold">
            뺏기·바꾸기 허용
            <span className={'flex h-7 w-12 items-center border-2 p-0.5 ' +
              (allowStealSwap ? 'justify-end bg-gold text-night' : 'bg-line')}>
              <span className="size-5 border-2 border-night bg-ink" />
            </span>
          </button>
        </fieldset>
      )}
      {gold && allowStealSwap && (
        <fieldset disabled={creation.creating} className="min-w-0">
          <legend className="mb-2 font-bold text-gold">뺏기·바꾸기 선택 제한시간</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {[10, 15, 20, 30, 0].map(value => (
              <label key={value} className={'grid min-h-14 cursor-pointer place-content-center border-2 px-1 text-center text-sm focus-within:ring-2 focus-within:ring-brand ' +
                (value === targetTimeout ? 'border-gold bg-gold/15 text-gold' : 'border-line bg-well')}>
                <input className="sr-only" type="radio" name="target-timeout" value={value}
                  checked={targetTimeout === value} onChange={() => setTargetTimeout(value)} />
                {value === 0 ? '제한 없음' : value + '초'}
                {value === 15 && <span className="text-xs">추천</span>}
              </label>
            ))}
          </div>
          <p className="mt-2 font-sans text-sm text-muted">
            {targetTimeout ? '상자를 연 뒤 시간 안에 대상을 고르지 않으면 다음 문제로 넘어갑니다.' : '게임이 끝나기 전까지 선택할 수 있습니다.'}
          </p>
        </fieldset>
      )}
      {creation.error && <p role="alert" className="error">{creation.error}</p>}
      <button type="submit" className="btn" disabled={creation.creating || !valid}>
        <PixelBolt size={20} />{creation.creating ? '방을 여는 중…' : '방 열기'}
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
      .eq('host_id', userId).eq('status', 'finished').in('game_mode', supportedModes)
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
    <section className="panel grid min-w-0 gap-3 p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-2xl font-extrabold"><ChartColumn className="text-brand" /> 결과 리포트</h2>
      {error ? <p role="alert" className="error">{error}</p> : !rooms ? <p role="status">결과 목록을 불러오는 중…</p>
        : !rooms.length && <p>게임이 끝나면 여기에 결과가 표시돼요.</p>}
      {rooms?.slice(0, pageSize).map(room => (
        <Link key={room.id} to={'/teacher/results/' + room.id}
          className="lab-entry flex min-w-0 items-center gap-3 border-2 p-3">
          <span className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
            <ModeBadge mode={room.game_mode} />
            <strong className="truncate">{room.quiz_sets.title}</strong>
            <span className="shrink-0 text-sm font-bold text-brand">PIN {room.pin}</span>
            <time className="text-xs text-muted sm:text-sm" dateTime={room.created_at}>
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
  const userId = useUser()!.id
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
      .in('status', Object.keys(stages)).in('game_mode', supportedModes).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setRoomError(errorText(error))
        else setRooms(data)
      })
    return () => { cancelled = true }
  }, [userId])

  if (oldPin && /^\d{6}$/.test(oldPin)) return <Navigate replace to={'/teacher/room/' + oldPin} />

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pt-4 pb-10">
      <div className="mb-6 flex items-center gap-2 justify-between flex-wrap">
        <div>
          <p className="pixel-caption mb-2">LAB MASTER</p>
          <h1 className="text-2xl sm:text-4xl font-black">교사 대시보드</h1>
        </div>
        <Link className="btn secondary" to="/teacher/quizzes"><LibraryBig className="hidden min-[400px]:block" size={20} /> 퀴즈 관리</Link>
      </div>
      <TeacherWorkspace key={userId} userId={userId}>
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <section className="panel grid min-w-0 gap-4 p-4 sm:p-6">
            <h2 className="flex items-center gap-2 text-2xl font-extrabold"><PixelFlask size={32}/> 새 방 열기</h2>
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
          <div className="grid min-w-0 gap-6">
            <section className="panel grid min-w-0 gap-4 p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-2xl font-extrabold"><PixelPlanet size={34}/> 열린 방</h2>
              {roomError ? <p role="alert" className="error">{roomError}</p> :
                !rooms ? <p role="status">방 목록을 불러오는 중…</p> : !rooms.length && <p>아직 열린 방이 없어요.</p>}
              {rooms?.map(room => (
                <Link key={room.pin} to={'/teacher/room/' + room.pin}
                  className="lab-entry flex min-w-0 items-center justify-between gap-3 border-2 p-4">
                  <span className="grid min-w-0 gap-1">
                    <ModeBadge mode={room.game_mode} />
                    <strong className="block truncate">{quizzes.find(set => set.id === room.quiz_set_id)?.title}</strong>
                    <span className="text-sm font-bold text-brand">PIN {room.pin} · {stages[room.status]}</span>
                  </span>
                  <ArrowRight className="shrink-0" size={20} />
                </Link>
              ))}
            </section>
            {userId && <RoomHistory key={userId} userId={userId} />}
          </div>
        </div>
      </TeacherWorkspace>
    </main>
  )
}
