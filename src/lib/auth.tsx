import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { configured, errorText, getClient, getRole } from './supabase'

const UserContext = createContext<User | null>(null)
export const useUser = () => useContext(UserContext)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(configured ? undefined : null)

  useEffect(() => {
    if (!configured) return
    const { data } = getClient().auth.onAuthStateChange((_, session) => setUser(session?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  if (user === undefined) return <p className="m-auto" role="status">로그인 확인 중…</p>
  return <UserContext.Provider value={user}>{children}</UserContext.Provider>
}

type Profile = { id: string; role: 'teacher' | 'student' } | { id: string; role: 'error'; message: string }

export function useProfile() {
  const userId = useUser()?.id
  const [profile, setProfile] = useState<Profile>()
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    getRole(userId).then(role => {
      if (!cancelled) setProfile({ id: userId, role })
    }).catch(err => {
      if (!cancelled) setProfile({ id: userId, role: 'error', message: errorText(err) })
    })
    return () => { cancelled = true }
  }, [userId])
  return profile?.id === userId ? profile : undefined
}

export async function signOut() {
  const { error } = await getClient().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function login(role: 'teacher' | 'student', id: string, password: string) {
  // The prefix meets Auth's minimum length. It is public and adds no entropy.
  const credentials = role === 'teacher'
    ? { email: id.trim(), password }
    : { email: id.trim().toLowerCase() + '@student.local', password: 'QuizPop-' + password }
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
  // Never put a student's email or school ID on the room leaderboard.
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
