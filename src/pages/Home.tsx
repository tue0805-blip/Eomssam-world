import { useState, type FormEvent } from 'react'
import { ArrowRight, IdCard, UserRound, Zap } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import RoomPin from '../components/RoomPin'
import { joinRoom, login, useProfile, useUser } from '../lib/auth'
import { errorText } from '../lib/supabase'

function Hero() {
  return (
    <div className="hero">
      <h1>우리 반 실시간<br />
        <span>퀴즈 배틀!
          <svg className="underline-art" viewBox="0 0 346 32" fill="none" aria-hidden="true">
            <path d="M9 24Q146 -3 337 13" stroke="#ffd539" strokeWidth="15" strokeLinecap="round"/>
            <path d="M30 29Q172 6 320 19" stroke="#ffd539" strokeWidth="6" strokeLinecap="round"/>
          </svg>
        </span>
        <svg className="rays" viewBox="0 0 72 74" fill="none" aria-hidden="true">
          <path d="M8 32 19 6M26 44 57 22M34 60 63 64" stroke="currentColor" strokeWidth="7" strokeLinecap="round"/>
        </svg>
      </h1>
      <img className="mascot" src="/star.svg" alt="" />
    </div>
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
    <main className="landing">
      <Hero />
      <section className="panel join-panel">
        <h2>교사로 로그인했어요</h2>
        <button className="btn mt-8 w-full" onClick={() => navigate('/teacher')}>교사 대시보드 <ArrowRight /></button>
      </section>
    </main>
  )

  return (
    <main className="landing">
      <Hero />
      <section className="panel join-panel">
        <h2>퀴즈 참여하기</h2>
        {signedIn ? (
          <p className="my-6 font-bold text-center">학생 계정으로 로그인했어요.</p>
        ) : (
          <div className="modes" role="group" aria-label="참여 방식">
            <button aria-pressed={!student} disabled={busy} onClick={() => { setStudent(false); setError('') }}>
              <Zap size={19} fill="currentColor"/>빠른 입장
            </button>
            <button aria-pressed={student} disabled={busy} onClick={() => { setStudent(true); setError('') }}>
              <IdCard size={21}/>학번 로그인
            </button>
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
                <UserRound size={21} strokeWidth={2.1}/>
                <input className="field" name="nickname" value={nickname} onChange={e => setNickname(e.target.value)}
                  required maxLength={16} placeholder="닉네임을 입력하세요" autoComplete="nickname" />
              </span>
            </label>
          ))}
          <RoomPin value={pin} onChange={setPin} />
          {error && <p role="alert" className="error">{error}</p>}
          <button disabled={busy} className="btn join-btn">{busy ? '입장 중…' : '입장하기'}<ArrowRight strokeWidth={2.5} /></button>
        </form>
      </section>
    </main>
  )
}
