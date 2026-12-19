import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCountdownSound, useSound } from '../../contexts/SoundContext'
import {
  claimOmokTimeout, gradeName, joinOmokRoom, myColor, placeOmokStone, resignOmokRoom, ruleName,
  type Color, type OmokReason, type OmokRoom, type Point,
} from '../../lib/omokApi'
import { useOmokRoom } from '../../lib/useOmok'
import { errorText } from '../../lib/supabase'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelCrown, PixelOmok } from '../pixel/PixelIcons'
import Dialog from '../Dialog'
import { CreateOmok, Sealed } from './LobbyParts'
import OmokBoard, { coordinate, Stone } from './OmokBoard'

const reasons: Record<OmokReason, string> = {
  five_in_a_row: '5목 완성!', timeout: '시간 초과 승', resign: '상대 기권', draw: '무승부', closed: '대국 종료',
}
type LiveRoom = OmokRoom & { deadline: number }

function TurnClock({ room }: { room: LiveRoom }) {
  const [left, setLeft] = useState(() => room.deadline - performance.now())
  const seconds = Math.max(0, Math.ceil(left / 1000))
  useCountdownSound(myColor(room) === room.current_turn ? seconds : null)
  useEffect(() => {
    const tick = () => setLeft(room.deadline - performance.now())
    tick()
    const timer = window.setInterval(tick, 120)
    return () => window.clearInterval(timer)
  }, [room.deadline])
  return <div className="omok-clock" data-urgent={seconds <= 5}>
    <div className="hp-gauge"><div style={{ width: Math.min(100, Math.max(0, left / (10 * room.turn_time_sec))) + '%' }} /></div>
    <b>{seconds}초</b>
  </div>
}

function Contender({ room, color }: { room: LiveRoom; color: Color }) {
  const player = color === 1 ? room.black : room.white
  const active = room.status === 'playing' && !room.paused && room.current_turn === color
  const won = room.winner === color
  return <section className={'omok-contender side-' + color} data-active={active || won}>
    <div className="omok-side-label">
      <Stone color={color} />{color === 1 ? '흑돌' : '백돌'}{player?.is_me && <b>ME</b>}
    </div>
    {player && <PixelAvatar avatarId={player.avatar_id} size={96} />}
    <h2>{player?.display_name ?? '빈 자리'}</h2>
    {active ? <TurnClock key={room.move_count} room={room} /> :
      <p>{room.paused ? '일시 정지' : room.status === 'playing' ? '대기 중' : won ? '승리!' : '대국 종료'}</p>}
  </section>
}

function Result({ room, close, again }: { room: OmokRoom; close: () => void; again: () => void }) {
  const mine = myColor(room)
  const winner = room.winner === 1 ? room.black : room.winner === 2 ? room.white : null
  const title = !winner ? reasons[room.win_reason!] : mine ? winner.is_me ? '승리!' : '아쉬운 패배' : '대국 결과'
  const expected = room.win_reason === 'draw' ? 10 : winner?.is_me ? 20 : 5
  const note = room.win_reason === 'closed' ? '방이 닫혀 전적과 XP에 반영되지 않았어요.'
    : !room.allowed_grade_key ? '교사 테스트 대국이에요.'
    : room.move_count < 10 ? '10수 미만 대국은 XP가 지급되지 않아요.'
    : !room.settled_cap ? 'XP를 지급하지 않는 친선 대국이에요.'
    : (room.my_xp ?? 0) < expected ? '오늘 오목 XP 한도 도달' : ''
  return <Dialog title={title} close={close}>
    <div className="omok-result">
      {winner && <p className="text-gold">{winner.display_name} · {reasons[room.win_reason!]}</p>}
      <div className="grid grid-cols-2 gap-3">
        {[room.black, room.white].map((player, i) => player && <div className="omok-finalist" key={i} data-won={room.winner === i + 1}>
          {room.winner === i + 1 && <PixelCrown size={32} />}
          <PixelAvatar avatarId={player.avatar_id} size={62} />
          <strong>{player.display_name}{player.is_me && ' (나)'}</strong>
          <span>{i === 0 ? '흑돌' : '백돌'}{winner && (room.winner === i + 1 ? ' · 승' : ' · 패')}</span>
        </div>)}
      </div>
      <p>총 {room.move_count}수{mine && <b className="ml-3 text-xl text-mint">+{room.my_xp ?? 0} XP</b>}</p>
      {note && mine && <p className="text-sm text-muted">{note}</p>}
      <Link className="btn" to="/omok" replace>로비로 돌아가기</Link>
      <button className="btn secondary" onClick={again}>새 오목 방 바로 만들기</button>
      {room.winning_line && <button className="py-1 text-brand" onClick={close}>마지막 오목판 보기</button>}
    </div>
  </Dialog>
}

