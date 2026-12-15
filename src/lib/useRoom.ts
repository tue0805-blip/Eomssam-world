import { useCallback, useEffect, useState } from 'react'
import { errorText, getClient } from './supabase'

export type Room = {
  id: string
  pin: string
  quiz_set_id: string
  host_id: string
  status: 'waiting' | 'playing' | 'finished'
  current_question_index: number
  question_started_at: string | null
}
export type Player = { player_id: string; nickname: string; score: number; streak: number }

export function useRoom(pin: string) {
  const [room, setRoom] = useState<Room | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [playersError, setPlayersError] = useState('')
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])

  useEffect(() => {
    let cancelled = false
    const db = getClient()
    db.from('game_rooms').select('*').eq('pin', pin).maybeSingle<Room>().then(result => {
      if (cancelled) return
      if (!result.error) setRoom(result.data)
      setError(result.error ? errorText(result.error) : '')
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [pin, revision])

  const roomId = room?.id
  useEffect(() => {
    if (!roomId) return
    const db = getClient()
    let latest = 0
    let cancelled = false
    let timer: number | undefined
    let connected = false
    const loadPlayers = async () => {
      const request = ++latest
      const { data, error } = await db.from('room_players')
        .select('player_id,nickname,score,streak').eq('room_id', roomId)
        .order('score', { ascending: false }).order('joined_at')
      if (cancelled || request !== latest) return
      setPlayersError(error ? errorText(error) : '')
      if (data) setPlayers(data)
    }

    const sync = () => {
      refresh()
      void loadPlayers()
    }
    void loadPlayers()
    const channel = db.channel('room:' + roomId)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + roomId },
        () => refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: 'room_id=eq.' + roomId },
        () => {
          // Coalesce a classroom's simultaneous submissions into one leaderboard fetch.
          window.clearTimeout(timer)
          timer = window.setTimeout(loadPlayers, 150)
        })
      .subscribe(status => {
        connected = status === 'SUBSCRIBED'
        if (connected && !cancelled) sync()
      })
    const fallback = window.setInterval(() => { if (!connected) sync() }, 5000)
    window.addEventListener('focus', sync)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearInterval(fallback)
      window.removeEventListener('focus', sync)
      void db.removeChannel(channel)
    }
  }, [roomId, refresh])

  return { room, players, loading, error: error || playersError, refresh }
}
