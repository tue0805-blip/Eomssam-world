import type { AvatarId } from '../components/pixel/PixelAvatars'

export type ApprovalStatus = 'pending' | 'approved' | 'rejected'
export type Profile = {
  id: string
  role: 'teacher' | 'student'
  student_code: string | null
  display_name: string | null
  class_name: string | null
  avatar_id: AvatarId
  approval_status: ApprovalStatus
  must_change_password: boolean
  password_reset_at: string | null
  privacy_agreed_at: string | null
  rejection_reason: string | null
  created_at: string
}

export function studentInfo(code: string) {
  if (!/^\d{7}$/.test(code)) return null
  const className = code[2] + '학년 ' + Number(code.slice(3, 5)) + '반'
  return { className, description: '20' + code.slice(0, 2) + '년 ' + className + ' ' + Number(code.slice(5)) + '번' }
}

export const studentEmail = (code: string) => code + '@student.eomssam.local'
export const cleanName = (name: string) => name.replace(/\s+/gu, '')
export function validName(name: string) {
  const chars = Array.from(cleanName(name))
  return chars.length >= 2 && chars.length <= 10 && !/\p{Cc}/u.test(chars.join(''))
}

export function registrationMeta(code: string, name: string, agreed: boolean) {
  const info = studentInfo(code)
  if (!info) throw new Error('invalid_student_code')
  if (!validName(name)) throw new Error('invalid_student_name')
  if (!agreed) throw new Error('privacy_required')
  return {
    student_code: code, display_name: cleanName(name), class_name: info.className,
    privacy_agreed: true, privacy_consent_version: 'v1',
  }
}
