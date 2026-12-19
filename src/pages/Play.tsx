import { lazy, useEffect, useRef } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ChevronDown, CircleCheck, CircleMinus, CircleX, Users, WifiOff } from 'lucide-react'
import Leaderboard, { FinalResults } from '../components/Leaderboard'
import { ClassicHud } from '../components/PlayerHud'
import { PixelAvatar } from '../components/pixel/PixelAvatars'
import { PixelExplorer, PixelFlask, PixelHeart } from '../components/pixel/PixelIcons'
import { useStudentHost } from '../lib/useStudentHost'
import StudentLobby, { RoomExit } from '../components/rooms/StudentLobby'
import StudentQuestion from '../components/StudentQuestion'
import { FinishedLevel } from '../components/LevelUpBanner'
import { useSound } from '../contexts/SoundContext'
import { useProfile, useUser } from '../lib/auth'
import { readSummary, stage, useSnapshot, type PlayProps, type Summary } from '../lib/play'
import { useRoom, type Player, type Room } from '../lib/useRoom'

const GoldPlay = lazy(() => import('../components/GoldPlay'))
const BattlePlay = lazy(() => import('../components/battle/BattlePlay'))

function Waiting({ room, players, userId }: { room: Room; players: Player[]; userId: string }) {
  const me = players.find(p => p.player_id === userId)
  return (
    <section className="panel mx-auto w-full max-w-xl p-6 text-center sm:p-9">
      <div className="flex items-center justify-between gap-2 font-extrabold sm:text-lg">
        <span className="text-brand">방 PIN {room.pin}</span>
        <span className="flex items-center gap-2" aria-live="polite"><Users size={21} /> 참가 {players.length}명</span>
      </div>
      <div aria-hidden="true" className="lab-bench">
        <PixelAvatar avatarId={me?.avatar_id} size={64} /><PixelFlask size={108} /><PixelExplorer size={64} />
      </div>
      <h1 className="text-2xl font-black sm:text-4xl">실험실 <span>입장 완료!</span></h1>
      {me && <p className="mt-4 text-xl font-bold wrap-anywhere"><PixelAvatar className="mr-2 inline-block" avatarId={me.avatar_id} /><strong className="text-brand">{me.nickname}</strong>님, 반가워요!</p>}
      <p className="mt-2 font-medium text-muted">마스터가 시작할 때까지 대기 중…</p>
      {players.length > 1 && (
        <ul aria-label="함께 탐험하는 친구들" className="mt-5 flex max-h-48 flex-wrap justify-center gap-2 overflow-y-auto">
          {players.filter(player => player.player_id !== userId).map(player =>
            <li key={player.player_id} className="flex max-w-full items-center gap-2 border-2 bg-well px-3 py-1.5 font-bold">
              <PixelAvatar avatarId={player.avatar_id} size={28} />
              <span className="min-w-0 wrap-anywhere">{player.nickname}</span>
            </li>
          )}
        </ul>
      )}
      {room.game_mode === 'gold_quest' && (
        <p className="mt-4 bg-gold/15 p-3 font-bold">
          골드 퀘스트 · {room.duration_sec / 60}분<br />
          정답을 맞히고 보물상자를 열어 골드를 모아요.
          {room.allow_steal_swap && ' 뺏기와 바꾸기도 가능해요!'}
        </p>
      )}
    </section>
  )
}

function PersonalStats({ result }: { result: Summary }) {
  const final = result.status === 'finished'
  const accuracy = result.question_count ? Math.round(result.correct_count * 1000 / result.question_count) / 10 : null
  return (
    <dl className={'grid gap-2 bg-well py-4 text-center font-bold ' +
      (final ? 'grid-cols-3' : 'grid-cols-2')}>
      <div>
        <dt className="text-sm text-muted sm:text-base">{final ? '최종 순위' : '내 순위'}</dt>
        <dd className="mt-1 text-xl font-black tabular-nums sm:text-3xl">{result.rank}위
          <span className="block text-xs font-semibold text-muted sm:text-sm">전체 {result.player_count}명</span>
        </dd>
      </div>
      <div>
        <dt className="text-sm text-muted sm:text-base">총점</dt>
        <dd className="mt-1 text-xl font-black text-brand tabular-nums wrap-anywhere sm:text-3xl">{result.score.toLocaleString('ko-KR')}점</dd>
      </div>
      {final && <div>
        <dt className="text-sm text-muted sm:text-base">정답률</dt>
        <dd className="mt-1 text-xl font-black tabular-nums sm:text-3xl">{accuracy === null ? '—' : accuracy + '%'}
          <span className="block text-xs font-semibold text-muted sm:text-sm">{result.correct_count} / {result.question_count}문제</span>
        </dd>
      </div>}
    </dl>
  )
}

