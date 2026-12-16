import { useCallback, useEffect, useRef, useState } from 'react'
import { useUser } from './auth'
import { errorText, getClient } from './supabase'

export type Room = {
  id: string
  pin: string
  quiz_set_id: string
  host_id: string
  status: 'waiting' | 'playing' | 'revealed' | 'finished'
  current_question_index: number
  question_started_at: string | null
  submitted_count: number
}
export type Player = { player_id: string; nickname: string; score: number; streak: number }

export function useRoom(pin: string) {
  const userId = useUser()?.id
  const [room, setRoom] = useState<Room | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [loading, setLoading] = useState(true)
  const [kicked, setKicked] = useState(false)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(!navigator.onLine)
  const sync = useRef<() => void>(() => {})
  const refresh = useCallback(() => sync.current(), [])

  useEffect(() => {
    const db = getClient()
    let cancelled = false
    let connected = false
    let failed = false
    let pending = false
    let running = false
    let lastRead = 0
    let current: Room | null = null
    let channel: ReturnType<typeof db.channel> | undefined
    let timer: number | undefined

    function subscribe(id: string) {
      channel = db.channel('room:' + id)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + id },
          ({ new: row }) => {
            if (cancelled) return
            // One submission produces two change events. Only the counter needs updating mid-round.
            if (row.status === 'playing' && current?.status === 'playing' &&
                row.current_question_index === current.current_question_index) {
              if (current.host_id !== userId) return
              current = { ...current, submitted_count: Math.max(current.submitted_count, row.submitted_count) }
              setRoom(current)
            } else {
              void reload()
            }
          })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: 'room_id=eq.' + id },
          ({ new: row }) => {
            if (cancelled) return
            if ('player_id' in row && row.player_id === userId && row.kicked_at) setKicked(true)
            if (current?.status === 'playing') return
            window.clearTimeout(timer)
            timer = window.setTimeout(reload, 120)
          })
        .subscribe(status => {
          connected = status === 'SUBSCRIBED'
          if (connected) void reload()
        })
    }

    // Serialize reads and repeat after a change during a request, including on reconnect.
    async function reload(poll = false) {
      if (cancelled) return
      if (running) {
        pending = true
        return
      }
      running = true
      try {
        lastRead = performance.now()
        const result = await db.from('game_rooms')
          .select('id,pin,quiz_set_id,host_id,status,current_question_index,question_started_at,submitted_count')
          .eq('pin', pin).abortSignal(AbortSignal.timeout(10000)).maybeSingle<Room>()
        if (cancelled) return
        if (result.error) throw result.error
        const next = result.data
        if (!next) {
          if (current) setKicked(true)
          setRoom(null)
          setError('')
          return
        }
        const sameStep = current && next.status === current.status &&
          next.current_question_index === current.current_question_index &&
          next.question_started_at === current.question_started_at
        if (current && next.status === 'playing' && sameStep) {
          next.submitted_count = Math.max(next.submitted_count, current.submitted_count)
        }
        // Hide earlier ranks until the score snapshot for this reveal is ready.
        if ((next.status === 'revealed' || next.status === 'finished') && !sameStep) {
          setLoading(true)
          setPlayers([])
        }
        current = next
        // Identical fallback polls must not interrupt a slow student RPC.
        if (!poll || !sameStep || next.host_id === userId) setRoom(next)
        if (!channel) subscribe(next.id)
        if (next.status === 'playing' && next.host_id !== userId) {
          // Students have no roster access until the host reveals the answer.
          setPlayers([])
          failed = false
          setError('')
          return
        }
        const roster = await db.from('room_players')
          .select('player_id,nickname,score,streak,kicked_at').eq('room_id', next.id)
          .order('score', { ascending: false }).order('joined_at').order('player_id')
          .abortSignal(AbortSignal.timeout(10000))
        if (cancelled) return
        if (roster.error) throw roster.error
        if (roster.data.some(p => p.player_id === userId && p.kicked_at)) setKicked(true)
        setPlayers(roster.data.filter(p => !p.kicked_at))
        failed = false
        setError('')
      } catch (err) {
        failed = true
        if (!cancelled) setError(errorText(err))
      } finally {
        running = false
        if (!cancelled) setLoading(false)
        if (pending) {
          pending = false
          void reload()
        }
      }
    }

    sync.current = reload
    void reload()
    // A suspended mobile tab can miss events without closing its socket.
    function resume() {
      setOffline(!navigator.onLine)
      if (navigator.onLine && !document.hidden) void reload()
    }
    const fallback = window.setInterval(() => {
      if (!navigator.onLine || document.hidden || running) return
      if (failed || (current?.status !== 'finished' && (!connected || performance.now() - lastRead > 20000))) {
        void reload(true)
      }
    }, 2000)
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    window.addEventListener('offline', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearInterval(fallback)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', resume)
      document.removeEventListener('visibilitychange', resume)
      if (channel) void db.removeChannel(channel)
    }
  }, [pin, userId])

  return { room, players, loading, error, refresh, kicked, offline }
}
