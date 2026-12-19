import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText, getClient } from './supabase'
import { getOmokLobby, getOmokRoom } from './omokApi'

// Realtime events invalidate the view. Re-read the authorized projection after
// commit, including the final XP, rather than painting intermediate row updates.
function useOmokFeed<T>(read: () => Promise<T>, pin?: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const reload = useRef<() => void>(() => {})
  const refresh = useCallback(() => reload.current(), [])

  useEffect(() => {
    let alive = true
    let pending = false
    let busy = false
    let timer: number | undefined
    let subscribed = false
    async function load() {
      if (!alive) return
      if (busy) { pending = true; return }
      busy = true
      try {
        const value = await read()
        if (alive) { setData(value); setError('') }
      } catch (err) {
        if (alive) {
          // A failed authorization check invalidates any previously visible roster.
          if ((err as { code?: string })?.code === 'P0001') setData(undefined)
          setError(errorText(err))
        }
      } finally {
        busy = false
        if (pending) { pending = false; void load() }
      }
    }
    function request() {
      if (!alive || document.hidden || timer !== undefined) return
      timer = window.setTimeout(() => { timer = undefined; void load() }, pin ? 40 : 160)
    }
    reload.current = load
    const db = getClient()
    const channel = db.channel('omok-' + (pin ?? 'lobby'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'omok_rooms',
        ...(pin ? { filter: 'pin_code=eq.' + pin } : {}) }, request)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'platform_settings' }, request)
    if (!pin) channel.on('postgres_changes', { event: '*', schema: 'public', table: 'student_room_updates' }, request)
    channel.subscribe(status => {
      subscribed = status === 'SUBSCRIBED'
      if (subscribed) request()
    })
    void load()
    window.addEventListener('online', request)
    document.addEventListener('visibilitychange', request)
    let tick = 0
    const fallback = window.setInterval(() => {
      if (++tick % (pin ? 4 : 6) === 0 || !subscribed) request()
    }, 2200)
    return () => {
      alive = false
      window.clearTimeout(timer)
      window.clearInterval(fallback)
      window.removeEventListener('online', request)
      document.removeEventListener('visibilitychange', request)
      void db.removeChannel(channel)
    }
  }, [read, pin])
  return { data, error, refresh }
}

export const useOmokLobby = () => useOmokFeed(getOmokLobby)

export function useOmokRoom(pin: string) {
  const read = useCallback(() => getOmokRoom(pin), [pin])
  return useOmokFeed(read, pin)
}
