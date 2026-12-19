import { useState } from 'react'
import { Link } from 'react-router-dom'
import Dialog from '../Dialog'
import { PixelOmok } from '../pixel/PixelIcons'
import { useSound } from '../../contexts/SoundContext'
import { useOmokLobby } from '../../lib/useOmok'
import { teacherCloseOmokRoom, updateOmokSettings, type OmokCard } from '../../lib/omokApi'
import { errorText } from '../../lib/supabase'
import { OmokCards } from './LobbyParts'

export default function OmokAdmin() {
  const { data, error, refresh } = useOmokLobby()
  const { play } = useSound()
  const [selected, setSelected] = useState<OmokCard>()
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action: Promise<void>, message: string) {
    setBusy(true)
    setNotice('')
    setProblem('')
    try {
      await action
      play('menuConfirm')
      setNotice(message)
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setSelected(undefined)
      setBusy(false)
      refresh()
    }
  }
  return <section className="panel grid min-w-0 gap-4 p-5 sm:p-7">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-xl sm:text-2xl"><PixelOmok size={32} />오목 게임 관리</h2>
      <Link to="/omok" className="btn secondary">오목 테스트하기</Link>
    </div>
    {data ? <>
      <div className="arena-controls">
        <button role="switch" aria-checked={data.omok_enabled} disabled={busy}
          onClick={() => run(updateOmokSettings(!data.omok_enabled, data.omok_daily_xp_cap), '오목 이용 설정을 저장했습니다.')}>
          오목 게임 허용<strong>{data.omok_enabled ? 'ON' : 'OFF'}</strong>
        </button>
      </div>
      <p className="text-sm text-muted">OFF로 바꾸면 학생의 대국과 턴 시계가 멈추고, ON으로 바꾸면 남은 시간부터 이어집니다.</p>
      <fieldset disabled={busy} className="omok-limits">
        <legend>일일 오목 XP 상한</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[0, 40, 60, 100].map(n => <button key={n} aria-pressed={data.omok_daily_xp_cap === n}
            onClick={() => run(updateOmokSettings(data.omok_enabled,n), '일일 오목 XP 상한을 저장했습니다.')}>
            {n === 0 ? '지급 안 함(0)' : n === 60 ? '60 XP (추천)' : n + ' XP'}
          </button>)}
        </div>
      </fieldset>
      <p className="text-sm text-muted">10수 이상 진행 시 승 20 · 무 10 · 패 5 XP가 지급됩니다. 한국 시간 자정에 한도가 초기화됩니다.</p>
      {notice && <p className="text-mint" role="status">{notice}</p>}
      <OmokCards rooms={data.rooms} manage busy={busy} refresh={refresh} onAction={setSelected} />
    </> : !error && <p>오목 방 확인 중…</p>}
    {(error || problem) && <p className="error" role="alert">{error || problem} <button onClick={refresh}>다시 확인</button></p>}
    {selected && <Dialog title="오목 방 강제 종료" close={() => setSelected(undefined)}>
      <p>{selected.black?.display_name} {selected.white && '· ' + selected.white.display_name} 방을 종료할까요? 전적과 XP에 반영되지 않습니다.</p>
      <div className="mt-5 flex justify-end gap-3">
        <button disabled={busy} className="btn secondary" onClick={() => setSelected(undefined)}>취소</button>
        <button disabled={busy} className="btn" onClick={() => run(teacherCloseOmokRoom(selected.room_id), '오목 방을 종료했습니다.')}>강제 종료</button>
      </div>
    </Dialog>}
  </section>
}
