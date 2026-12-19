import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, RefreshCw } from 'lucide-react'
import { cleanName, validName, type ApprovalStatus, type Profile } from '../lib/student'
import { errorText, getClient } from '../lib/supabase'
import { useProfiles } from '../lib/useProfiles'
import { getUnansweredSuggestionsCount } from '../lib/suggestionsApi'
import { useSuggestionQuery } from '../lib/useSuggestionQuery'
import Dialog from './Dialog'
import PasswordResetDialog from './PasswordResetDialog'
import StudentCodeDialog from './StudentCodeDialog'
import HallSettingsPanel from './HallSettingsPanel'
import SuggestionBoard from './suggestions/SuggestionBoard'
import StudentRoomAdmin from './rooms/StudentRoomAdmin'
import { PixelBolt, PixelCrown, PixelExplorer, PixelFlask, PixelLetter } from './pixel/PixelIcons'
import './StudentRoster.css'

const statusLabels = { pending: '승인 대기', approved: '승인 완료', rejected: '거절됨' }
const statuses = Object.keys(statusLabels) as ApprovalStatus[]
const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function Timestamp({ value }: { value: string }) {
  return <time className="block text-sm text-muted tabular-nums" dateTime={value}>{dateFormat.format(new Date(value))}</time>
}

type Edit = { student: Profile; action: 'reject' | 'rename' }
type Review = (student: Profile, status: ApprovalStatus, name?: string, reason?: string) => void

