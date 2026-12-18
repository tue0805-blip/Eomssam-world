import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChartColumn, Check, Eye, Maximize, Minimize, Play, Trophy, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { PixelAvatar } from '../components/pixel/PixelAvatars'
import { PixelExplorer, PixelFlask } from '../components/pixel/PixelIcons'
import Countdown from '../components/Countdown'
import SoundToggleButton from '../components/pixel/SoundToggleButton'
import { useCountdownSound, useSound } from '../contexts/SoundContext'
import GoldBoard from '../components/GoldBoard'
import { finishGoldQuest, startGoldQuest } from '../lib/goldQuestApi'
import { useGoldClock, useGoldEvents } from '../lib/useGoldLive'
import Leaderboard, { FinalResults } from '../components/Leaderboard'
import { useUser } from '../lib/auth'
import { errorText, getClient } from '../lib/supabase'
import { useRoom, type Player, type Room } from '../lib/useRoom'

type Question = {
  position: number
  prompt: string
  options: string[]
  correct_index: number
  time_limit_seconds: number
  base_points: number
}
type Quiz = { title: string; questions: Question[] }
type Action = 'start' | 'reveal' | 'next' | 'finish'
type Controls = {
  room: Room
  players: Player[]
  busy: boolean
  advance: (action: Action) => void
}

