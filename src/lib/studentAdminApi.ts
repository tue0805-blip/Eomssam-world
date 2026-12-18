import { FunctionsHttpError } from '@supabase/supabase-js'
import { errorText, getClient } from './supabase'

export type PasswordReset = {
  student_code: string
  display_name: string | null
  class_name: string | null
  temporary_password: string
  reset_at: string
}

const resetMessages: Record<string, string> = {
  unauthorized: '로그인이 만료됐어요. 교사 계정으로 다시 로그인해 주세요.',
  teacher_required: '교사만 비밀번호를 초기화할 수 있어요.',
  invalid_student: '학번이 등록된 학생을 찾지 못했어요. 명단을 새로고침해 주세요.',
  profile_unavailable: '계정 정보를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.',
  reset_in_progress: '이미 초기화가 진행 중이에요. 완료되지 않으면 2분 뒤에 다시 시도해 주세요.',
  missing_config: '비밀번호 초기화 함수의 서버 설정을 확인해 주세요.',
  reset_unavailable: '초기화를 시작할 수 없어요. 비밀번호 초기화 SQL 설치를 확인해 주세요.',
  password_policy: '임시 비밀번호가 학교의 암호 정책에 맞지 않아요. 관리자에게 문의해 주세요.',
  reset_failed: '비밀번호를 초기화하지 못했어요. 계정 상태를 확인해 주세요.',
  reset_unconfirmed: '발급 여부를 확인할 수 없어요. 명단의 초기화 시각을 확인하고 필요하면 다시 발급해 주세요.',
}

export async function resetStudentPassword(studentId: string): Promise<PasswordReset> {
  const { data, error } = await getClient().functions.invoke('reset-student-password', {
    body: { student_id: studentId },
    timeout: 30000,
  })
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response
    const payload = await response.json().catch(() => null)
    const code = payload?.error
    if (typeof code === 'string' && Object.hasOwn(resetMessages, code)) throw new Error(resetMessages[code])
    if (response.status === 401) throw new Error(resetMessages.unauthorized)
    if (response.status === 403) throw new Error(resetMessages.teacher_required)
    if (response.status === 404) throw new Error('초기화 함수를 찾을 수 없어요. Edge Function 배포를 확인해 주세요.')
  }
  if (error || typeof data?.temporary_password !== 'string' || !data.temporary_password ||
      typeof data.student_code !== 'string' || !data.reset_at) {
    throw new Error(resetMessages.reset_unconfirmed)
  }
  return data
}

// Auth may have accepted the new password even if the subsequent RPC response
// was lost. In that case retry only the idempotent confirmation.
export class PasswordConfirmationPending extends Error {}

export async function confirmPasswordChange() {
  const { error } = await getClient().rpc('clear_must_change_password')
  if (!error) return
  if (error.message === 'password_change_required') {
    throw new Error('새 임시 비밀번호가 발급됐어요. 다시 로그인한 뒤 변경해 주세요.')
  }
  throw new PasswordConfirmationPending('새 비밀번호는 저장됐어요. 연결을 확인하고 변경 완료를 다시 확인해 주세요.')
}

export async function completeForcedPasswordChange(newPassword: string) {
  if (Array.from(newPassword).length < 6) throw new Error('비밀번호는 6자 이상이어야 해요.')
  const { error } = await getClient().auth.updateUser({ password: newPassword })
  if (error) {
    if (error.code === 'same_password') throw new Error('임시 비밀번호와 다른 새 비밀번호를 입력해 주세요.')
    if (error.code === 'reauthentication_needed' || error.code === 'session_not_found') {
      throw new Error('로그인 시간이 지났어요. 로그아웃 후 다시 로그인해 주세요.')
    }
    throw new Error(errorText(error))
  }
  await confirmPasswordChange()
}
export type StudentCodeChange = {
  student_id: string
  old_student_code: string
  student_code: string
  class_name: string
  display_name: string | null
}

const codeMessages: Record<string, string> = {
  unauthorized: resetMessages.unauthorized,
  teacher_required: '교사만 학생 학번을 수정할 수 있어요.',
  invalid_student: '학생 정보가 변경됐거나 수정할 수 없는 계정입니다. 명단을 새로고침해 주세요.',
  invalid_student_code: '학번 7자리와 학년(1~6), 반(01~99)을 확인해 주세요.',
  same_student_code: '현재 학번과 다른 학번을 입력해 주세요.',
  duplicate_student_code: '이미 등록된 학번입니다.',
  code_change_in_progress: '이미 학번 수정 요청이 처리 중입니다. 명단을 새로고침해 주세요.',
  code_change_unavailable: '학번 수정을 시작할 수 없어요. 학번 수정 SQL 설치를 확인해 주세요.',
  code_change_unconfirmed: '수정 결과를 확인하지 못했어요. 명단을 새로고침해 학번을 확인해 주세요.',
  missing_config: '학번 수정 함수의 서버 설정을 확인해 주세요.',
  profile_unavailable: resetMessages.profile_unavailable,
}

export async function updateStudentCode(studentId: string, newStudentCode: string): Promise<StudentCodeChange> {
  const { data, error } = await getClient().functions.invoke('update-student-code', {
    body: { student_id: studentId, new_student_code: newStudentCode },
    timeout: 30000,
  })
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response
    const payload = await response.json().catch(() => null)
    const code = payload?.error
    if (typeof code === 'string' && Object.hasOwn(codeMessages, code)) throw new Error(codeMessages[code])
    if (response.status === 401) throw new Error(codeMessages.unauthorized)
    if (response.status === 403) throw new Error(codeMessages.teacher_required)
    if (response.status === 409) throw new Error(codeMessages.duplicate_student_code)
    if (response.status === 404) throw new Error('학번 수정 함수 배포를 확인해 주세요.')
  }
  if (error || data?.student_id !== studentId || data.student_code !== newStudentCode ||
    typeof data.old_student_code !== 'string' || typeof data.class_name !== 'string') {
    throw new Error(codeMessages.code_change_unconfirmed)
  }
  return data
}