function AnswerHistory({ marks }: Pick<Summary, 'marks'>) {
  if (!marks.length) return null
  return (
    <details className="group border-t border-ink/15 text-left">
      <summary className="flex cursor-pointer items-center justify-between gap-2 pt-3 font-bold">
        내 정오표 <ChevronDown size={20} className="group-open:rotate-180" />
      </summary>
      <ol className="mt-3 flex max-h-56 flex-wrap gap-2 overflow-y-auto">
        {marks.map((mark, index) => (
          <li key={index} className={'px-2.5 py-1.5 text-sm font-bold ' +
            (mark === null ? 'bg-well text-muted' : mark ? 'bg-mint/15 text-mint' : 'bg-crimson/15 text-alert')}>
            {index + 1}번 · {mark === null ? '미제출' : mark ? '정답' : '오답'}
          </li>
        ))}
      </ol>
    </details>
  )
}

function Results(props: PlayProps & { players: Player[]; userId: string }) {
  const { data: result, error } = useSnapshot(props, readSummary)
  const { play } = useSound()
  // submit_answer deliberately withholds correctness until the teacher reveals it.
  // This component is keyed by round. Ignore missed answers and reconnect snapshots.
  const heard = useRef(false)
  useEffect(() => {
    if (heard.current || result?.status !== 'revealed' || result.is_correct == null) return
    heard.current = true
    play(result.is_correct ? 'correct' : 'wrong', { streak: result.streak })
  }, [result, play])
  if (!result) return <p role="status" className="panel p-6 text-center font-bold">{error || '내 결과를 불러오는 중…'}</p>
  const me = props.players.find(player => player.player_id === props.userId)
  if (result.status === 'finished') return (
    <div className="grid gap-6">
      <section className="panel p-4 text-center sm:p-7">
        <p className="font-bold text-brand wrap-anywhere">
          <PixelAvatar className="mr-2 inline-block" avatarId={me?.avatar_id} />{result.nickname}님의 최종 결과
        </p>
        {me?.xp_awarded != null && <p className="mt-2 text-xl font-bold text-mint">+{me.xp_awarded} XP</p>}
        <h1 className="mt-1 mb-5 text-3xl font-black sm:text-4xl">퀴즈가 끝났어요!</h1>
        {result.question_count ? <div className="grid gap-4">
          <PersonalStats result={result} />
          <AnswerHistory marks={result.marks} />
        </div> : <p>문제를 시작하기 전에 방이 종료됐어요.</p>}
      </section>
      {!!result.question_count && <FinalResults players={props.players} />}
      <RoomExit room={props.room} xp={me?.xp_awarded} />
    </div>
  )
  const skipped = result.is_correct === null
  const Icon = skipped ? CircleMinus : result.is_correct ? CircleCheck : CircleX
  return (
    <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <section className="panel grid min-w-0 gap-4 p-5 sm:gap-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
          <span className="text-brand">문제 {result.current_question_index + 1} 결과</span>
          <span className="flex items-center gap-1 bg-gold/15 px-3 py-1 text-gold">
            <PixelHeart size={18} />{result.streak}연속 정답
          </span>
        </div>
        <div className={'flex flex-wrap items-center justify-between gap-2 text-2xl font-black sm:text-3xl ' +
          (skipped ? 'text-muted' : result.is_correct ? 'text-mint' : 'text-alert')}>
          <h1 className="flex items-center gap-2"><Icon size="1.15em" />{skipped ? '미제출' : result.is_correct ? '맞혔어요!' : '아쉬워요, 오답!'}</h1>
          <p>+{(result.points ?? 0).toLocaleString('ko-KR')}점</p>
        </div>
        <div className="grid gap-2 font-bold whitespace-pre-line wrap-anywhere">
          <p className="text-lg leading-relaxed sm:text-xl">{result.prompt}</p>
          <p className="text-muted">{skipped ? '제출한 답이 없어요.' : '내 답 · ' + result.selected_text}</p>
        </div>
        <PersonalStats result={result} />
        <AnswerHistory marks={result.marks} />
        <p className="text-center text-sm font-semibold text-muted">{props.room.host_type === 'student' ? '5초 후 자동으로 진행됩니다.' : '선생님이 진행하면 화면이 자동으로 바뀌어요.'}</p>
      </section>
      <Leaderboard players={props.players} limit={5} />
    </div>
  )
}

