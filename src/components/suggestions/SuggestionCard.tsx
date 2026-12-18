import { Eye, EyeOff, MessageSquareText, Trash2 } from 'lucide-react'
import { categories, statuses, type SuggestionItem } from '../../lib/suggestionsApi'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelHeart } from '../pixel/PixelIcons'
import { AnonymousExplorer } from './FeedbackArt'
import type { SuggestionAction } from './SuggestionDialog'

const date = new Intl.DateTimeFormat('ko-KR', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function Stamp({ value }: { value: string }) {
  return <time className="text-sm font-medium text-muted" dateTime={value}>{date.format(new Date(value))}</time>
}

export default function SuggestionCard({ post, manage, busy, open, vote, moderate }: {
  post: SuggestionItem
  manage: boolean
  busy: boolean
  open: (action: SuggestionAction) => void
  vote: () => void
  moderate: () => void
}) {
  const category = categories[post.category]
  const status = statuses[post.status]
  const canDelete = manage || (post.is_mine && !post.teacher_reply)
  return <article className="suggestion-card" data-hidden={post.is_hidden} aria-labelledby={'post-' + post.id}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={'feedback-tag ' + category.color}>{category.label}</span>
        {post.status !== 'hidden' && <span className={'feedback-state ' + status.color}>{status.label}</span>}
        {post.is_hidden && <span className="feedback-tag text-alert"><EyeOff size={14}/>
          {manage ? '숨김' : '관리자에 의해 숨김 처리된 글'}
        </span>}
      </div>
      <Stamp value={post.created_at} />
    </div>
    <h3 id={'post-' + post.id} className="mt-3 text-xl leading-snug font-extrabold wrap-anywhere sm:text-[22px]">{post.title}</h3>
    <p className="mt-2 text-[17px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-[#dce7ff]">{post.content}</p>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {manage && 'author_student_code' in post ? <div className="feedback-identity">
          <PixelAvatar avatarId={post.author_avatar_id ?? 'alchemist'} size={32} />
          <span>{[post.author_class_name, post.author_student_code, post.author_display_name || '연구실 마스터'].filter(Boolean).join(' · ')}</span>
        </div> : <span className="flex items-center gap-2 text-sm font-bold text-muted"><AnonymousExplorer />{post.author_label}</span>}
        {post.is_mine && <span className="feedback-tag text-mint">내 건의</span>}
      </div>
      <div className="ml-auto flex items-center gap-3">
        {!manage && canDelete && <button className="feedback-tool text-alert" disabled={busy}
          onClick={() => open({ kind: 'delete', post, permanent: false })}><Trash2 size={16} />삭제</button>}
        <button className="feedback-vote" aria-pressed={post.has_upvoted} disabled={busy || post.is_hidden}
          onClick={vote} title={post.is_hidden ? '숨김 글에는 공감할 수 없어요.' : post.has_upvoted ? '공감 취소' : '공감하기'}>
          <PixelHeart size={18} /> 공감 <b>{post.upvotes_count}</b>
        </button>
      </div>
    </div>
    {post.teacher_reply && <div className="feedback-reply">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
        <strong className="font-pixel text-sm text-gold sm:text-base">👨‍🔬 엄쌤(연구실 마스터)의 답변</strong>
        {post.replied_at && <Stamp value={post.replied_at} />}
      </div>
      <p className="leading-relaxed whitespace-pre-wrap wrap-anywhere">{post.teacher_reply}</p>
    </div>}
    {manage && <div className="feedback-actions">
      <button className="feedback-tool text-brand" disabled={busy} onClick={() => open({ kind: 'reply', post })}>
        <MessageSquareText size={16} />{post.teacher_reply ? '답변 수정' : '답변 작성'} · 상태 관리
      </button>
      <button className="feedback-tool text-gold" disabled={busy} onClick={moderate}>
        {post.is_hidden ? <><Eye size={16} />숨김 해제</> : <><EyeOff size={16} />숨김(블라인드)</>}
      </button>
      <button className="feedback-tool text-alert" disabled={busy} onClick={() => open({ kind: 'delete', post, permanent: true })}>
        <Trash2 size={16} />영구 삭제
      </button>
    </div>}
  </article>
}
