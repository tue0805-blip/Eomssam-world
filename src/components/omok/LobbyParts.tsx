import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { useSound } from '../../contexts/SoundContext'
import { createOmokRoom, gradeName, myColor, ruleName, type OmokCard, type OmokOptions, type OmokPlayer } from '../../lib/omokApi'
import { errorText } from '../../lib/supabase'
import Dialog from '../Dialog'
import { PixelOmok } from '../pixel/PixelIcons'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { Stone } from './OmokBoard'
import './omok.css'

export function Sealed() {
  return <section className="panel mx-auto grid w-full max-w-lg justify-items-center gap-4 p-8 text-center">
    <PixelOmok size={60} />
    <h1 className="text-2xl text-gold">오목 아레나 봉인 중</h1>
    <p>현재 선생님이 오목 아레나를 잠시 닫아 두었습니다.</p>
    <p className="text-muted">진행 중인 대국의 시계도 잠시 멈춰요.</p>
    <Link to="/profile" className="btn">내 프로필로 돌아가기</Link>
  </section>
}

export function CreateOmok({ close, initial }: { close: () => void; initial?: OmokOptions }) {
  const [rule, setRule] = useState(initial?.rule_mode ?? 'standard')
  const [seconds, setSeconds] = useState(initial?.turn_time_sec ?? 30)
  const [random, setRandom] = useState(initial?.random_colors ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const { play } = useSound()

  async function create() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await createOmokRoom({ rule_mode: rule, turn_time_sec: seconds, random_colors: random })
      play('menuConfirm')
      navigate('/omok/' + result.pin_code, { replace: !!initial })
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return <Dialog title="오목 방 만들기" close={() => { if (!busy) close() }}>
    <fieldset disabled={busy} className="omok-create">
      <div>
        <h3>대국 규칙</h3>
        {(['standard', 'free'] as const).map(value => <button key={value} aria-pressed={rule === value}
          onClick={() => setRule(value)}>{value === 'standard' ? '표준 오목 (흑 6목 금지 · 추천)' : '자유 오목'}</button>)}
        <p>{rule === 'standard' ? '흑은 정확히 5개, 백은 5개 이상 이어야 이겨요.' : '흑과 백 모두 5개 이상 이으면 이겨요.'}</p>
      </div>
      <div>
        <h3>한 수 제한시간</h3>
        <div className="grid grid-cols-3 gap-2">
          {([15, 30, 60] as const).map((n, i) => <button key={n} aria-pressed={n === seconds}
            onClick={() => setSeconds(n)}>{n}초 <small className="block">{['스피드','표준','여유'][i]}</small></button>)}
        </div>
      </div>
      <div>
        <button className="omok-switch" role="switch" aria-checked={random} onClick={() => setRandom(!random)}>
          흑·백 랜덤 배정 <b>{random ? 'ON' : 'OFF'}</b>
        </button>
        <p>{random ? '도전자가 입장할 때 선공을 무작위로 정해요.' : '방장이 흑돌로 먼저 시작해요.'}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn w-full" onClick={create}>{busy ? '생성 중…' : '방 만들기'}</button>
    </fieldset>
  </Dialog>
}

function Seat({ player, black }: { player: OmokPlayer | null; black?: boolean }) {
  return <div className="omok-seat">
    <Stone color={black ? 1 : 2} />
    {player ? <>
      <PixelAvatar avatarId={player.avatar_id} size={32} />
      <strong>{player.display_name}</strong>
      {player.is_me && <small>ME</small>}
    </> : <span className="text-muted">도전자 대기 중</span>}
  </div>
}

type CardsProps = {
  rooms: OmokCard[]
  refresh: () => void
  busy: boolean
  manage?: boolean
  teacher?: boolean
  onAction: (room: OmokCard) => void
}

export function OmokCards({ rooms, busy, onAction, refresh, manage, teacher }: CardsProps) {
  return <section className="min-w-0">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg sm:text-xl">{manage ? '전 학년 오목 방' : '열린 대국'} <span className="text-brand">{rooms.length}</span></h2>
      <button className="flex items-center gap-2 py-2 text-sm text-muted" onClick={refresh} aria-label="오목 방 새로고침">
        <RefreshCw size={16} />새로고침
      </button>
    </div>
    {!rooms.length && <div className="omok-empty">
      <PixelOmok size={44} />{manage ? '현재 열린 오목 방이 없습니다.' : '아직 열린 방이 없어요. 첫 대국을 열어 보세요!'}
    </div>}
    <div className="omok-cards">
      {rooms.map(room => {
        const waiting = room.status === 'waiting'
        const mine = myColor(room) !== null
        const staffView = teacher && !!room.allowed_grade_key
        return <article key={room.room_id}>
          <div className="omok-card-title">
            <strong><PixelOmok />오목 2인 대전</strong>
            <b className={waiting ? 'text-mint' : 'text-gold'}>{waiting ? '대기 중 (1/2)' : '대국 중 (2/2)'}</b>
          </div>
          <p className="text-sm text-muted">
            {ruleName(room.rule_mode)} · {room.turn_time_sec}초 · {room.random_colors ? '흑백 랜덤' : '방장 선공'}
          </p>
          {(manage || teacher) && <p className="mt-1 font-pixel text-sm text-brand">
            {gradeName(room.allowed_grade_key)} · {room.move_count}수
          </p>}
          <div className="omok-seats">
            <Seat player={room.black} black /><Seat player={room.white} />
          </div>
          {manage ? <button className="btn secondary w-full" disabled={busy} onClick={() => onAction(room)}>강제 종료</button>
            : staffView ? <Link className="btn secondary w-full" to={'/omok/' + room.pin_code}>대국 확인</Link>
              : <button disabled={busy || (!waiting && !mine)} onClick={() => onAction(room)}
                className={'btn w-full' + (mine || !waiting ? ' secondary' : '')}>
                {mine ? '방으로 돌아가기' : waiting ? '대국 참가' : '대국 진행 중'}
              </button>}
        </article>
      })}
    </div>
  </section>
}