function PlayerRoom({ pin, userId }: { pin: string; userId: string }) {
  const { room, quizTitle, players, kicked, error, loading, refresh, offline } = useRoom(pin)
  const delayed = useStudentHost(room, userId, refresh)
  const studentRoom = room?.host_type === 'student'
  const screen = room && stage[room.status]
  const roundKey = screen + '-' + room?.current_question_index
  useEffect(() => { window.scrollTo(0, 0) }, [roundKey])

  if (kicked) return <main className="panel m-auto p-7 text-center">
    <p className="mb-5 font-bold" role="alert">이 방에서 내보내졌거나 참여 권한이 변경됐어요.</p>
    <Link className="btn" to="/">홈으로</Link>
  </main>
  if (!room && !loading && !error) return <Navigate replace to={'/?pin=' + pin} />
  if (studentRoom && room.student_cancelled) return <main className="panel m-auto grid gap-5 p-7 text-center">
    <h1>자유 대전 방이 종료됐어요.</h1>
    <RoomExit room={room} />
  </main>
  if (!studentRoom && room?.host_id === userId) return <Navigate replace to={'/teacher/room/' + pin} />
  const warning = delayed && <p role="status" className="text-center text-gold">자동 진행 연결을 다시 확인하고 있어요…</p>
  if (room?.game_mode === 'battle_royale' && (!studentRoom || room.status !== 'waiting'))
    return <>{warning}<BattlePlay key={room.id} room={room} userId={userId} /></>

  return (
    <main className={'mx-auto grid w-full grid-cols-1 items-start gap-5 px-4 pt-3 pb-10 sm:px-6 sm:pt-7 ' +
      (screen === 'finished' ? 'max-w-6xl' : 'max-w-5xl')}>
      {warning}
      {(offline || error) && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-2 border-2 bg-gold/15 p-3 font-bold">
          <WifiOff size={18} />{offline ? '인터넷에 연결되면 자동으로 이어집니다.' : '방 정보를 다시 확인하고 있어요.'}
          {!offline && <button className="underline" onClick={refresh}>다시 연결</button>}
        </div>
      )}
      {room?.game_mode === 'classic' && <ClassicHud key={room.id} room={room} players={players} userId={userId} />}
      {room?.status === 'finished' && <FinishedLevel key={'level-' + room.id} roomId={room.id}
        award={players.find(player => player.player_id === userId)?.xp_awarded} />}
      {loading || !room || (error && !players.length && screen !== 'question')
        ? <p role="status" className="text-center">방을 확인하는 중…</p>
        : screen === 'waiting' && studentRoom ? <StudentLobby room={room} title={quizTitle} players={players} userId={userId} refresh={refresh} />
        : screen === 'waiting' ? <Waiting room={room} players={players} userId={userId} />
        : room.game_mode === 'gold_quest' ?
          <GoldPlay room={room} players={players} userId={userId} offline={offline} refresh={refresh} />
        : screen === 'question' ? <StudentQuestion key={roundKey} room={room} userId={userId} refresh={refresh} offline={offline} />
        : <Results key={roundKey} userId={userId} room={room} refresh={refresh} players={players} />}
    </main>
  )
}

export default function Play() {
  const { pin } = useParams()
  const user = useUser()
  const { profile, error } = useProfile()
  if (!pin || !/^\d{6}$/.test(pin)) return <Navigate replace to="/" />
  if (!user || (profile?.role === 'student' && profile.approval_status !== 'approved')) {
    return <Navigate replace to={'/?pin=' + pin} />
  }
  if (!user.is_anonymous && !profile) return error
    ? <Navigate replace to={'/?pin=' + pin} />
    : <p className="m-auto" role="status">출입증 확인 중…</p>
  return <PlayerRoom key={pin + user.id} pin={pin} userId={user.id} />
}
