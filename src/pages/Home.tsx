import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import RoomPin from '../components/RoomPin'
import { joinRoom, login, useProfile, useUser } from '../lib/auth'
import { errorText } from '../lib/supabase'
import { Credits, TitleScreen } from '../components/pixel/TitleScreen'
import { PixelBolt, PixelCap, PixelExplorer, PixelFlask } from '../components/pixel/PixelIcons'

function EntryScreen({ children }: { children: ReactNode }) {
  return (
    <>
      <main className="landing">
        <TitleScreen />
        <section className="pixel-panel join-panel">{children}</section>
      </main>
      <Credits />
    </>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const user = useUser()
  const profile = useProfile()
  const [student, setStudent] = useState(false)
  const [nickname, setNickname] = useState('')
  const [pin, setPin] = useState(() => params.get('pin')?.match(/^\d{6}$/)?.[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const signedIn = user && !user.is_anonymous

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const code = String(form.get('code') ?? '').trim()
    setError('')
    setBusy(true)
    try {
      if (student && !signedIn) await login('student', code, String(form.get('password')))
      await joinRoom(pin, nickname)
      navigate('/play/' + pin)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (signedIn && !profile) return <p className="m-auto" role="status">계정 확인 중…</p>
  if (profile?.role === 'error') return <p className="m-auto error" role="alert">{profile.message}</p>
  if (profile?.role === 'teacher') return (
    <EntryScreen>
      <PixelCap className="mx-auto mb-3" size={60} />
      <h2 className="text-center text-2xl">교사로 로그인했어요</h2>
      <button className="btn mt-8 w-full" onClick={() => navigate('/teacher')}>교사 대시보드 <ArrowRight /></button>
    </EntryScreen>
  )

  return (
    <EntryScreen>
      <h2 className="sr-only">과학 탐험 퀴즈 월드 입장</h2>
      {signedIn ? (
        <p className="my-6 font-bold text-center">학생 계정으로 로그인했어요.</p>
      ) : (
        <div className="modes" role="group" aria-label="참여 방식">
          <button aria-pressed={!student} disabled={busy} onClick={() => { setStudent(false); setError('') }}>
            <PixelBolt /><span>방 코드로 입장<small>JOIN QUEST</small></span>
          </button>
          <button aria-pressed={student} disabled={busy} onClick={() => { setStudent(true); setError('') }}>
            <PixelExplorer /><span>학생 로그인<small>STUDENT LOGIN</small></span>
          </button>
          <Link to={{ search: new URLSearchParams({ ...Object.fromEntries(params), teacher: '1' }).toString() }}
            replace aria-haspopup="dialog">
            <PixelCap /><span>교사 모드<small>LAB MASTER</small></span>
          </Link>
        </div>
      )}
      <form onSubmit={submit}>
        {!signedIn && (student ? (
          <div className="grid grid-cols-[1.15fr_1fr] gap-3">
            <label>학번
              <input name="code" className="field" placeholder="학번 입력" pattern="[A-Za-z0-9]{1,16}" title="영문 또는 숫자 1~16자리" autoComplete="username" maxLength={16} required />
            </label>
            <label>개인 PIN
              <input name="password" type="password" className="field" placeholder="숫자 4자리" inputMode="numeric" pattern="[0-9]{4}" title="숫자 4자리를 입력하세요" autoComplete="current-password" maxLength={4} required />
            </label>
          </div>
        ) : (
          <label className="block">닉네임
            <span className="name-field">
              <PixelExplorer size={26} />
              <input className="field" name="nickname" value={nickname} onChange={e => setNickname(e.target.value)}
                required maxLength={16} placeholder="닉네임을 입력하세요" autoComplete="nickname" />
            </span>
          </label>
        ))}
        <RoomPin value={pin} onChange={setPin} />
        {error && <p role="alert" className="error">{error}</p>}
        <button disabled={busy} className="pixel-btn join-btn">
          <PixelFlask size={30} />{busy ? '입장 중…' : '입장하기'}<ArrowRight strokeWidth={2.5} />
        </button>
      </form>
    </EntryScreen>
  )
}
