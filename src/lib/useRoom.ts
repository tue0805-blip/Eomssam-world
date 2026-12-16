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
  const sync = useRef<() => void>(() => {})
  const refresh = useCallback(() => sync.current(), [])

  useEffect(() => {
    const db = getClient()
    let cancelled = false
    let connected = false
    let failed = false
    let pending = false
    let running = false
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
    async function reload() {
      if (cancelled) return
      if (running) {
        pending = true
        return
      }
      running = true
      try {
        const result = await db.from('game_rooms').select('*').eq('pin', pin).maybeSingle<Room>()
        if (cancelled) return
        if (result.error) throw result.error
        const next = result.data
        if (!next) {
          if (current) setKicked(true)
          setRoom(null)
          setError('')
          return
        }
        if (next.status === 'playing' && current?.status === 'playing' &&
            next.current_question_index === current.current_question_index) {
          next.submitted_count = Math.max(next.submitted_count, current.submitted_count)
        }
        // Hide earlier ranks until the score snapshot for this reveal is ready.
        if ((next.status === 'revealed' || next.status === 'finished') &&
            (next.status !== current?.status || next.current_question_index !== current.current_question_index)) {
          setLoading(true)
        }
        current = next
        setRoom(next)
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
    const fallback = window.setInterval(() => { if (!connected || failed) void reload() }, 5000)
    window.addEventListener('focus', reload)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearInterval(fallback)
      window.removeEventListener('focus', reload)
      if (channel) void db.removeChannel(channel)
    }
  }, [pin, userId])

  return { room, players, loading, error, refresh, kicked }
}
