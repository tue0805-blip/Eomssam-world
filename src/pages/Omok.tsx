import { useState, type FormEvent } from 'react'
import { LockKeyhole, Plus } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useUser, useProfile } from '../lib/auth'
import { gradeName, joinOmokRoom, myColor, recordText } from '../lib/omokApi'
import { errorText } from '../lib/supabase'
import { useOmokLobby } from '../lib/useOmok'
import { useSound } from '../contexts/SoundContext'
import RoomPin from '../components/RoomPin'
import { PixelAvatar } from '../components/pixel/PixelAvatars'
import { PixelOmok } from '../components/pixel/PixelIcons'
import { OmokCards, CreateOmok, Sealed } from '../components/omok/LobbyParts'
import OmokMatch from '../components/omok/OmokMatch'
import type { Profile } from '../lib/student'

function Lobby({ profile }: { profile: Profile }) {
  const { data, error, refresh } = useOmokLobby()
  const [pin, setPin] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { play } = useSound()
  const navigate = useNavigate()
  const teacher = profile.role === 'teacher'

  async function join(code: string) {
    if (busy || !/^\d{6}$/.test(code)) return
    setBusy(true)
    setProblem('')
    try {
      const room = await joinOmokRoom(code)
      play('menuConfirm')
      navigate('/omok/' + room.pin_code)
    } catch (err) {
      setProblem(errorText(err))
      setBusy(false)
      refresh()
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void join(pin)
  }

  if (!data) return error ? <p className="error" role="alert">{error} <button onClick={refresh}>다시 확인</button></p>
    : <p role="status">오목 아레나를 불러오는 중…</p>
  if (!teacher && !data.omok_enabled) return <Sealed />
  const cap = data.omok_daily_xp_cap
  const xp = data.today_omok_xp
  const mine = data.rooms.find(room => myColor(room))
  return <>
    <section className="panel omok-hero">
      <div>
        <p className="pixel-caption"><PixelOmok size={30} /> OMOK ARENA</p>
        <h1><LockKeyhole aria-hidden />{teacher ? '교사 오목 아레나' : gradeName(data.grade_key) + ' 전용 오목 아레나'}</h1>
        <div className="flex flex-wrap items-center gap-2 font-pixel">
          <PixelAvatar avatarId={profile.avatar_id} size={36} />
          <strong>{profile.display_name || '선생님'}</strong>
          <b className="text-gold">{recordText(data)}</b>
        </div>
      </div>
      <div className="omok-xp">
        <div className="flex flex-wrap justify-between gap-2 font-pixel font-bold">
          오늘의 오목 XP <span className="text-mint">{xp}{cap > 0 && ' / ' + cap} XP</span>
        </div>
        {cap > 0 && <div className="hp-gauge my-2" role="progressbar" aria-label="오늘의 오목 XP"
          aria-valuenow={Math.min(cap, xp)} aria-valuemax={cap}>
          <div className="bg-mint" style={{ width: Math.min(100, xp / cap * 100) + '%' }} />
        </div>}
        <p>{teacher ? '교사끼리 테스트할 수 있어요. 전적과 XP는 반영되지 않아요.'
          : cap === 0 ? '지금은 XP를 지급하지 않는 친선 대국이에요.'
          : xp >= cap ? '오늘 오목 XP 한도 도달! 한국 시간 자정에 초기화돼요.'
          : '학습 게임보다 적은 XP를 받아요. 10수 이상 대국 시 승 20 · 무 10 · 패 5 XP'}</p>
      </div>
    </section>
    {teacher && <div className="flex flex-wrap justify-between gap-2 text-gold">
      학생 오목 {data.omok_enabled ? '허용 중' : '잠금 중'} · 전 학년 관리용 목록입니다.
      <Link className="underline" to="/teacher?tab=rooms">오목 게임 관리</Link>
    </div>}
    <div className="omok-actions">
      <button className="btn" disabled={busy} onClick={() => { play('menuMove'); setShow(true) }}>
        <Plus aria-hidden />오목 방 만들기
      </button>
      <form onSubmit={submit}>
        <RoomPin value={pin} onChange={setPin} />
        <button className="btn secondary" disabled={busy || pin.length !== 6}>PIN 입장</button>
      </form>
    </div>
    {mine && <Link className="omok-rejoin" to={'/omok/' + mine.pin_code}>
      {mine.status === 'waiting' ? '상대를 기다리는 중' : '참가 중인 대국'} · 방으로 돌아가기 〉
    </Link>}
    {(problem || error) && <p className="error" role="alert">{problem || error}</p>}
    <OmokCards rooms={data.rooms} busy={busy} teacher={teacher} refresh={refresh}
      onAction={room => myColor(room) ? navigate('/omok/' + room.pin_code) : join(room.pin_code)} />
    {show && <CreateOmok close={() => setShow(false)} />}
  </>
}

export default function Omok() {
  const { pin } = useParams()
  const user = useUser()
  const { profile, error, refresh } = useProfile()
  if (!user || user.is_anonymous) return <Navigate replace to="/" />
  if (!profile) return <main className="m-auto" role="status">{error
    ? <>{error} <button onClick={refresh}>다시 확인</button></> : '출입증 확인 중…'}</main>
  if (profile.role === 'student' && (profile.approval_status !== 'approved' || profile.must_change_password))
    return <Navigate replace to="/" />
  if (pin && !/^\d{6}$/.test(pin)) return <Navigate replace to="/omok" />
  return <main key={[profile.id, profile.role, profile.student_code, pin].join('-')}
    className={'omok-page' + (pin ? ' omok-match' : '')}>
    {pin ? <OmokMatch pin={pin} teacher={profile.role === 'teacher'} /> : <Lobby profile={profile} />}
  </main>
}
