import { useCallback, useEffect, useRef, useState } from 'react'
import { useUser } from './auth'
import { errorText, getClient } from './supabase'
import { getGradeStudentRooms, getStudentRoomSettings, type StudentRoomCard, type StudentRoomSettings } from './studentRoomsApi'

type Lounge = { rooms: StudentRoomCard[]; settings: StudentRoomSettings }

export function useStudentRooms() {
  const [data, setData] = useState<Lounge>()
  const [error, setError] = useState('')
  const userId = useUser()?.id
  const reload = useRef<() => void>(() => {})
  const refresh = useCallback(() => reload.current(), [])

  useEffect(() => {
    let stopped = false
    let pending = false
    let loading = false
    let timer: number | undefined
    async function read() {
      if (stopped) return
      if (loading) {
        pending = true
        return
      }
      loading = true
      try {
        const signal = AbortSignal.timeout(10000)
        const [rooms, settings] = await Promise.all([getGradeStudentRooms(signal), getStudentRoomSettings(signal)])
        if (!stopped) {
          setData({ rooms, settings })
          setError('')
        }
      } catch (err) {
        if (!stopped) {
          setData(undefined)
          setError(errorText(err))
        }
      } finally {
        loading = false
        if (pending) {
          pending = false
          void read()
        }
      }
    }
    function request() {
      if (document.hidden || stopped || timer !== undefined) return
      timer = window.setTimeout(() => { timer = undefined; void read() }, 180)
    }

    reload.current = read
    const db = getClient()
    // The grade-scoped signal covers changes to rooms hidden by membership RLS.
    // Never put Realtime payloads into the list. Only the RPC projects names.
    const channel = db.channel('student-lounge')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'student_room_updates' }, request)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'platform_settings' }, request)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_rooms', filter: 'host_type=eq.student' },
        ({ new: row }) => { if (!('status' in row) || row.status !== 'playing') request() })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_players', filter: 'player_id=eq.' + userId }, request)
      .subscribe(status => { if (status === 'SUBSCRIBED') request() })
    void read()
    const fallback = window.setInterval(request, 15000)
    window.addEventListener('online', request)
    document.addEventListener('visibilitychange', request)
    return () => {
      stopped = true
      window.clearInterval(fallback)
      window.clearTimeout(timer)
      window.removeEventListener('online', request)
      document.removeEventListener('visibilitychange', request)
      void db.removeChannel(channel)
    }
  }, [userId])
  return { data, error, refresh }
}
