import type { AvatarId } from '../components/pixel/PixelAvatars'
import { errorText, getClient } from './supabase'

export const categories = {
  improvement: { label: '게임 개선사항', color: 'text-brand' },
  game_mode: { label: '게임 모드 아이디어', color: 'text-lilac' },
  bug: { label: '버그 제보', color: 'text-alert' },
  etc: { label: '기타 의견', color: 'text-mint' },
} as const

export const statuses = {
  open: { label: '접수됨', color: 'text-muted' },
  reviewing: { label: '검토 중', color: 'text-gold' },
  planned: { label: '반영 예정', color: 'text-brand' },
  done: { label: '반영 완료', color: 'text-mint' },
  hidden: { label: '숨김', color: 'text-alert' },
} as const

export type SuggestionCategory = keyof typeof categories
export type SuggestionStatus = keyof typeof statuses
export const categoryKeys = Object.keys(categories) as SuggestionCategory[]
export const progressSteps = ['open', 'reviewing', 'planned', 'done'] as const

export interface StudentSuggestionItem {
  id: string
  author_label: '익명의 탐험가'
  is_mine: boolean
  has_upvoted: boolean
  category: SuggestionCategory
  title: string
  content: string
  status: SuggestionStatus
  is_hidden: boolean
  teacher_reply: string | null
  replied_at: string | null
  upvotes_count: number
  created_at: string
}

export interface TeacherSuggestionItem extends StudentSuggestionItem {
  author_student_code: string | null
  author_display_name: string | null
  author_class_name: string | null
  author_avatar_id: AvatarId | null
}

export type SuggestionItem = StudentSuggestionItem | TeacherSuggestionItem
export type SuggestionFilters = {
  category?: SuggestionCategory
  status?: SuggestionStatus
  onlyMine?: boolean
}

const messages: Record<string, string> = {
  invalid_suggestion_category: '건의 종류를 선택해 주세요.',
  invalid_suggestion_title: '제목은 2~80자로 작성해 주세요.',
  invalid_suggestion_content: '내용은 5~1000자로 작성해 주세요.',
  invalid_suggestion_status: '진행 상태를 다시 선택해 주세요.',
  suggestion_delete_denied: '이미 답변이 있거나 삭제할 수 없는 글이에요. 목록을 새로고침해 주세요.',
  suggestion_unavailable: '숨김 처리되었거나 삭제된 글이에요.',
  '잠시 후 다시 작성해 주세요.': '잠시 후 다시 작성해 주세요. 건의는 1분에 한 번 남길 수 있어요.',
}

async function rpc<T>(name: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const { data, error } = await getClient().rpc(name, params).abortSignal(signal ?? AbortSignal.timeout(12000))
  if (error) {
    if (error.code === 'PGRST202') throw new Error('건의함이 아직 준비되지 않았어요. 선생님께 설치 확인을 요청해 주세요.')
    throw new Error(Object.hasOwn(messages, error.message) ? messages[error.message] : errorText(error))
  }
  return data
}

// Role is determined by auth.uid() in Postgres. There is no client-supplied
// preview role or direct table read, including for the teacher dashboard.
export function getSuggestions(filters: SuggestionFilters = {}, signal?: AbortSignal) {
  return rpc<SuggestionItem[]>('get_suggestions', {
    p_category: filters.category ?? null, p_status: filters.status ?? null, p_only_mine: filters.onlyMine ?? false,
  }, signal)
}

export function createSuggestion(category: SuggestionCategory, title: string, content: string) {
  return rpc<string>('create_suggestion', { p_category: category, p_title: title.trim(), p_content: content.trim() })
}

export function deleteMySuggestion(id: string) {
  return rpc<void>('delete_my_suggestion', { p_suggestion_id: id })
}

export function toggleSuggestionUpvote(id: string) {
  return rpc<{ upvoted: boolean; upvotes_count: number }>('toggle_suggestion_upvote', { p_suggestion_id: id })
}

export function replyToSuggestion(id: string, reply: string | null, status?: SuggestionStatus, hidden?: boolean) {
  return rpc<void>('reply_to_suggestion', {
    p_suggestion_id: id, p_reply: reply, p_status: status ?? null, p_is_hidden: hidden ?? null,
  })
}

export function getUnansweredSuggestionsCount(signal?: AbortSignal) {
  return rpc<number>('get_unanswered_suggestions_count', {}, signal)
}