function Lobby({ room, players, busy, advance, kick }: Controls & { kick: (player: Player) => void }) {
  return (
    <div className="lobby grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section className="panel grid min-w-0 justify-items-center content-center gap-3 p-5 text-center sm:p-7">
        <h2 className="flex items-center gap-2 text-2xl font-black"><PixelFlask size={32} />방 PIN</h2>
        {room.game_mode === 'gold_quest' &&
          <p className="bg-gold/15 px-3 py-2 font-extrabold">
            골드 퀘스트 · {room.duration_sec / 60}분 · 뺏기와 바꾸기 {room.allow_steal_swap ? '허용' : '꺼짐'}
          </p>}
        <p className="host-pin select-all">{room.pin}</p>
        <QRCodeSVG
          value={window.location.origin + '/play/' + room.pin}
          title="학생 입장 QR 코드" role="img" size={256} marginSize={4}
          className="join-qr h-auto w-[min(64vw,34svh,290px)]"
        />
        <p className="text-base font-bold text-muted sm:text-lg">QR 코드를 스캔하거나 방 PIN을 입력하세요.</p>
      </section>
      <section className="panel flex min-w-0 flex-col gap-6 p-5 sm:p-8">
        <h2 className="flex items-center gap-3 text-2xl font-black sm:text-3xl">
          <PixelExplorer size={34} /> 입장한 학생
          <span className="ml-auto text-brand tabular-nums" aria-live="polite">{players.length}명</span>
        </h2>
        {players.length === 0 ? (
          <p className="my-auto border-2 border-dashed border-line px-4 py-12 text-center text-xl font-bold">
            학생들의 입장을 기다리고 있어요.
          </p>
        ) : (
          <ul className="flex max-h-[42svh] flex-wrap content-start gap-3 overflow-y-auto p-1">
            {players.map(player => (
              <li key={player.player_id} className="flex max-w-full items-center gap-2 border-2 bg-well pl-4 text-xl font-bold">
                <PixelAvatar avatarId={player.avatar_id} size={36} />
                <span className="min-w-0 wrap-anywhere">{player.nickname}</span>
                <button type="button" className="p-3 hover:bg-crimson/15 hover:text-alert" disabled={busy}
                  aria-label={player.nickname + ' 강제 퇴장'} title="강제 퇴장" onClick={() => kick(player)}>
                  <X size={20} strokeWidth={2.5} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex flex-wrap gap-3">
          <button className="btn grow" disabled={busy} onClick={() => advance('start')}><Play size={21} /> 게임 시작</button>
          <button className="btn secondary" disabled={busy} onClick={() => advance('finish')}>방 종료</button>
        </div>
      </section>
    </div>
  )
}

function Round({ room, players, quiz, advance, busy }: Controls & { quiz: Quiz }) {
  const current = room.current_question_index
  const question = quiz.questions.find(q => q.position === current)
  if (!question) return <p role="alert" className="error">현재 문항을 불러오지 못했어요. 새로고침해 주세요.</p>

  const revealed = room.status === 'revealed'
  const last = current + 1 === quiz.questions.length
  const submitted = room.submitted_count
  return (
    <div className={revealed ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(330px,1fr)]' : ''}>
      <section className="panel grid min-w-0 gap-6 p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-3 text-lg font-extrabold sm:text-2xl">
          <span className="bg-well px-4 py-2 text-white">문제 {current + 1} / {quiz.questions.length}</span>
          <span>기본 {question.base_points.toLocaleString()}점</span>
          <div className="ml-auto">
            {revealed ? <span className="text-mint">정답 공개</span> :
              <Countdown key={current} startedAt={room.question_started_at} seconds={question.time_limit_seconds} />}
          </div>
        </div>
        <h2 className="question-text text-[clamp(1.7rem,3.3vw,3.75rem)] leading-relaxed font-black whitespace-pre-line wrap-anywhere">
          {question.prompt}
        </h2>
        <ol className="grid gap-3 sm:grid-cols-2">
          {question.options.map((option, index) => {
            const correct = revealed && index === question.correct_index
            return (
              <li key={index} className={'play-choice ' + (correct ? 'correct' : '')}>
                <span className="choice-number">{index + 1}</span>
                <span className="whitespace-pre-line wrap-anywhere">{option}</span>
                {correct && <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-base font-black text-mint"><Check strokeWidth={3} /> 정답</span>}
              </li>
            )
          })}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t-2 border-ink/15 pt-5">
          <p className="flex flex-wrap items-center gap-3 text-xl font-extrabold sm:text-2xl" role="status">
            제출 완료
            <strong className="text-3xl font-black tabular-nums sm:text-4xl">
              <span className="text-brand">{submitted}</span> / {players.length}명
            </strong>
          </p>
          {!revealed ? <button className="btn" disabled={busy} onClick={() => advance('reveal')}><Eye /> 마감 및 정답 공개</button>
            : last ? <button className="btn" disabled={busy} onClick={() => advance('finish')}><Trophy /> 최종 결과 보기</button>
            : <div className="flex flex-wrap gap-3">
                <button className="btn secondary" disabled={busy} onClick={() => advance('finish')}>게임 종료</button>
                <button className="btn" disabled={busy} onClick={() => advance('next')}>다음 문제 <ArrowRight /></button>
              </div>}
        </div>
      </section>
      {revealed && <Leaderboard players={players} large />}
    </div>
  )
}

function GoldHost({ room, players, busy, advance, refresh }: Controls & { refresh: () => void }) {
  const { seconds, clockError } = useGoldClock(room, refresh, true)
  useCountdownSound(seconds)
  const { events, feedError } = useGoldEvents(room)
  return <>
    {(clockError || feedError) && room.status === 'playing' && (
      <p role="status" className="mb-3 text-center font-bold">
        {clockError ? '남은 시간을 다시 확인하고 있어요.' : '최근 이벤트를 다시 불러오고 있어요.'}
      </p>
    )}
    <GoldBoard players={players} events={events} seconds={seconds} finished={room.status === 'finished'}
      busy={busy} onFinish={() => advance('finish')} />
  </>
}

function HostRoom({ pin }: { pin: string }) {
  const user = useUser()
  const { room, players, error, loading, refresh } = useRoom(pin)
  const [quiz, setQuiz] = useState<Quiz | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const screen = useRef<HTMLElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const quizId = room && room.host_id === user?.id ? room.quiz_set_id : undefined
  const gold = room?.game_mode === 'gold_quest'
  const { play } = useSound()
  const celebrated = useRef(false)
  useEffect(() => {
    if (celebrated.current || room?.status !== 'finished' || !quizId || !(quiz || gold) ||
        loading || error || !players.length) return
    celebrated.current = true
    play('levelUp')
  }, [room?.status, quizId, quiz, gold, loading, error, players.length, play])

  useEffect(() => {
    if (document.fullscreenElement) screen.current?.scrollTo(0, 0)
    else window.scrollTo(0, 0)
  }, [room?.status, room?.current_question_index])

  useEffect(() => {
    if (!quizId) return
    let cancelled = false
    getClient().from('quiz_sets')
      .select(gold ? 'title' : 'title, questions(position, prompt, options, correct_index, time_limit_seconds, base_points)')
      .eq('id', quizId).single<Quiz>().then(({ data, error }) => {
        if (cancelled) return
        if (error) setMessage('퀴즈를 불러오지 못했어요. 새로고침해 주세요.')
        else setQuiz(data)
      })
    return () => { cancelled = true }
  }, [quizId, gold])

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === screen.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  async function toggleFullscreen() {
    try {
      if (fullscreen) await document.exitFullscreen()
      else await screen.current?.requestFullscreen()
    } catch {
      setMessage('전체 화면을 열 수 없어요. 브라우저 권한을 확인해 주세요.')
    }
  }

  async function run(action: Action | Player) {
    if (!room || busy) return
    if (typeof action !== 'string' && !window.confirm(`${action.nickname} 학생을 강제 퇴장할까요? 이 계정은 이 방에 다시 입장할 수 없어요.`)) return
    if (action === 'finish' && room.status === 'waiting' && !window.confirm('시작하지 않고 방을 종료할까요?')) return
    if (action === 'finish' && gold && room.status === 'playing' &&
      !window.confirm('지금 골드 퀘스트를 종료하고 최종 순위를 공개할까요?')) return
    if (action === 'finish' && room.status === 'revealed' && quiz && room.current_question_index + 1 < quiz.questions.length
      && !window.confirm('남은 문제를 건너뛰고 게임을 종료할까요? 종료하면 다시 시작할 수 없어요.')) return
    setMessage('')
    setBusy(true)
    try {
      if (gold && action === 'start') await startGoldQuest(room.id)
      else if (gold && action === 'finish') await finishGoldQuest(room.id, true)
      else {
        const db = getClient()
        const request = typeof action !== 'string'
          ? db.rpc('kick_player', { p_room_id: room.id, p_player_id: action.player_id })
          : db.rpc('advance_room_state', {
              p_room_id: room.id, p_action: action, p_expected_index: room.current_question_index,
            })
        const { error } = await request.abortSignal(AbortSignal.timeout(10000))
        if (error) throw error
      }
    } catch (err) {
      setMessage(errorText(err))
    } finally {
      refresh()
      setBusy(false)
    }
  }

  const problem = error || message || (!loading && !quizId && '내가 연 방을 찾을 수 없어요.')
  return (
    <main ref={screen} className={fullscreen
      ? 'overflow-y-auto bg-night p-4 lg:p-8'
      : 'mx-auto w-full max-w-[1500px] px-5 pt-3 pb-10 sm:px-10'}>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Link to="/teacher" className="inline-flex items-center gap-1 font-bold hover:text-brand"><ArrowLeft size={20} /> 대시보드</Link>
        <h1 className="order-last w-full text-2xl font-black wrap-anywhere sm:order-none sm:w-auto sm:flex-1 sm:text-center lg:text-3xl">{quiz?.title}</h1>
        {room?.status === 'finished' && quizId && (
          <Link className="btn" to={'/teacher/results/' + room.id}><ChartColumn size={20} /> 결과 리포트</Link>
        )}
        <div className="ml-auto flex items-center gap-2 sm:gap-4">
          {document.fullscreenEnabled && (
            <button className="inline-flex items-center gap-2 font-bold hover:text-brand" onClick={toggleFullscreen}
              aria-label={fullscreen ? '전체 화면 종료' : '전체 화면'}>
              {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
              <span className="hidden min-[380px]:inline">{fullscreen ? '전체 화면 종료' : '전체 화면'}</span>
            </button>
          )}
          <SoundToggleButton />
        </div>
      </div>
      {problem && <p role="alert" className="error mb-4">{problem}</p>}
      {!loading && room && quizId && (quiz || gold) && (!error || (gold && room.status === 'playing')) ? (
        room.status === 'waiting' ? <Lobby room={room} players={players} busy={busy} advance={run} kick={run} />
        : gold ? <GoldHost room={room} players={players} busy={busy} advance={run} refresh={refresh} />
        : room.status === 'finished' ? <FinalResults players={players} />
        : quiz && <Round room={room} players={players} busy={busy} advance={run} quiz={quiz} />
      ) : !problem && <p role="status">방을 불러오는 중…</p>}
    </main>
  )
}

export default function TeacherRoom() {
  const { pin } = useParams()
  if (!pin || !/^\d{6}$/.test(pin)) return <Navigate to="/teacher" replace />
  return <HostRoom key={pin} pin={pin} />
}
