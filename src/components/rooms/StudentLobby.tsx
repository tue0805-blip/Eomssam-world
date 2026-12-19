import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSound } from '../../contexts/SoundContext'
import { startStudentRoom, kickStudentRoomPlayer, closeStudentRoom } from '../../lib/studentRoomsApi'
import { errorText } from '../../lib/supabase'
import type { Player, Room } from '../../lib/useRoom'
import { GradeBadge, Member, ModeBadge } from './RoomBadges'

type LobbyProps = {
  room: Room
  userId: string
  players: Player[]
  title: string
  refresh: () => void
}

export default function StudentLobby({ room, userId, players, title, refresh }: LobbyProps) {
  const navigate = useNavigate()
  const { play } = useSound()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const host = room.host_id === userId
  const needOpponent = room.game_mode === 'battle_royale' && players.length < 2

  async function perform(action: 'start' | 'kick' | 'close', member?: Player) {
    if (busy) return
    if (action === 'close' && !window.confirm('이 방을 닫고 라운지로 돌아갈까요?')) return
    if (member && !window.confirm(member.nickname + '님을 이 방에서 내보낼까요?')) return
    setError('')
    setBusy(true)
    try {
      if (action === 'close') {
        await closeStudentRoom(room.id)
        navigate('/rooms', { replace: true, state: { closedRoom: room.id } })
        return
      }
      if (member) await kickStudentRoomPlayer(room.id, member.player_id)
      else await startStudentRoom(room)
      play('menuConfirm')
    } catch (err) {
      setError(errorText(err))
    } finally {
      refresh()
      setBusy(false)
    }
  }

  return <section className="panel arena-lobby">
    <div className="flex flex-wrap justify-center gap-3">
      <GradeBadge gradeKey={room.allowed_grade_key ?? ''} />
      <ModeBadge room={room} />
    </div>
    <h1>{title}</h1>
    <div className="arena-code">PIN <strong>{room.pin}</strong></div>
    <h2>참가자 <span aria-live="polite">{players.length}/{room.max_players}명</span></h2>
    <ul>
      {players.map(p => <li key={p.player_id}>
        <Member large member={{ player_id: p.player_id, display_name: p.nickname, avatar_id: p.avatar_id,
          is_host: room.host_id === p.player_id, is_me: userId === p.player_id }} />
        {host && userId !== p.player_id && <button disabled={busy} className="p-2 text-sm text-alert"
          onClick={() => perform('kick', p)}>강퇴</button>}
      </li>)}
    </ul>
    {error && <p role="alert" className="error">{error}</p>}
    {host ? <>
      <p className={needOpponent ? 'text-gold' : 'text-muted'}>
        {needOpponent ? '배틀로얄은 2명 이상 필요합니다' : '자동 진행을 위해 게임이 끝날 때까지 이 창을 열어 두세요.'}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button className="btn secondary arena-danger" disabled={busy} onClick={() => perform('close')}>방 닫기</button>
        <button className="btn" disabled={busy || needOpponent || !players.length} onClick={() => perform('start')}>▶ 게임 시작</button>
      </div>
    </> : <p className="text-mint">방장이 게임을 시작하면 자동으로 이동합니다.</p>}
  </section>
}

export function RoomExit({ room, xp }: { room: Room; xp?: number | null }) {
  return room.host_type === 'student' ? <div className="grid justify-items-center gap-4 text-center">
    {xp === 0 && <p className="bg-gold/15 px-3 py-2 font-pixel font-bold text-gold">자유 대전 연습 모드 (XP 미반영)</p>}
    <Link className="btn" to="/rooms">자유 대전 라운지로 돌아가기</Link>
  </div> : <Link className="btn justify-self-center" to="/">홈으로</Link>
}
