import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useProfile, useUser } from '../lib/auth'
import { useSound } from '../contexts/SoundContext'
import { useSoloSettings } from '../lib/useSoloSettings'
import { getSoloSessionState, startSoloSession, type SoloMode, type SoloSnapshot } from '../lib/soloApi'
import type { Profile } from '../lib/student'
import { errorText } from '../lib/supabase'
import { PixelFlask } from '../components/pixel/PixelIcons'
import SoloLobby from '../components/solo/SoloLobby'
import SoloPlay from '../components/solo/SoloPlay'
import SoloResult from '../components/solo/SoloResult'
import './Solo.css'

function Adventure({ profile, cap }: { profile: Profile; cap: number }) {
  const { play } = useSound()
  const [params, setParams] = useSearchParams()
  const id = params.get('session')
  const [snapshot, setSnapshot] = useState<SoloSnapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const created = useRef<SoloSnapshot | undefined>(undefined)
  const revision = useRef(0)
  const open = (session: string) => setParams({ session }, { replace: true })

  useEffect(() => {
    const current = ++revision.current
    const cancel = () => { revision.current++ }
    setBusy(false)
    setError('')
    window.scrollTo(0, 0)
    const fresh = created.current
    created.current = undefined
    setSnapshot(undefined)
    if (!id) return cancel
    if (fresh?.session_state.session_id === id) {
      setSnapshot(fresh)
      return cancel
    }
    getSoloSessionState(id).then(data => {
      if (current === revision.current) setSnapshot(data)
    }).catch(err => {
      if (current === revision.current) setError(errorText(err))
    })
    return cancel
  }, [id, retry])

  async function start(quiz: string, mode: SoloMode, shuffle: boolean, source?: string) {
    if (busy) return
    const current = revision.current
    setBusy(true)
    setError('')
    try {
      const first = await startSoloSession(quiz, mode, shuffle, source)
      if (current !== revision.current) return
      created.current = first
      play('menuConfirm')
      open(first.session_state.session_id)
    } catch (err) {
      if (current === revision.current) {
        setBusy(false)
        setError(errorText(err))
      }
    }
  }

  function advance(next: SoloSnapshot) {
    if (next.session_state.session_id !== id) return
    if (next.summary?.is_record) play('levelUp')
    setSnapshot(next)
    window.scrollTo(0, 0)
  }

  if (!id) return <SoloLobby key={cap} profile={profile} start={start} open={open} busy={busy} problem={error} />
  if (!snapshot || snapshot.session_state.session_id !== id) {
    if (!error) return <p role="status">탐험 기록을 불러오는 중…</p>
    return <section className="panel grid justify-items-center gap-5 p-6">
      <p role="alert" className="error">{error}</p>
      <button className="btn" onClick={() => setRetry(n => n + 1)}>다시 확인</button>
      <Link className="btn secondary" replace to="/solo">퀴즈 목록으로</Link>
    </section>
  }
  if (snapshot.summary) return <SoloResult run={snapshot} start={start} busy={busy} problem={error} />
  return <SoloPlay key={id + ':' + snapshot.session_state.current_index} run={snapshot}
    profile={profile} advance={advance} reload={() => setRetry(n => n + 1)} />
}

function SoloPage({ profile }: { profile: Profile }) {
  const { settings, refresh, error } = useSoloSettings()
  const [params] = useSearchParams()
  const teacher = profile.role === 'teacher'
  if (!settings) return <main className="m-auto p-5 text-center" role="status">
    {error ? <><p className="error mb-4">{error}</p><button className="btn" onClick={refresh}>다시 확인</button></> : '실험실 확인 중…'}
  </main>
  if (!teacher && !settings.solo_mode_enabled) return <main className="panel m-auto grid w-[min(92%,520px)] justify-items-center gap-5 p-7 text-center">
    <PixelFlask size={80} />
    <h1 className="text-2xl text-gold">싱글플레이 봉인 중</h1>
    <p>선생님이 싱글플레이를 잠시 닫아 두었습니다. 다시 열리면 연습을 이어갈 수 있어요.</p>
    <Link className="btn" to="/profile">내 프로필로 돌아가기</Link>
  </main>
  return <main className={'solo-page' + (params.get('session') ? ' solo-run' : '')}>
    {teacher && <div className="solo-teacher">
      교사 테스트 모드 · XP 미지급{!settings.solo_mode_enabled && ' · 학생 이용 OFF'}
      <Link to="/teacher?tab=rooms">설정으로</Link>
    </div>}
    <Adventure profile={profile} cap={settings.solo_daily_xp_cap} />
  </main>
}

export default function Solo() {
  const user = useUser()
  const { profile, error } = useProfile()
  if (!user || user.is_anonymous) return <Navigate replace to="/" />
  if (!profile) return <p className="m-auto" role="status">{error || '출입증 확인 중…'}</p>
  if (profile.role !== 'teacher' && (profile.approval_status !== 'approved' || profile.must_change_password))
    return <Navigate replace to="/" />
  return <SoloPage key={user.id} profile={profile} />
}
