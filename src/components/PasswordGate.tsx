import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, LogOut, RefreshCw } from 'lucide-react'
import { signOut, useProfile } from '../lib/auth'
import { completeForcedPasswordChange, confirmPasswordChange, PasswordConfirmationPending } from '../lib/studentAdminApi'
import { errorText } from '../lib/supabase'
import { PasswordField } from './StudentAccess'
import { PixelBolt, PixelExplorer, PixelFlask } from './pixel/PixelIcons'

function ChangePassword({ refresh }: { refresh: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [confirmOnly, setConfirmOnly] = useState(false)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const short = Array.from(password).length < 6
  const valid = !short && password === confirmation
  const warning = password && short ? '비밀번호는 6자 이상이어야 해요.'
    : confirmation && !valid ? '비밀번호가 일치하지 않아요.' : ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || (!confirmOnly && !valid)) return
    setBusy(true)
    setError('')
    try {
      if (confirmOnly) await confirmPasswordChange()
      else await completeForcedPasswordChange(password)
      setSaved(true)
      setConfirmOnly(true)
      refresh()
    } catch (err) {
      const pending = err instanceof PasswordConfirmationPending
      setConfirmOnly(pending)
      setSaved(false)
      setError(err instanceof Error ? err.message : errorText(err))
      if (!pending) return
    } finally {
      setBusy(false)
    }
    setPassword('')
    setConfirmation('')
  }

  return (
    <main className="m-auto w-full max-w-lg px-5 py-9">
      <section className="pixel-panel grid gap-5 px-5 py-7 sm:p-9">
        <div className="grid justify-items-center gap-2 text-center">
          <div className="flex items-center gap-3"><PixelBolt /><PixelExplorer size={56} /><PixelBolt /></div>
          <p className="pixel-caption">EOMSSAM-WORLD · SECURITY</p>
          <h1 className="text-2xl font-bold text-gold sm:text-3xl">새 보안 암호 설정</h1>
          <p className="text-muted">선생님이 비밀번호를 초기화했어요.<br />나만 아는 새 비밀번호를 설정하고 탐험을 계속하세요.</p>
        </div>
        <form className="grid gap-4" onSubmit={submit} onChange={() => setError('')}>
          {!confirmOnly && <>
            <PasswordField label="새 비밀번호" name="newPassword" value={password} setValue={setPassword} signup />
            <PasswordField label="새 비밀번호 확인" name="confirmation" value={confirmation} setValue={setConfirmation} signup />
            <div className="empty:hidden" aria-live="polite">
              {warning ? <p className="error">{warning}</p> : valid && <p className="font-semibold text-mint">비밀번호가 일치합니다.</p>}
            </div>
          </>}
          {error && <p role="alert" className="error border-l-4 border-crimson bg-crimson/10 p-3">{error}</p>}
          {saved && <p role="status" className="text-mint">저장했어요. 출입증을 확인하고 있어요.</p>}
          <button className="btn" disabled={busy || (!confirmOnly && !valid)}>
            {busy ? '처리 중…' : confirmOnly ? <><RefreshCw size={18} />변경 완료 다시 확인</>
              : <><PixelFlask />새 비밀번호 저장 <ArrowRight size={20} /></>}
          </button>
        </form>
        <button className="mx-auto flex items-center gap-2 py-1 text-sm text-muted hover:text-brand"
          onClick={() => signOut().catch(err => setError(errorText(err)))} disabled={busy}><LogOut size={17} />로그아웃</button>
      </section>
    </main>
  )
}

// Gate all routes, including a direct QR link, before mounting either game.
export default function PasswordGate({ children }: { children: ReactNode }) {
  const { profile, refresh } = useProfile()
  if (profile?.role === 'student' && profile.must_change_password) {
    return <ChangePassword key={profile.id + profile.password_reset_at} refresh={refresh} />
  }
  return children
}
