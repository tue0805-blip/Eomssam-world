import { RefreshCw, Users } from 'lucide-react'
import { PixelPlanet } from '../pixel/PixelIcons'
import { GradeBadge, Member, ModeBadge } from './RoomBadges'
import type { StudentRoomCard } from '../../lib/studentRoomsApi'

type Props = {
  rooms?: StudentRoomCard[]
  refresh: () => void
  manage?: boolean
  busy: boolean
  onAction: (room: StudentRoomCard) => void
}

export default function RoomGrid({ rooms, refresh, manage, busy, onAction }: Props) {
  return <section className="arena-list">
    <div className="arena-list-heading">
      <h2>{manage ? '전체 학년' : '우리 학년'} 대전 방 <strong>{rooms?.length ?? '…'}</strong></h2>
      <button onClick={refresh}><RefreshCw size={16} />새로고침</button>
    </div>
    {rooms && (rooms.length === 0 ? <div className="arena-empty">
      <PixelPlanet size={68} />
      <p>{manage ? '현재 열린 학생 방이 없습니다.' : '아직 우리 학년에 열린 방이 없어요.'}</p>
    </div> : <div className="arena-grid">
      {rooms.map(room => {
        const members = room.participants
        const joined = room.is_joined || room.is_host
        const playing = room.status === 'playing'
        const full = members.length >= room.max_players
        const label = manage ? '강제 종료' : joined ? '방으로 돌아가기' : playing ? '게임 진행 중' : full ? '정원 마감' : '참가하기'
        return <article className="panel arena-card" key={room.room_id} data-mode={room.game_mode}>
          <div className="flex flex-wrap items-center gap-2">
            {manage && <GradeBadge gradeKey={room.allowed_grade_key} />}
            <ModeBadge room={room} />
            <span className={'arena-state ' + (playing ? 'text-gold' : 'text-mint')}>{playing ? '진행 중' : '대기 중'}</span>
          </div>
          <h3>{room.quiz_title}</h3>
          <div className="flex items-center justify-between font-bold text-muted">
            <span>{room.question_count}문항{room.shuffle_choices && ' · 선지 랜덤'}</span>
            <span className="flex items-center gap-2"><Users size={17} />{members.length}/{room.max_players}명</span>
          </div>
          <ul aria-label="참가자 명단" className="arena-members">
            {members.slice(0, manage ? members.length : 8).map(m => <li key={m.player_id}><Member member={m} /></li>)}
            {!manage && members.length > 8 && <li className="self-center text-muted">+{members.length - 8}명</li>}
          </ul>
          <button className={'btn ' + (manage ? 'secondary arena-danger' : joined ? 'secondary' : '')}
            disabled={busy || (!manage && !joined && (playing || full))} onClick={() => onAction(room)}>{label}</button>
        </article>
      })}
    </div>)}
  </section>
}