function ReviewDialog({ edit, close, review, busy, error }: {
  edit: Edit; close: () => void; review: Review; busy: boolean; error: string
}) {
  const { student, action } = edit
  const rename = action === 'rename'
  const [text, setText] = useState(rename ? student.display_name ?? '' : student.rejection_reason ?? '')
  const valid = rename ? validName(text) : !!text.trim()

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    if (rename) review(student, student.approval_status, cleanName(text), student.rejection_reason ?? undefined)
    else review(student, 'rejected', undefined, text.trim())
  }

  return (
    <Dialog title={rename ? '이름 수정' : '가입 거절'} close={() => { if (!busy) close() }}>
      <form className="grid gap-4" onSubmit={submit}>
        <p className="border-2 bg-well p-3 font-semibold wrap-anywhere">
          {[student.class_name, student.student_code, student.display_name].filter(Boolean).join(' · ')}
        </p>
        {rename ? (
          <label>학생 이름 (게임 닉네임)
            <input className="field mt-2" value={text} onChange={e => setText(e.target.value)} required />
            <span className="mt-2 block font-sans text-sm text-muted">공백 제외 2~10자 · 승인 상태는 유지됩니다.</span>
          </label>
        ) : (
          <label>거절 사유
            <textarea className="field review-note mt-2" maxLength={300} value={text}
              onChange={e => setText(e.target.value)} required placeholder="학생이 확인할 내용을 입력하세요." />
            <span className="mt-1 block text-right font-sans text-sm text-muted">{text.length} / 300</span>
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn secondary" disabled={busy} onClick={close}>취소</button>
          <button className="btn" disabled={busy || !valid}>{rename ? '이름 저장' : '거절하기'}</button>
        </div>
      </form>
    </Dialog>
  )
}

function Roster({ rows = [], refresh, loading, error }: ReturnType<typeof useProfiles>) {
  const [status, setStatus] = useState<ApprovalStatus>('pending')
  const [className, setClassName] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [edit, setEdit] = useState<Edit>()
  const [resetTarget, setResetTarget] = useState<Profile>()
  const [codeTarget, setCodeTarget] = useState<Profile>()
  const [toast, setToast] = useState('')
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')

  const classes = [...new Set(rows.flatMap(row => row.class_name ? [row.class_name] : []))]
    .sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))
  const search = cleanName(query).toLowerCase()
  const filtered = rows.filter(row => (!className || row.class_name === className) &&
    (!search || row.student_code?.toLowerCase().includes(search) || row.display_name?.toLowerCase().includes(search)))
  const visible = filtered.filter(row => row.approval_status === status)
  const pending = status === 'pending'
  const checked = new Set(selected)
  const chosen = visible.filter(row => checked.has(row.id)).map(row => row.id)
  const all = chosen.length > 0 && chosen.length === visible.length

  function clearSelection() {
    setSelected([])
    setMessage('')
    setActionError('')
  }

  async function save(operation: () => PromiseLike<{ error: unknown }>, success: string) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setActionError('')
    try {
      const { error } = await operation()
      if (error) throw error
      setSelected([])
      setEdit(undefined)
      setMessage(success)
    } catch (err) {
      setActionError(errorText(err))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const review: Review = (student, next, name, reason) => {
    const current = rows.find(row => row.id === student.id)
    if (!current || current.approval_status !== student.approval_status ||
      current.display_name !== student.display_name || current.rejection_reason !== student.rejection_reason) {
      setActionError('신청 정보가 변경됐어요. 창을 닫고 다시 확인해 주세요.')
      return
    }
    void save(() => getClient().rpc('review_student_signup', {
      p_student_id: student.id, p_status: next, p_rejection_reason: reason ?? null, p_corrected_name: name ?? null,
    }), student.student_code + ' · ' + (name ? '이름을 수정했습니다.' : statusLabels[next]))
  }

  function approveSelected() {
    if (!pending || !chosen.length) return
    void save(() => getClient().rpc('bulk_approve_students', { p_student_ids: chosen }),
      chosen.length + '명의 가입을 승인했습니다.')
  }

  return (
    <section className="roster panel grid min-w-0 gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xl sm:text-2xl"><PixelExplorer size={34} />학생 승인 / 명단 관리</h2>
        <button className="flex items-center gap-2 py-2 text-sm text-brand" onClick={refresh} disabled={loading}>
          <RefreshCw size={17} />명단 새로고침
        </button>
      </div>
      <div className="status-tabs" role="group" aria-label="승인 상태">
        {statuses.map(key => <button key={key} aria-pressed={key === status}
          onClick={() => { setStatus(key); clearSelection() }}>
          {statusLabels[key]} <span>({filtered.filter(row => row.approval_status === key).length})</span>
        </button>)}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-36 flex-1 sm:max-w-52">학급
          <select className="field mt-1" value={className} onChange={e => { setClassName(e.target.value); clearSelection() }}>
            <option value="">전체</option>
            {classes.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="min-w-48 flex-[2]">학생 검색
          <input type="search" className="field mt-1" placeholder="학번 또는 이름" value={query}
            onChange={e => { setQuery(e.target.value); clearSelection() }} />
        </label>
        {pending && <button className="btn mb-1 w-full sm:w-auto" onClick={approveSelected} disabled={busy || !chosen.length}>
          <Check size={19} />선택 {chosen.length}명 일괄 승인
        </button>}
      </div>
      {(error || (!edit && actionError)) && <p className="error" role="alert">{error || actionError}</p>}
      {message && <p className="border-l-4 border-mint bg-mint/10 px-3 py-2 font-semibold text-mint" role="status">{message}</p>}
      {!visible.length ? <p className="bg-well px-3 py-10 text-center text-muted">
        {loading ? '학생 명단을 불러오는 중…' : '조건에 맞는 학생이 없습니다.'}
      </p> : (
        <table className="student-table">
          <caption className="sr-only">{statusLabels[status]} 학생 명단 · 한국 시간 기준</caption>
          <thead><tr>
            {pending && <th><label>
              <input type="checkbox" aria-label="현재 목록 전체 선택" checked={all}
                ref={node => { if (node) node.indeterminate = !all && chosen.length > 0 }}
                onChange={e => setSelected(e.target.checked ? visible.map(row => row.id) : [])} />
              <span>현재 목록 전체 선택</span>
            </label></th>}
            <th>학번</th><th>학급</th><th>이름 (닉네임)</th><th>개인정보 동의</th><th>신청 시각</th><th>상태</th><th>관리</th>
          </tr></thead>
          <tbody>{visible.map(row => (
            <tr key={row.id}>
              {pending && <td data-label="선택">
                <input type="checkbox" checked={checked.has(row.id)} aria-label={row.student_code + ' 선택'}
                  onChange={e => setSelected(e.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))} />
              </td>}
              <td data-label="학번" className="font-bold text-brand">{row.student_code}</td>
              <td data-label="학급">{row.class_name || '미지정'}</td>
              <td data-label="이름 (닉네임)" className="font-bold wrap-anywhere">{row.display_name || '미등록'}</td>
              <td data-label="개인정보 동의">{row.privacy_agreed_at ? <div>
                <span className="font-bold text-mint">동의 완료</span><Timestamp value={row.privacy_agreed_at} />
              </div> : <span className="text-muted">기록 없음</span>}</td>
              <td data-label="신청 시각"><Timestamp value={row.created_at} /></td>
              <td data-label="상태">
                <div>
                  <span className={'status-label ' + row.approval_status}>{statusLabels[row.approval_status]}</span>
                  {row.must_change_password && <p className="mt-1 text-xs font-bold text-gold">비번 변경 필요</p>}
                </div>
              </td>
              <td>
                <div className="student-actions">
                  {status !== 'approved' && <button disabled={busy} onClick={() => review(row, 'approved')} className="text-mint">승인</button>}
                  {status !== 'rejected' && <button disabled={busy} className="text-alert"
                    onClick={() => { setActionError(''); setEdit({ student: row, action: 'reject' }) }}>거절</button>}
                  {!pending && <button disabled={busy} className="text-gold" onClick={() => review(row, 'pending')}>대기 복원</button>}
                  <button disabled={busy} onClick={() => { setActionError(''); setEdit({ student: row, action: 'rename' }) }}>이름 수정</button>
                  <button disabled={busy} className="text-lilac" onClick={() => setCodeTarget(row)}>학번 수정</button>
                  <button disabled={busy} className="text-brand" onClick={() => setResetTarget(row)}
                    title={row.password_reset_at ? '최근 초기화 · ' + dateFormat.format(new Date(row.password_reset_at)) : undefined}>
                    비번 초기화
                  </button>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {toast && <p role="status" className="panel fixed inset-x-4 bottom-6 z-50 mx-auto max-w-lg p-4 text-center font-bold text-mint">{toast}</p>}
      {codeTarget && <StudentCodeDialog student={codeTarget} current={rows.find(r => r.id === codeTarget.id)}
        close={() => setCodeTarget(undefined)} saved={result => {
          setCodeTarget(undefined)
          clearSelection()
          if (className && className !== result.class_name) setClassName('')
          if (query && !result.student_code.includes(search)) setQuery('')
          setToast('학번 수정 완료 · ' + result.old_student_code + ' → ' + result.student_code + ' (' + result.class_name + ')')
          refresh()
        }} />}
      {resetTarget && <PasswordResetDialog student={resetTarget} close={() => setResetTarget(undefined)} refresh={refresh} />}
      {edit && <ReviewDialog edit={edit} busy={busy} review={review} error={actionError}
        close={() => { setActionError(''); setEdit(undefined) }} />}
    </section>
  )
}

export default function TeacherWorkspace({ userId, children }: { userId: string; children: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab')
  const students = tab === 'students'
  const hall = tab === 'hall'
  const rooms = tab === 'rooms'
  const suggestions = tab === 'suggestions'
  const unanswered = useSuggestionQuery(getUnansweredSuggestionsCount, 15000)
  function selectTab(next: string) {
    const query = new URLSearchParams(params)
    if (next) query.set('tab', next)
    else query.delete('tab')
    setParams(query, { replace: true })
  }
  const roster = useProfiles(userId, true)
  const pending = roster.rows?.filter(row => row.approval_status === 'pending').length
  return (
    <>
      <div className="workspace-tabs mb-6" role="group" aria-label="교사 대시보드 메뉴">
        <button aria-pressed={!students && !hall && !suggestions && !rooms} onClick={() => selectTab('')}><PixelFlask />게임 관제실</button>
        <button aria-pressed={students} onClick={() => selectTab('students')}>
          <PixelExplorer />학생 승인 관리
          <span role="status" aria-label={'승인 대기 ' + (pending ?? '확인 중')}>{pending ?? (roster.error ? '!' : '…')}</span>
        </button>
        <button aria-pressed={hall} onClick={() => selectTab('hall')}><PixelCrown />명예의 전당 설정</button>
        <button aria-pressed={suggestions} onClick={() => selectTab('suggestions')}>
          <PixelLetter />건의함 관리
          <span role="status" title={unanswered.error || '공개된 미답변 건의'}
            aria-label={'미답변 건의 ' + (unanswered.data ?? '확인 중')}>{unanswered.data ?? (unanswered.error ? '!' : '…')}</span>
        </button>
        <button aria-pressed={rooms} onClick={() => selectTab('rooms')}><PixelBolt />자유 대전 방 관리</button>
      </div>
      {rooms && <StudentRoomAdmin />}
      <div hidden={students || hall || suggestions || rooms}>{children}</div>
      {hall && <HallSettingsPanel />}
      {students && <Roster {...roster} />}
      {suggestions && <SuggestionBoard manage refreshCount={unanswered.refresh} />}
    </>
  )
}
