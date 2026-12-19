import { LockKeyhole } from 'lucide-react'
import { PixelAtom, PixelBolt, PixelChestClosed, PixelCrown } from '../pixel/PixelIcons'
import { PixelAvatar } from '../pixel/PixelAvatars'
import type { StudentRoomMember } from '../../lib/studentRoomsApi'
import type { Room } from '../../lib/useRoom'
import './rooms.css'

export const modes = {
  classic: { name: '클래식 퀴즈', icon: PixelAtom },
  gold_quest: { name: '골드 퀘스트', icon: PixelChestClosed },
  battle_royale: { name: '배틀로얄', icon: PixelBolt },
}

export function GradeBadge({ gradeKey }: { gradeKey: string }) {
  const grade = /^\d{3}$/.test(gradeKey) ? gradeKey[2] + '학년' : gradeKey
  return <span className="arena-grade"><LockKeyhole size={15} />{grade || '같은 학년'} 전용</span>
}

export function ModeBadge({ room }: { room: Pick<Room, 'game_mode' | 'duration_sec' | 'starting_energy'> }) {
  const { icon: Icon, name } = modes[room.game_mode]
  return <span className="arena-mode" data-mode={room.game_mode}>
    <Icon size={24} />{name}
    {room.game_mode === 'gold_quest' && ' · ' + room.duration_sec / 60 + '분'}
    {room.game_mode === 'battle_royale' && ' · 에너지 ' + room.starting_energy + '칸'}
  </span>
}

export function Member({ member, large }: { member: StudentRoomMember; large?: boolean }) {
  return <span className="arena-member" data-mine={member.is_me}>
    <PixelAvatar avatarId={member.avatar_id} size={large ? 44 : 27} />
    <span>{member.class_name && <small>{member.class_name}</small>}{member.display_name}</span>
    {member.is_host && <span aria-label="방장" title="방장"><PixelCrown size={21} /></span>}
    {member.is_me && <b>ME</b>}
  </span>
}
