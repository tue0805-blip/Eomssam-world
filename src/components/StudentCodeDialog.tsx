import { useState, type FormEvent } from 'react'
import { studentInfo, type Profile } from '../lib/student'
import { updateStudentCode, type StudentCodeChange } from '../lib/studentAdminApi'
import Dialog from './Dialog'

export default function StudentCodeDialog({ student, current, close, saved }: {
  student: Profile; current?: Profile; close: () => void; saved: (result: StudentCodeChange) => void
}) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const info = studentInfo(code)
  const warning = current?.student_code !== student.student_code ? '명단이 변경됐어요. 창을 닫고 다시 확인해 주세요.'
    : code === student.student_code ? '현재 학번과 다른 학번을 입력해 주세요.'
    : code && !info ? '숫자 7자리를 입력해 주세요.'
    : info && (!/[1-6]/.test(code[2]) || code.slice(3, 5) === '00') ? '학년은 1~6, 반은 01~99로 입력해 주세요.' : ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !info || warning) return
    setBusy(true)
    setError('')
    try {
      saved(await updateStudentCode(student.id, code))
    } catch (e) {
      setError(e instanceof Error ? e.message : '학번을 수정하지 못했습니다. 다시 시도해 주세요.')
      setBusy(false)
    }
  }

  return <Dialog title="학번 수정" close={() => { if (!busy) close() }}>
    <form className="grid gap-4" onSubmit={submit}>
      <p className="border-2 bg-well p-3 font-bold wrap-anywhere">
        현재 학번 {student.student_code} ({student.class_name || '미지정'}) · {student.display_name || '이름 미등록'}
      </p>
      <label>새 학번 (7자리)
        <input className="field mt-2" type="text" required inputMode="numeric" autoComplete="off"
          pattern="[0-9]{7}" placeholder="2610305" value={code} disabled={busy} aria-invalid={!!warning}
          onChange={e => { setCode(e.target.value.trim()); setError('') }} />
      </label>
      {info && !warning && <p className="font-bold text-mint" role="status">변경 후 {info.description}</p>}
      <p className="border-l-4 border-gold bg-gold/10 p-3 font-sans leading-relaxed">
        학번을 수정하면 학급 정보와 로그인 ID가 즉시 변경되며, 학생의 기존 XP·아바타·퀴즈 기록은 그대로 유지됩니다.
      </p>
      {!busy && (warning || error) && <p className="error" role="alert">{warning || error}</p>}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="btn secondary" disabled={busy} onClick={close}>취소</button>
        <button className="btn" disabled={busy || !info || !!warning}>{busy ? '수정 중…' : '학번 저장'}</button>
      </div>
    </form>
  </Dialog>
}
