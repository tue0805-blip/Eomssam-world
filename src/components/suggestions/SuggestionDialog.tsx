import { useState, type FormEvent } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { useSound } from '../../contexts/SoundContext'
import {
  categories, categoryKeys, statuses, progressSteps, createSuggestion, deleteMySuggestion, replyToSuggestion,
  type SuggestionCategory, type SuggestionItem, type SuggestionStatus,
} from '../../lib/suggestionsApi'
import Dialog from '../Dialog'
import { PixelCap } from '../pixel/PixelIcons'

export type SuggestionAction =
  | { kind: 'write' }
  | { kind: 'reply'; post: SuggestionItem }
  | { kind: 'delete'; post: SuggestionItem; permanent: boolean }

function length(value: string) {
  return Array.from(value.trim()).length
}

export default function SuggestionDialog({ action, close, saved }: {
  action: SuggestionAction; close: () => void; saved: (message: string) => void
}) {
  const { play } = useSound()
  const [category, setCategory] = useState<SuggestionCategory>('improvement')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [consent, setConsent] = useState(false)
  const [reply, setReply] = useState(action.kind === 'reply' ? action.post.teacher_reply ?? '' : '')
  const [status, setStatus] = useState<SuggestionStatus>(
    action.kind === 'reply' && action.post.status !== 'hidden' ? action.post.status : 'open',
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const writing = action.kind === 'write'
  const deleting = action.kind === 'delete'
  const titleLength = length(title)
  const contentLength = length(content)
  const canSubmit = !writing || (consent && titleLength >= 2 && titleLength <= 80 && contentLength >= 5 && contentLength <= 1000)
  const label = writing ? '건의 작성' : deleting ? (action.permanent ? '영구 삭제' : '내 건의 삭제') : '답변 및 상태 관리'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit || busy) return
    setBusy(true)
    setError('')
    try {
      if (action.kind === 'write') {
        await createSuggestion(category, title, content)
        play('menuConfirm')
        saved('건의를 등록했어요. 소중한 의견 고마워요!')
      } else if (action.kind === 'reply') {
        const changed = reply.trim() !== (action.post.teacher_reply ?? '')
        await replyToSuggestion(action.post.id, changed ? reply.trim() : null, status)
        play('menuConfirm')
        saved('답변과 진행 상태를 저장했어요.')
      } else {
        await deleteMySuggestion(action.post.id)
        saved('건의를 삭제했어요.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장에 실패했어요. 다시 시도해 주세요.')
      setBusy(false)
    }
  }

  return <Dialog title={label} close={() => { if (!busy) close() }}>
    <form className="feedback-dialog grid gap-4" onSubmit={submit}>
      {action.kind === 'write' ? <>
        <fieldset className="min-w-0">
          <legend className="mb-2">카테고리</legend>
          <div className="suggestion-options grid grid-cols-2 gap-2">
            {categoryKeys.map(key => <button key={key} type="button" className={categories[key].color}
              aria-pressed={category === key} onClick={() => setCategory(key)}>{categories[key].label}</button>)}
          </div>
        </fieldset>
        <label>
          <span className="feedback-label">제목 <small className={titleLength > 80 ? 'text-alert' : 'text-muted'}>{titleLength} / 80 · 최소 2자</small></span>
          <input className="field" name="title" required value={title} onChange={e => setTitle(e.target.value)}
            placeholder="아이디어를 한 줄로 요약해 주세요" />
        </label>
        <label>
          <span className="feedback-label">내용 <small className={contentLength > 1000 ? 'text-alert' : 'text-muted'}>{contentLength} / 1000 · 최소 5자</small></span>
          <textarea className="field" name="content" required rows={5} value={content} onChange={e => setContent(e.target.value)}
            placeholder="예: 배틀로얄에서 결승전 응원 버튼이 있었으면 좋겠어요!" />
        </label>
        <p className="text-sm text-muted">글은 친구들에게 공개돼요. 이름이나 학번은 적지 마세요.</p>
        <label className="flex items-start gap-3 border-2 bg-well p-3 text-sm leading-relaxed">
          <input className="mt-0.5 size-5 shrink-0" type="checkbox" checked={consent} required onChange={e => setConsent(e.target.checked)}/>
          <span><b className="text-mint">[필수]</b> 바른 언어를 사용했으며, 선생님께 작성자 정보가 확인됨을 이해했습니다.</span>
        </label>
      </> : <>
        <div className="max-h-40 overflow-y-auto border-l-4 border-brand bg-well p-3 wrap-anywhere">
          <strong>{action.post.title}</strong>
          {!deleting && <p className="mt-1 whitespace-pre-wrap text-muted">{action.post.content}</p>}
        </div>
        {action.kind === 'delete' ? <p className="font-bold">이 건의를 {action.permanent ? '영구 ' : ''}삭제할까요? 삭제한 내용은 복구할 수 없습니다.</p> : <>
          <label>진행 상태
            <select className="field mt-2" value={status} onChange={e => setStatus(e.target.value as SuggestionStatus)}>
              {progressSteps.map(step => <option key={step} value={step}>{statuses[step].label}</option>)}
            </select>
          </label>
          <label>선생님 답변
            <textarea className="field mt-2" name="reply" rows={5} value={reply} onChange={e => setReply(e.target.value)}
              placeholder="답변 없이 진행 상태만 변경할 수도 있어요." />
          </label>
          <p className="flex items-start gap-2 text-sm text-gold"><PixelCap />
            {action.post.teacher_reply && !reply.trim() ? '빈 답변을 저장하면 기존 답변이 삭제됩니다.'
              : '공개 글의 답변은 학생 모두가 읽을 수 있어요. 작성자의 이름·학번·학급은 적지 마세요.'}
          </p>
        </>}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="grid grid-cols-[1fr_1.5fr] gap-3">
        <button className="btn secondary" type="button" disabled={busy} onClick={close}>취소</button>
        <button className={'btn' + (deleting ? ' danger-button' : '')} disabled={!canSubmit || busy}>
          {deleting ? <Trash2 size={18} /> : <Send size={18} />}
          {busy ? '처리 중…' : deleting ? label : writing ? '등록하기' : '답변 저장'}
        </button>
      </div>
    </form>
  </Dialog>
}