function Match({ room, refresh, teacher }: { room: LiveRoom; refresh: () => void; teacher: boolean }) {
  const { play } = useSound()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(() => window.matchMedia('(pointer: coarse), (max-width: 760px)').matches)
  const [pick, setPick] = useState<{ point: Point; move: number }>()
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<number>()
  const [problem, setProblem] = useState('')
  const [givingUp, setGivingUp] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [create, setCreate] = useState(false)
  const [expired, setExpired] = useState(false)
  const last = useRef(room)
  const submitting = useRef(false)
  const mine = myColor(room)
  const waiting = room.status === 'waiting'
  const finished = room.status === 'finished'
  const playing = room.status === 'playing' && !room.paused
  const myTurn = playing && mine === room.current_turn
  const canPlace = myTurn && !expired && !busy && sent !== room.move_count && !givingUp
  const preview = pick && pick.move === room.move_count && myTurn && !expired ? pick.point : null

  useEffect(() => {
    const previous = last.current
    last.current = room
    if (previous.move_count < room.move_count) {
      play('stonePlace')
      setProblem('')
      setPick(undefined)
    }
    if (previous.status !== 'finished' && finished) {
      setGivingUp(false)
      setProblem('')
      play(room.winner && mine ? room.winner === mine ? 'levelUp' : 'wrong' : 'menuConfirm')
    }
  }, [room, finished, mine, play])

  // Both devices can confirm an expired turn, so a disconnected opponent cannot
  // leave the game stuck. The server owns the deadline, grace period and winner.
  useEffect(() => {
    setExpired(false)
    if (!playing || !mine) return
    let alive = true
    let retry: number
    const ms = Math.max(0, room.deadline - performance.now())
    const local = window.setTimeout(() => setExpired(true), ms)
    async function claim() {
      try {
        await claimOmokTimeout(room.room_id)
      } catch (err) {
        if (alive) setProblem(errorText(err))
      }
      if (!alive) return
      refresh()
      retry = window.setTimeout(claim, 2500)
    }
    const timer = window.setTimeout(claim, Math.max(0, room.deadline + 1150 - performance.now()))
    return () => {
      alive = false
      window.clearTimeout(local)
      window.clearTimeout(timer)
      window.clearTimeout(retry)
    }
  }, [room.deadline, room.room_id, playing, mine, refresh])

  async function action(fn: () => Promise<void>) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setProblem('')
    try {
      await fn()
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      submitting.current = false
      setBusy(false)
      refresh()
    }
  }

  function place(point: Point) {
    if (!canPlace || performance.now() >= room.deadline) return
    void action(async () => {
      setPick(undefined)
      await placeOmokStone(room, point)
      setSent(room.move_count)
    })
  }
  function resign() {
    setGivingUp(false)
    void action(async () => {
      await resignOmokRoom(room.room_id, waiting)
      if (waiting) navigate('/omok', { replace: true })
    })
  }

  if (waiting) return <section className="panel omok-wait">
    <p className="pixel-caption">OMOK · 2 PLAYERS</p>
    <h1>{gradeName(room.allowed_grade_key)} · 오목 2인 대전</h1>
    <p>{ruleName(room.rule_mode)} · 한 수 {room.turn_time_sec}초 · {room.random_colors ? '흑백 랜덤' : '방장 선공'}</p>
    <div className="omok-pin"><small>방 PIN</small>{room.pin_code}</div>
    {room.black && <div className="omok-host">
      <PixelAvatar avatarId={room.black.avatar_id} size={64} />
      <strong>{room.black.display_name}</strong>
    </div>}
    <p className="text-mint" role="status">{room.allowed_grade_key ? '같은 학년 도전자 기다리는 중...' : '다른 선생님을 기다리는 중...'}</p>
    {problem && <p role="alert" className="error">{problem}</p>}
    <div className="flex flex-wrap justify-center gap-4">
      {mine ? <button className="btn secondary" disabled={busy} onClick={resign}>방 취소</button>
        : (!teacher || !room.allowed_grade_key) && <button className="btn" disabled={busy}
          onClick={() => action(async () => { await joinOmokRoom(room.pin_code); play('menuConfirm') })}>대국 참가</button>}
      <Link to="/omok" className="btn secondary">오목 로비</Link>
    </div>
  </section>

  const message = finished ? room.winner ? (room.winner === 1 ? '흑돌' : '백돌') + ' 승리!' : reasons[room.win_reason!]
    : room.paused ? '일시 정지' : expired ? '시간 확인 중…' : myTurn ? '내 차례' : mine ? '상대 차례'
    : room.current_turn === 1 ? '흑돌 차례' : '백돌 차례'
  return <>
    <div className="omok-matchhead">
      <Link to="/omok"><PixelOmok />오목 로비</Link>
      <h1>{ruleName(room.rule_mode)} · {room.turn_time_sec}초</h1>
      {playing && mine ? <button role="switch" className="omok-switch" aria-checked={confirm}
        onClick={() => { setPick(undefined); setConfirm(!confirm) }}>확인 후 착수 <b>{confirm ? 'ON' : 'OFF'}</b></button>
        : <span>{gradeName(room.allowed_grade_key)}</span>}
    </div>
    <div className="omok-arena">
      <Contender color={1} room={room} />
      <Contender color={2} room={room} />
      <div className="omok-stage">
        <div className="omok-message">
          <strong aria-live="polite">{message}</strong>
          <span>{room.move_count}수{room.last_move_x !== null && room.last_move_y !== null &&
            ' · 직전 ' + coordinate({ x: room.last_move_x, y: room.last_move_y })}</span>
        </div>
        <OmokBoard room={room} interactive={canPlace} preview={preview}
          select={point => confirm ? setPick({ point, move: room.move_count }) : place(point)} />
        {problem && <p className="error" role="alert">{problem}</p>}
        <div className="omok-controls">
          {finished ? <>
            <button className="btn" onClick={() => setDismissed(false)}>대국 결과</button>
            <Link className="btn secondary" to="/omok" replace>로비로 돌아가기</Link>
          </> : mine ? <>
            {myTurn && confirm ? <button className="btn" disabled={!preview || !canPlace}
              onClick={() => { if (preview) place(preview) }}>
              {preview ? coordinate(preview) + ' 착수 확정' : busy || sent === room.move_count ? '착수 중…' : '위치를 선택하세요'}
            </button> : <span>{myTurn ? '교차점을 누르면 바로 착수합니다.' : '상대의 수를 기다리고 있어요.'}</span>}
            <button className="btn secondary" disabled={busy} onClick={() => setGivingUp(true)}>기권하기</button>
          </> : <span>교사 관전 중</span>}
        </div>
      </div>
    </div>
    {givingUp && !finished && <Dialog title="기권할까요?" close={() => setGivingUp(false)}>
      <p>기권하면 상대가 승리합니다. 확인 중에도 시간은 흘러요.</p>
      {room.move_count < 10 && <p className="mt-3 text-gold">10수 미만 기권 시 경험치가 지급되지 않습니다</p>}
      <div className="mt-6 flex justify-end gap-3">
        <button className="btn secondary" onClick={() => setGivingUp(false)}>계속 두기</button>
        <button className="btn" onClick={resign}>기권 확정</button>
      </div>
    </Dialog>}
    {finished && !dismissed && <Result room={room} close={() => setDismissed(true)}
      again={() => { setDismissed(true); setCreate(true) }} />}
    {create && <CreateOmok initial={room} close={() => setCreate(false)} />}
  </>
}

export default function OmokMatch({ pin, teacher }: { pin: string; teacher: boolean }) {
  const { data, error, refresh } = useOmokRoom(pin)
  useEffect(() => { window.scrollTo(0, 0) }, [pin])
  if (data?.locked) return <Sealed />
  return <>
    {error && <div className="error flex flex-wrap justify-center gap-3" role="alert">
      {error}<button onClick={refresh}>다시 확인</button>
      <Link to="/omok">로비로 돌아가기</Link>
    </div>}
    {data ? <Match key={data.room_id} room={data} refresh={refresh} teacher={teacher} />
      : !error && <p role="status">대국을 불러오는 중…</p>}
  </>
}
