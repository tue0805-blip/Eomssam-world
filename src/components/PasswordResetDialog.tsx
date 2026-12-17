import { useState } from 'react'
import { Check, Copy, KeyRound } from 'lucide-react'
import type { Profile } from '../lib/student'
import { resetStudentPassword, type PasswordReset } from '../lib/studentAdminApi'
import Dialog from './Dialog'
import { PixelBolt, PixelChestOpen, PixelExplorer } from './pixel/PixelIcons'

export default function PasswordResetDialog({ student, close, refresh }: {
  student: Profile; close: () => void; refresh: () => void
}) {
  // The only UI copy of the credential lives in this modal until unmount.
  const [result, setResult] = useState<PasswordReset>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'manual'>('idle')

  async function issue() {
    if (busy || result) return
    setBusy(true)
    setError('')
    try {
      setResult(await resetStudentPassword(student.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : '초기화 결과를 확인하지 못했어요.')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  async function copy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.temporary_password)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('manual')
    }
  }

  return (
    <Dialog title={result ? '임시 비밀번호 발급 완료' : '학생 비밀번호 초기화'} close={() => { if (!busy) close() }}>
      {result ? (
        <div className="grid gap-4 text-center">
          <div className="flex items-center justify-center gap-4"><PixelBolt /><PixelChestOpen size={76} /><PixelBolt /></div>
          <p className="font-bold wrap-anywhere">{[result.student_code, result.class_name, result.display_name].filter(Boolean).join(' · ')}</p>
          <div className="grid gap-2 border-2 border-gold bg-well px-1 py-4 shadow-[inset_0_0_0_3px_#29234d]">
            <p className="pixel-caption">TEMP PASSWORD</p>
            <samp className="font-mono text-[clamp(22px,6.9vw,36px)] font-bold tracking-[.08em] text-gold select-all">
              {result.temporary_password}
            </samp>
          </div>
          <button className="btn" onClick={copy} aria-live="polite">
            {copyStatus === 'copied' ? <><Check size={21} />복사 완료</> : <><Copy size={19} />임시 비밀번호 복사</>}
          </button>
          {copyStatus === 'manual' && <p role="alert" className="error">복사가 차단됐어요. 위 비밀번호를 직접 선택해 복사하세요.</p>}
          <p className="text-left text-sm leading-relaxed text-muted">
            창을 닫으면 임시 비밀번호를 다시 확인할 수 없습니다. 학생이 로그인하면 새 비밀번호를 직접 설정하게 됩니다.
          </p>
          <button className="btn secondary" onClick={close}>확인하고 닫기</button>
        </div>
      ) : (
        <div className="grid gap-4">
          <p className="leading-relaxed wrap-anywhere">
            <PixelExplorer className="mr-2 inline-block" size={28} />
            <strong className="text-brand">{student.student_code} {student.display_name || '이름 미등록'}{student.class_name && '(' + student.class_name + ')'}</strong>
            {' '}학생의 비밀번호를 초기화하시겠습니까?
            <strong className="mt-3 block text-alert">기존 비밀번호는 즉시 무효화됩니다.</strong>
          </p>
          <p className="border-l-4 border-gold bg-gold/10 p-3 text-sm text-gold">발급한 암호가 화면에 표시됩니다. 화면 공유를 끄고 학생 본인에게만 알려 주세요.</p>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="grid grid-cols-[1fr_1.5fr] gap-3">
            <button className="btn secondary" onClick={close} disabled={busy}>취소</button>
            <button className="btn" onClick={issue} disabled={busy}><KeyRound size={18} />{busy ? '발급 중…' : '초기화 실행'}</button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
