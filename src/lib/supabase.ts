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
  solo_disabled: '선생님이 싱글플레이를 잠시 닫아 두었습니다.',
  solo_not_found: '내 연습 기록을 찾지 못했어요. 퀴즈 목록에서 다시 선택해 주세요.',
  solo_quiz_unavailable: '지금은 사용할 수 없는 퀴즈예요. 목록을 다시 확인해 주세요.',
  solo_stale_step: '이미 제출한 문항이에요. 최신 진행 상태를 불러와 주세요.',
  solo_invalid_source: '내가 완료한 같은 퀴즈의 기록에서만 복습할 수 있어요.',
  solo_no_mistakes: '틀린 문제가 없어 복습을 시작할 수 없어요.',
  invalid_solo_settings: '일일 XP 상한은 0 또는 50~1000 XP로 설정해 주세요.',
  missing_config: 'Supabase 연결 설정이 필요합니다. 관리자에게 문의해 주세요.',
  invalid_student_code: '학번은 숫자 7자리로 입력해 주세요.',
  invalid_ranking_limit: '상위 노출 인원은 5~50명으로 설정해 주세요.',
  invalid_ranking_scope: '조회할 순위 종류를 확인해 주세요.',
  invalid_hall_response: '명예의 전당 데이터를 확인할 수 없어요. 다시 시도해 주세요.',
  invalid_avatar: '선택할 수 없는 아바타입니다.',
  avatar_locked: '아직 잠긴 아바타예요. 레벨을 확인해 주세요.',
  invalid_student_name: '이름은 공백을 빼고 2~10자로 입력해 주세요.',
  privacy_required: '개인정보 수집 및 이용에 동의해 주세요.',
  weak_password: '비밀번호를 6자 이상으로 설정해 주세요. 더 안전한 조합을 사용해 보세요.',
  user_already_exists: '이미 등록된 학번입니다. 학생 로그인을 이용해 주세요.',
  email_exists: '이미 등록된 학번입니다. 학생 로그인을 이용해 주세요.',
  signup_failed: '이미 등록된 학번이거나 가입 정보를 저장할 수 없어요. 기존 계정이 있는지 선생님께 확인해 주세요.',
  student_confirmation_required: '이메일 인증 설정으로 가입이 보류됐어요. 선생님께 문의해 주세요.',
  signup_disabled: '학생 가입이 닫혀 있어요. 선생님께 문의해 주세요.',
  password_change_required: '새 비밀번호를 설정해야 게임에 참여할 수 있어요.',
  student_not_approved: '선생님이 출입증을 승인한 뒤 입장할 수 있어요.',
  student_not_found: '학생을 찾을 수 없어요. 명단을 새로고침해 주세요.',
  invalid_student_list: '다른 선생님이 처리한 신청이 있어요. 명단을 확인한 뒤 다시 선택해 주세요.',
  reason_too_long: '거절 사유는 300자까지 입력할 수 있어요.',
  invalid_credentials: '로그인 정보가 올바르지 않습니다.',
  invalid_quiz: '퀴즈 제목과 문항 수를 확인해 주세요.',
  invalid_question: '문항 내용, 정답, 시간과 배점을 확인해 주세요.',
  quiz_in_use: '이 퀴즈로 열린 방을 먼저 종료해 주세요.',
  quiz_not_found: '퀴즈를 찾을 수 없습니다. 목록을 다시 확인해 주세요.',
  not_host: '이 방의 방장만 진행할 수 있어요.',
  invalid_transition: '현재 단계에서 진행할 수 없는 동작입니다.',
  stale_room: '다른 화면에서 이미 진행한 단계입니다.',
  missing_question: '문항 순서를 확인해 주세요.',
  room_closed: '이미 시작했거나 종료된 방입니다.',
  player_kicked: '방장이 이 방에서 내보낸 계정입니다.',
  pin_unavailable: '방 PIN을 발급하지 못했어요. 다시 시도해 주세요.',
  '42703': '데이터베이스 업데이트가 필요합니다. 관리자에게 문의해 주세요.',
  PGRST202: '데이터베이스 업데이트가 필요합니다. 관리자에게 문의해 주세요.',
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
  invalid_duration: '제한 시간은 1분부터 60분까지 설정할 수 있어요.',
  invalid_mode: '게임 모드를 확인해 주세요.',
  invalid_energy: '시작 에너지는 1부터 10까지 설정할 수 있어요.',
  not_enough_players: '배틀로얄은 두 명 이상 입장해야 시작할 수 있어요.',
  invalid_match: '현재 라운드의 내 대진을 다시 확인해 주세요.',
  player_eliminated: '탈락한 뒤에는 다른 탐험가의 대결을 관전할 수 있어요.',
  already_submitted: '이번 라운드에는 이미 답을 제출했어요.',
  round_still_open: '아직 제출할 수 있는 시간이 남아 있어요. 잠시 후 마감해 주세요.',
  stale_attempt: '이미 처리한 문제예요. 현재 문제를 확인하고 있어요.',
  stale_offer: '이미 처리한 상자예요. 현재 진행 상황을 확인하고 있어요.',
  invalid_target: '선택할 수 없는 참가자예요. 다른 친구를 선택해 주세요.',
  time_remaining: '서버에서 남은 시간을 확인하고 있어요.',
  '23505': '이미 제출한 문항입니다.',
}

export function errorText(error: unknown) {
  const e = error as { code?: string; message?: string } | null
  if (e?.code === 'P0001' && e.message && /^[가-힣]/.test(e.message)) return e.message
  return messages[e?.code ?? ''] ?? messages[e?.message ?? ''] ??
    '요청을 처리하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.'
}
