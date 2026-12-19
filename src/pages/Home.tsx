import { useState, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import RoomPin from '../components/RoomPin'
import { useSound } from '../contexts/SoundContext'
import { StudentLogin, StudentPass, StudentRecords, StudentRegistration } from '../components/StudentAccess'
import { joinRoom, useProfile, useUser } from '../lib/auth'
import { errorText } from '../lib/supabase'
import { Credits, TitleScreen } from '../components/pixel/TitleScreen'
import { PixelAtom, PixelBolt, PixelCap, PixelExplorer, PixelFlask, PixelHeart, PixelOmok } from '../components/pixel/PixelIcons'

function EntryScreen({ children }: { children: ReactNode }) {
  const { play } = useSound()
  return (
    <>
      <main className="landing">
        <TitleScreen />
        <section className="pixel-panel join-panel" onSubmitCapture={() => play('menuConfirm')}>{children}</section>
      </main>
      <Credits />
    </>
  )
}

export default function Home() {
  const { play } = useSound()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const user = useUser()
  const { profile, error: profileError, refresh, loading } = useProfile()
  const [student, setStudent] = useState(false)
  const [registering, setRegistering] = useState(false)
  const [records, setRecords] = useState(false)
  const [nickname, setNickname] = useState('')
  const [pin, setPin] = useState(() => params.get('pin')?.match(/^\d{6}$/)?.[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = user && !user.is_anonymous

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const commands = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, a'))
    const current = commands.indexOf(event.target as HTMLElement)
    if (current < 0 || event.altKey || event.metaKey || event.ctrlKey) return
    const columns = commands.filter(item => item.offsetTop === commands[0].offsetTop).length
    const step = columns < commands.length ? columns : 1
    const shift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -step, ArrowDown: step }[event.key]
    if (!shift) return
    event.preventDefault()
    commands[(current + shift + commands.length) % commands.length].focus()
    play('menuMove')
  }

  const hover = (event: PointerEvent) => { if (event.pointerType !== 'touch') play('menuMove') }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await joinRoom(pin, nickname)
      navigate('/play/' + pin)
    } catch (err) {
      setError(errorText(err))
      if (signedIn) refresh()
    } finally {
      setBusy(false)
    }
  }

  if (signedIn && !profile) return profileError ? (
    <EntryScreen>
      <p role="alert" className="error">{profileError}</p>
      <button className="btn mt-4 w-full" onClick={refresh}>상태 새로고침</button>
    </EntryScreen>
  ) : <p className="m-auto" role="status">계정 확인 중…</p>
  if (profile?.role === 'teacher') return (
    <EntryScreen>
      <PixelCap className="mx-auto mb-3" size={60} />
      <h2 className="text-center text-2xl">교사로 로그인했어요</h2>
      <button className="btn mt-8 w-full" onClick={() => { play('menuConfirm'); navigate('/teacher') }}>교사 대시보드 <ArrowRight /></button>
      <Link className="btn secondary mt-4 w-full" to="/solo"><PixelAtom />싱글플레이 (혼자 연습)</Link>
      <Link className="btn secondary mt-4 w-full" to="/omok" onClick={() => play('menuConfirm')}><PixelOmok />오목 대전 (2인)</Link>
    </EntryScreen>
  )
  if (profile && profile.approval_status !== 'approved') return (
    <EntryScreen><StudentPass profile={profile} refresh={refresh} loading={loading} error={profileError} /></EntryScreen>
  )

  return (
    <>
      <EntryScreen>
        <h2 className="sr-only">과학 탐험 퀴즈 월드 입장</h2>
        {profile ? (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b-2 pb-4">
            <p className="flex min-w-0 items-center gap-2 font-pixel font-bold text-mint wrap-anywhere">
              <PixelExplorer size={32} />{profile.display_name || '탐험가'}님, 환영해요!
            </p>
            {signedIn && <Link className="flex items-center gap-1 font-pixel font-bold text-gold" to="/rooms">
              <PixelBolt size={22} />자유 대전 (방 만들기)
            </Link>}
            {profile.student_code && <button className="text-sm text-brand underline underline-offset-4" onClick={() => setRecords(true)}>내 누적 기록</button>}
            {signedIn && <Link className="btn secondary w-full" to="/solo" onClick={() => play('menuConfirm')}>
              <PixelAtom />싱글플레이 (혼자 연습)
            </Link>}
            {signedIn && <Link className="btn secondary w-full" to="/omok" onClick={() => play('menuConfirm')}>
              <PixelOmok />오목 대전 (2인)
            </Link>}
          </div>
        ) : (
          <div className="modes" role="group" aria-label="참여 방식" onKeyDown={moveFocus}
            onClick={event => { if ((event.target as Element).closest('button:enabled, a')) play('menuConfirm') }}>
            <button onPointerEnter={hover} aria-pressed={!student} disabled={busy} onClick={() => { setStudent(false); setError('') }}>
              <PixelBolt /><span>방 코드로 입장<small>JOIN QUEST</small></span>
            </button>
            <button onPointerEnter={hover} aria-pressed={student} disabled={busy} onClick={() => { setStudent(true); setError('') }}>
              <PixelExplorer /><span>학생 로그인<small>STUDENT LOGIN</small></span>
            </button>
            <button onPointerEnter={hover} aria-haspopup="dialog" disabled={busy} onClick={() => { setRegistering(true); setError('') }}>
              <PixelHeart /><span>학생 회원가입<small>NEW EXPLORER</small></span>
            </button>
            <Link to={{ search: new URLSearchParams({ ...Object.fromEntries(params), teacher: '1' }).toString() }}
              replace aria-haspopup="dialog" onPointerEnter={hover}>
              <PixelCap /><span>교사 모드<small>LAB MASTER</small></span>
            </Link>
          </div>
        )}
        {!signedIn && student ? <StudentLogin /> : (
          <form onSubmit={submit}>
            {!signedIn && (
              <label className="block">닉네임
                <span className="name-field">
                  <PixelExplorer size={26} />
                  <input className="field" name="nickname" value={nickname} onChange={e => setNickname(e.target.value)}
                    required maxLength={16} placeholder="닉네임을 입력하세요" autoComplete="nickname" />
                </span>
              </label>
            )}
            <RoomPin value={pin} onChange={setPin} />
            {error && <p role="alert" className="error">{error}</p>}
            <button disabled={busy} className="pixel-btn join-btn">
              <PixelFlask size={30} />{busy ? '입장 중…' : '입장하기'}<ArrowRight strokeWidth={2.5} />
            </button>
          </form>
        )}
      </EntryScreen>
      {!signedIn && registering && <StudentRegistration close={() => setRegistering(false)} />}
      {profile && records && <StudentRecords key={profile.id} close={() => setRecords(false)} />}
    </>
  )
}
