import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, LogOut, RefreshCw } from 'lucide-react'
import { login, registerStudent, signOut } from '../lib/auth'
import { cleanName, studentInfo, validName, type Profile } from '../lib/student'
import { errorText, getClient } from '../lib/supabase'
import Dialog from './Dialog'
import { PixelCoin, PixelExplorer, PixelFlask, PixelHeart } from './pixel/PixelIcons'

export function PasswordField({ label, name, value, setValue, signup = false, legacy = false }: {
  label: string; name: string; value: string; setValue: (value: string) => void; signup?: boolean; legacy?: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <div className="min-w-0">
      <label htmlFor={name}>{label}</label>
      <div className="relative mt-1">
        <input className="field" id={name} name={name} type={show ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} style={{ paddingRight: 52 }}
          value={value} onChange={e => setValue(e.target.value)} placeholder={legacy ? '기존 PIN 4자리 또는 비밀번호' : name === 'confirmation' ? '한 번 더 입력' : '6자 이상'}
          minLength={legacy ? 4 : 6} pattern={legacy ? '[0-9]{4}|.{6,}' : undefined} autoComplete={signup ? 'new-password' : 'current-password'} required />
        <button className="absolute inset-y-0 right-0 grid w-12 place-items-center text-brand" type="button"
          aria-label={label + (show ? ' 숨기기' : ' 보기')} onClick={() => setShow(!show)}>
          {show ? <EyeOff size={21} /> : <Eye size={21} />}
        </button>
      </div>
    </div>
  )
}

function StudentNumber({ code, change }: { code: string; change: (code: string) => void }) {
  return (
    <label className="block">학번 (7자리)
      <input className="field mt-1" required name="code" autoComplete="username" value={code}
        onChange={e => change(e.target.value)} inputMode="numeric" placeholder="예) 2610201"
        pattern="[0-9]{7}" title="학번은 숫자 7자리로 입력해 주세요." aria-invalid={!!code && !studentInfo(code)} />
    </label>
  )
}

function Notice({ message }: { message: string }) {
  return <p className="error flex items-center gap-2 border-2 border-crimson/60 bg-crimson/10 px-3 py-2" role="alert">
    <PixelHeart size={22} />{message}
  </p>
}

export function StudentRegistration({ close }: { close: () => void }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const info = studentInfo(code)
  const short = Array.from(password).length < 6
  const valid = !!info && validName(name) && !short && password === confirmation && agreed
  const passwordError = password && short ? '비밀번호는 6자 이상이어야 해요.'
    : confirmation && password !== confirmation ? '비밀번호가 일치하지 않아요.' : ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      await registerStudent(code, name, password, agreed)
      close()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="신규 탐험가 등록" close={() => { if (!busy) close() }}>
      <form className="student-registration grid gap-4" onSubmit={submit} onChange={() => setError('')}>
        <div className="flex items-center gap-3 border-b-2 border-line pb-3 text-sm font-bold">
          <PixelExplorer size={38} />
          <div><p className="pixel-caption">NEW EXPLORER</p>가입 후 선생님이 승인하면 게임에 참여할 수 있어요.</div>
        </div>
        <div>
          <StudentNumber code={code} change={setCode} />
          <div aria-live="polite" className="mt-1 text-sm font-semibold">
            {info ? <p className="text-mint">확인: {info.description}</p>
              : code ? <Notice message="학번은 숫자 7자리로 입력해 주세요." />
              : <p className="text-muted">연도 2자리 · 학년 1자리 · 반 2자리 · 번호 2자리</p>}
          </div>
        </div>
        <div>
          <div className="grid gap-3 sm:grid-cols-2">
            <PasswordField name="password" label="비밀번호" value={password} setValue={setPassword} signup />
            <PasswordField name="confirmation" label="비밀번호 확인" value={confirmation} setValue={setConfirmation} signup />
          </div>
          <div className="mt-1 empty:hidden" aria-live="polite">
            {passwordError ? <Notice message={passwordError} /> : confirmation && <p className="text-mint">비밀번호가 일치합니다.</p>}
          </div>
        </div>
        <div>
          <label>본인 실명을 입력해 주세요 (게임 닉네임으로 사용)
            <input className="field mt-1" name="displayName" autoComplete="name" value={name} required
              placeholder="이름 2~10자" onChange={e => setName(e.target.value)} />
          </label>
          {name && !validName(name) ? <Notice message="이름은 공백을 빼고 2~10자로 입력해 주세요." />
            : name !== cleanName(name) && <p className="text-mint">등록할 이름 · {cleanName(name)}</p>}
        </div>
        <section className="consent-box">
          <h3 className="mb-2 flex items-center gap-2 font-pixel font-bold text-brand">
            <PixelFlask size={24} />개인정보 수집 및 이용 안내
          </h3>
          <dl className="grid gap-x-3 gap-y-1 text-sm leading-relaxed text-muted sm:grid-cols-[auto_1fr]">
            <dt>수집 항목</dt><dd>학번(연도·학년·반·번호), 본인 이름(게임 닉네임)</dd>
            <dt>수집 목적</dt><dd>Eomssam-world 과학 수업 퀴즈 본인 확인, 학급별 점수 및 리더보드 기록 관리</dd>
            <dt>보유 및 이용 기간</dt><dd>해당 학년도 수업 종료 시 또는 삭제 요청 시 즉시 파기</dd>
            <dt>동의 거부 권리</dt><dd>수집·이용에 동의하지 않을 수 있으며, 미동의 시 학생 계정 가입 및 기록 저장 기능을 이용할 수 없음</dd>
          </dl>
          <label className="mt-3 flex cursor-pointer items-start gap-3 border-t border-line pt-3 text-sm">
            <input className="mt-0.5 size-5 shrink-0" required type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
            <span><span className="text-gold">[필수]</span> 위 학번 및 본인 이름 수집·이용 안내를 확인했으며 동의합니다.</span>
          </label>
        </section>
        {error && <Notice message={error} />}
        <button className="btn" disabled={busy || !valid}>{busy ? '등록 중…' : '학생 회원가입'} <ArrowRight /></button>
      </form>
    </Dialog>
  )
}

