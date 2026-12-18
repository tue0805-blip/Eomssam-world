import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { configured, getClient, getRole } from './supabase'
import { registrationMeta, studentEmail } from './student'
import { useProfiles } from './useProfiles'

const ProfileContext = createContext<ReturnType<typeof useProfiles> | null>(null)
const UserContext = createContext<User | null>(null)
export const useUser = () => useContext(UserContext)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(configured ? undefined : null)

  const profiles = useProfiles(user && !user.is_anonymous ? user.id : undefined)

  useEffect(() => {
    if (!configured) return
    const { data } = getClient().auth.onAuthStateChange((_, session) => setUser(session?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  if (user === undefined) return <p className="m-auto" role="status">로그인 확인 중…</p>
  return (
    <UserContext.Provider value={user}>
      <ProfileContext.Provider value={profiles}>{children}</ProfileContext.Provider>
    </UserContext.Provider>
  )
}

export function useProfile() {
  const { rows, ...state } = useContext(ProfileContext)!
  return { ...state, profile: rows?.[0] }
}

export async function registerStudent(code: string, name: string, password: string, agreed: boolean) {
  if (Array.from(password).length < 6) throw new Error('weak_password')
  const { data, error } = await getClient().auth.signUp({
    email: studentEmail(code), password, options: { data: registrationMeta(code, name, agreed) },
  })
  if (error) {
    if (error.code === 'unexpected_failure' || error.code === '23505') throw new Error('signup_failed')
    throw error
  }
  if (data.user?.identities?.length === 0) throw new Error('user_already_exists')
  if (!data.session) throw new Error('student_confirmation_required')
}

export async function signOut() {
  const { error } = await getClient().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function login(
  role: 'teacher' | 'student', id: string, password: string, mode: 'password' | 'legacy' | 'corrected_pin' = 'password',
) {
  // A code correction moves a legacy account to the current email domain
  // without changing its PIN. Submit once to the explicitly selected domain.
  const credentials = { email: id.trim(), password }
  if (role === 'student') {
    credentials.email = mode === 'legacy' ? id.trim().toLowerCase() + '@student.local' : studentEmail(id.trim())
    if (mode !== 'password' && /^\d{4}$/.test(password)) credentials.password = 'QuizPop-' + password
  }
  const { data, error } = await getClient().auth.signInWithPassword(credentials)
  if (error) throw error
  if (await getRole(data.user.id) !== role) {
    await signOut()
    throw new Error(role + '_required')
  }
}

export async function joinRoom(pin: string, nickname: string) {
  const client = getClient()
  const { data, error } = await client.auth.getSession()
  if (error) throw error
  // Registered names are enforced in join_room. Older accounts keep their fallback nickname.
  const user = data.session?.user
  const displayName = user && !user.is_anonymous ? '퀴즈별 ' + user.id.slice(0, 5) : nickname.trim()
  if (!displayName) throw new Error('invalid_nickname')
  if (!data.session) {
    const result = await client.auth.signInAnonymously()
    if (result.error) throw result.error
  }
  const result = await client.rpc('join_room', { p_pin: pin, p_nickname: displayName })
  if (result.error) throw result.error
}
