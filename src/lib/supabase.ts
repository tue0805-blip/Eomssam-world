import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
const client = url && /^https?:\/\//.test(url) && URL.canParse(url) && key
  ? createClient(url, key)
  : null

export const configured = !!client

export function getClient() {
  if (!client) throw new Error('missing_config')
  return client
}

export async function getRole(userId: string) {
  const { data, error } = await getClient().from('profiles').select('role').eq('id', userId).single()
  if (error) throw error
  return data.role as 'teacher' | 'student'
}

const messages: Record<string, string> = {
  missing_config: 'Supabase 연결 설정이 필요합니다. 관리자에게 문의해 주세요.',
  invalid_credentials: '로그인 정보가 올바르지 않습니다.',
  invalid_pin: '입장 가능한 방이 없습니다. 방 PIN을 확인해 주세요.',
  invalid_nickname: '닉네임은 1~16자로 입력해 주세요.',
  student_required: '학생 계정으로 참여해 주세요.',
  teacher_required: '교사 권한이 있는 계정으로 로그인해 주세요.',
  anonymous_provider_disabled: '빠른 입장이 비활성화되어 있습니다. 교사에게 문의해 주세요.',
  over_request_rate_limit: '잠시 후 다시 시도해 주세요.',
  email_not_confirmed: '이메일 인증을 먼저 완료해 주세요.',
  room_not_playing: '현재 진행 중인 퀴즈가 없습니다.',
  not_a_player: '방에 먼저 입장해 주세요.',
  question_not_active: '현재 문항이 변경되었습니다.',
  invalid_option: '보기를 다시 선택해 주세요.',
  time_expired: '제출 시간이 지났습니다.',
  '23505': '이미 제출한 문항입니다.',
}

export function errorText(error: unknown) {
  const e = error as { code?: string; message?: string } | null
  return messages[e?.code ?? ''] ?? messages[e?.message ?? ''] ??
    '요청을 처리하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.'
}
