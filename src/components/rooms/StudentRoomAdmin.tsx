import { useState } from 'react'
import { useSound } from '../../contexts/SoundContext'
import { useStudentRooms } from '../../lib/useStudentRooms'
import { closeStudentRoom, updateStudentRoomSettings, type StudentRoomCard, type StudentRoomSettings } from '../../lib/studentRoomsApi'
import { errorText } from '../../lib/supabase'
import RoomGrid from './RoomGrid'
import SoloSettingsPanel from '../solo/SoloSettingsPanel'
import OmokAdmin from '../omok/OmokAdmin'

const controls = [
  ['student_room_creation_enabled', '학생 방 개설 허용'],
  ['student_room_awards_xp', '학생 개설 방 XP 지급 허용'],
] as const

export default function StudentRoomAdmin() {
  const { data, error, refresh } = useStudentRooms()
  const { play } = useSound()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')

  async function run(action: () => Promise<void>, message: string) {
    setProblem('')
    setNotice('')
    setBusy(true)
    try {
      await action()
      play('menuConfirm')
      setNotice(message)
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  function toggle(key: keyof StudentRoomSettings) {
    if (data) void run(() => updateStudentRoomSettings({ ...data.settings, [key]: !data.settings[key] }), '설정을 저장했습니다.')
  }

  function close(room: StudentRoomCard) {
    if (window.confirm('“' + room.quiz_title + '” 방을 강제 종료할까요? 참가자에게 XP가 지급되지 않습니다.'))
      void run(() => closeStudentRoom(room.room_id), '학생 방을 종료했습니다.')
  }

  return <section className="grid min-w-0 gap-6">
    <div className="panel p-5 sm:p-7">
      <p className="pixel-caption">EXPLORER ARENA</p>
      <h1 className="mt-2 mb-4 text-2xl">자유 대전 방 관리</h1>
      {data && <div className="arena-controls">
        {controls.map(([key, label]) => <button type="button" role="switch" key={key}
          aria-checked={data.settings[key]} disabled={busy} onClick={() => toggle(key)}>
          {label}<strong>{data.settings[key] ? 'ON' : 'OFF'}</strong>
        </button>)}
      </div>}
      <p className="mt-4 text-sm leading-relaxed text-muted">개설을 꺼도 이미 열린 방은 계속 진행됩니다. XP는 게임 종료 시점에 지급이 켜져 있고 2명 이상이 참여한 경우에만 반영됩니다.</p>
      <p role="status" className="text-mint">{!data && !error ? '설정 확인 중…' : notice}</p>
      {(problem || error) && <p role="alert" className="error">{problem || error}</p>}
    </div>
    <SoloSettingsPanel />
    <RoomGrid manage rooms={data?.rooms} busy={busy} refresh={refresh} onAction={close} />
    <OmokAdmin />
  </section>
}