export function StudentLogin() {
  const [legacy, setLegacy] = useState(false)
  const [correctedPin, setCorrectedPin] = useState(false)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login('student', code, password, !legacy ? 'password' : correctedPin ? 'corrected_pin' : 'legacy')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      {legacy ? <>
        <label>학번
          <input className="field" name="code" value={code} onChange={e => { setCode(e.target.value); setCorrectedPin(false) }}
            autoComplete="username" required pattern="[A-Za-z0-9]{1,16}" maxLength={16} placeholder="학교에서 받은 학번" />
        </label>
        <PasswordField name="password" label="개인 PIN 또는 비밀번호" value={password} setValue={setPassword} legacy />
        {studentInfo(code) && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-5 accent-mint" checked={correctedPin}
            onChange={e => setCorrectedPin(e.target.checked)} />
          선생님이 학번을 수정했어요
        </label>}
        <p className="text-sm text-muted">비번을 초기화했다면 이곳에 임시 비밀번호나 새 비밀번호를 입력하세요.</p>
      </> : <>
        <StudentNumber code={code} change={setCode} />
        <PasswordField label="비밀번호" name="password" value={password} setValue={setPassword} />
      </>}
      {error && <Notice message={error} />}
      <button className="pixel-btn join-btn" disabled={busy}><PixelExplorer size={28} />{busy ? '확인 중…' : '로그인'} <ArrowRight /></button>
      <button type="button" className="text-sm text-muted underline underline-offset-4 hover:text-brand" disabled={busy}
        onClick={() => { setLegacy(!legacy); setCorrectedPin(false); setCode(''); setPassword(''); setError('') }}>
        {legacy ? '학번 7자리와 비밀번호로 로그인' : '기존 개인 PIN 4자리로 로그인'}
      </button>
    </form>
  )
}

export function StudentPass({ profile, loading, refresh, error }: {
  profile: Profile; loading?: boolean; refresh: () => void; error?: string
}) {
  const rejected = profile.approval_status === 'rejected'
  const [logoutError, setLogoutError] = useState('')
  return (
    <div className="grid gap-5 text-center" aria-live="polite">
      <div>
        <PixelExplorer className="mx-auto mb-3" size={56} />
        <h2 className={'text-xl sm:text-2xl ' + (rejected ? 'text-alert' : 'text-gold')}>
          {rejected ? '가입 승인이 보류되었습니다' : '연구실 출입증 심사 대기 중...'}
        </h2>
      </div>
      <div className="border-2 bg-well p-4">
        <strong className="font-pixel text-xl wrap-anywhere">{profile.display_name || '기존 탐험가'}</strong>
        <p className="mt-2 font-semibold text-muted">{[profile.class_name, profile.student_code].filter(Boolean).join(' · ')}</p>
        {profile.privacy_agreed_at && <p className="mt-2 inline-block bg-mint/10 px-3 py-1 font-bold text-mint">✓ 개인정보 동의 완료</p>}
      </div>
      {rejected ? <>
        <p className="border-l-4 border-crimson bg-crimson/10 p-3 text-left whitespace-pre-wrap wrap-anywhere">
          <b className="block text-alert">거절 사유</b><span>{profile.rejection_reason || '별도로 남긴 사유가 없어요.'}</span>
        </p>
        <p>가입 정보를 확인하고 선생님께 문의해 주세요.</p>
      </> : <p>선생님이 승인하면 자동으로 방 입장 화면이 열립니다.</p>}
      <p className="text-sm text-muted">학번을 잘못 입력했다면 선생님께 학번 수정을 요청해 주세요.</p>
      {(error || logoutError) && <Notice message={logoutError || error!} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <button className="btn" disabled={loading} onClick={refresh}><RefreshCw size={18} />{loading ? '확인 중…' : '상태 새로고침'}</button>
        <button className="btn secondary" onClick={() => signOut().catch(err => setLogoutError(errorText(err)))}><LogOut size={18} />로그아웃</button>
      </div>
    </div>
  )
}

type Totals = { classic_games: number; classic_points: number; gold_games: number; gold: number }

export function StudentRecords({ close }: { close: () => void }) {
  const [totals, setTotals] = useState<Totals>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    getClient().rpc('get_my_game_totals').abortSignal(controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return
      if (error || !data) setError(errorText(error || new Error('student_not_approved')))
      else setTotals(data)
    })
    return () => controller.abort()
  }, [])

  return (
    <Dialog title="내 누적 기록" close={close}>
      {error ? <Notice message={error} /> : !totals ? <p role="status">불러오는 중…</p> : <>
        <p className="mb-4 text-muted">끝까지 참여한 게임의 기록을 합산했어요.</p>
        <dl className="grid gap-3 font-bold">
          <div className="flex items-center justify-between gap-2 border-2 bg-well p-4">
            <dt>클래식 퀴즈 · {totals.classic_games}회</dt>
            <dd className="text-brand">{totals.classic_points.toLocaleString()}점</dd>
          </div>
          <div className="flex items-center justify-between gap-2 border-2 bg-well p-4">
            <dt>골드 퀘스트 · {totals.gold_games}회</dt>
            <dd className="flex items-center gap-1 text-gold"><PixelCoin size={20} />{totals.gold.toLocaleString()}G</dd>
          </div>
        </dl>
      </>}
    </Dialog>
  )
}
