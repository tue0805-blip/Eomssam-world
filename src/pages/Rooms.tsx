import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import RoomPin from '../components/RoomPin'
import { PixelAvatar } from '../components/pixel/PixelAvatars'
import { PixelBolt } from '../components/pixel/PixelIcons'
import { GradeBadge } from '../components/rooms/RoomBadges'
import CreateRoomDialog from '../components/rooms/CreateRoomDialog'
import RoomGrid from '../components/rooms/RoomGrid'
import { useSound } from '../contexts/SoundContext'
import { useProfile, useUser } from '../lib/auth'
import { joinGameRoom } from '../lib/studentRoomsApi'
import { useStudentRooms } from '../lib/useStudentRooms'
import { errorText } from '../lib/supabase'
import type { Profile } from '../lib/student'

function Lounge({ profile }: { profile: Profile }) {
  const { data, error, refresh } = useStudentRooms()
  const { play } = useSound()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [pin, setPin] = useState('')
  const gradeKey = profile.student_code?.match(/^\d{7}$/)?.[0].slice(0, 3) ?? profile.class_name?.split(' ')[0] ?? ''
  const enabled = data?.settings.student_room_creation_enabled
  useEffect(() => { window.scrollTo(0, 0) }, [])

  async function join(code: string) {
    if (busy) return
    setProblem('')
    setBusy(true)
    try {
      await joinGameRoom(code, profile.display_name)
      play('menuConfirm')
      navigate('/play/' + code)
    } catch (err) {
      setBusy(false)
      setProblem(errorText(err))
      refresh()
    }
  }

  return <main className="arena-page">
    <section className="panel arena-hero">
      <div>
        <p className="pixel-caption">EXPLORER ARENA</p>
        <h1>자유 대전 라운지</h1>
        <GradeBadge gradeKey={gradeKey} />
        <p className="mt-2 text-muted">같은 학년 친구의 방만 표시됩니다.</p>
      </div>
      <div className="arena-duel" aria-hidden="true">
        <PixelAvatar avatarId={profile.avatar_id} size={84} />
        <PixelBolt size={40} />
        <PixelAvatar avatarId="robot" size={84} />
      </div>
      <button className="btn" disabled={!enabled || busy} onClick={() => {
        setProblem(''); setCreating(true); play('menuMove')
      }}><Plus size={22} />새 방 만들기</button>
    </section>
    {enabled === false && <p role="status" className="text-center font-bold text-gold">현재 선생님이 자유 방 개설을 잠시 닫아 두었습니다.</p>}
    <form className="arena-pin" onSubmit={e => { e.preventDefault(); void join(pin) }}>
      <RoomPin value={pin} onChange={setPin} />
      <button className="btn secondary" disabled={pin.length !== 6 || busy}>PIN으로 입장</button>
    </form>
    {!data && !error && <p role="status">대전 방을 찾는 중…</p>}
    {(error || problem) && <p className="error" role="alert">{problem || error}</p>}
    <RoomGrid rooms={data?.rooms} busy={busy} refresh={refresh} onAction={room => join(room.pin_code)} />
    {creating && enabled && <CreateRoomDialog close={() => setCreating(false)} refresh={refresh} />}
  </main>
}

export default function Rooms() {
  const user = useUser()
  const { profile, error } = useProfile()
  if (!user || user.is_anonymous) return <Navigate replace to="/" />
  if (!profile && !error) return <p className="m-auto">출입증 확인 중…</p>
  if (profile?.role !== 'student' || profile.approval_status !== 'approved' || profile.must_change_password)
    return <Navigate replace to="/" />
  return <Lounge key={user.id} profile={profile} />
}
