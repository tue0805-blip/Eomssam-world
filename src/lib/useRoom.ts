import { useCallback, useEffect, useRef, useState } from 'react'
import type { AvatarId } from '../components/pixel/PixelAvatars'
import { useUser } from './auth'
import { errorText, getClient } from './supabase'
import { getStudentRoomRoster } from './studentRoomsApi'
import { goldRank } from './goldLive'

export type Room = {
  id: string
  pin: string
  quiz_set_id: string
  host_id: string
  host_type: 'student' | 'teacher'
  max_players: number
  allowed_grade_key: string | null
  student_cancelled: boolean
  starting_energy: number
  game_mode: 'classic' | 'gold_quest' | 'battle_royale'
  shuffle_choices: boolean
  steal_swap_timeout_sec: number
  duration_sec: number
  allow_steal_swap: boolean
  ends_at: string | null
  status: 'waiting' | 'playing' | 'revealed' | 'finished'
  current_question_index: number
  question_started_at: string | null
  submitted_count: number
}
export type Player = {
  avatar_id: AvatarId; final_rank: number | null; xp_awarded: number | null
  player_id: string; nickname: string; score: number; streak: number
  gold: number; correct_count: number; wrong_count: number; joined_at: string
}
type PlayerRow = Player & { kicked_at: string | null }

export function useRoom(pin: string) {
  const userId = useUser()?.id
  const [room, setRoom] = useState<Room | null>(null)
  const [quizTitle, setQuizTitle] = useState('')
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
    const changes = new Map<string, PlayerRow>()
    let channel: ReturnType<typeof db.channel> | undefined
    let timer: number | undefined

    function schedule() {
      if (cancelled || timer !== undefined) return
      timer = window.setTimeout(() => { timer = undefined; void reload() }, 140)
    }

    function subscribe(id: string) {
      channel = db.channel('room:' + id)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + id },
          ({ new: row }) => {
            if (cancelled) return
            // One submission produces two change events. Only the counter needs updating mid-round.
            if (row.status === 'playing' && current?.status === 'playing' && current.game_mode !== 'gold_quest' &&
                row.current_question_index === current.current_question_index) {
              if (current.host_type === 'student' || current.host_id !== userId) return
              current = { ...current, submitted_count: Math.max(current.submitted_count, row.submitted_count) }
              setRoom(current)
            } else if (current?.host_type === 'student' && row.status === 'waiting') {
              schedule()
            } else {
              void reload()
            }
          })
      if (current?.host_type === 'student') {
        // A kicked member immediately loses room SELECT. The grade-scoped
        // signal still reaches their lobby without publishing any names.
        if (current.status === 'waiting') channel.on('postgres_changes',
          { event: '*', schema: 'public', table: 'student_room_updates' },
          () => { if (current?.status === 'waiting') schedule() })
        if (current.game_mode === 'gold_quest') channel.on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'room_events', filter: 'room_id=eq.' + id }, schedule)
      } else {
        channel.on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: 'room_id=eq.' + id },
          ({ new: row }) => {
            if (cancelled) return
            if ('player_id' in row && row.player_id === userId && row.kicked_at) setKicked(true)
            if (current?.game_mode === 'gold_quest' && current.status === 'playing' && 'player_id' in row) {
              // Realtime delivers both sides of a swap. Do not refetch the whole class per event.
              const updated = row as PlayerRow
              if (running) changes.set(updated.player_id, updated)
              setPlayers(list => updated.kicked_at
                ? list.filter(p => p.player_id !== updated.player_id)
                : list.map(p => p.player_id === updated.player_id ? updated : p).sort(goldRank))
              return
            }
            if (current?.status === 'playing') return
            schedule()
          })
      }
      channel.subscribe(status => {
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
      changes.clear()
      try {
        lastRead = performance.now()
        const result = await db.from('game_rooms')
          .select('id,pin,quiz_set_id,host_id,host_type,allowed_grade_key,max_players,student_cancelled,starting_energy,status,current_question_index,question_started_at,submitted_count,game_mode,shuffle_choices,steal_swap_timeout_sec,duration_sec,allow_steal_swap,ends_at')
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
        // Battle has its own atomic snapshots, including the masked student
        // roster. Its live controller takes over once the PIN is resolved.
        const studentRoom = next.host_type === 'student'
        if (next.game_mode === 'battle_royale' && (!studentRoom || next.status !== 'waiting')) {
          current = next
          if (studentRoom && !channel) subscribe(next.id)
          setRoom(next)
          setError('')
          failed = false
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
        const gold = next.game_mode === 'gold_quest'
        if (!gold && next.status === 'playing' && (studentRoom || next.host_id !== userId)) {
          // Students have no roster access until the host reveals the answer.
          setPlayers([])
          failed = false
          setError('')
          return
        }
        if (studentRoom) {
          const roster = await getStudentRoomRoster(next.id)
          if (cancelled) return
          const snapshot = roster.players
          if (next.status === 'finished') snapshot.sort((a, b) => (a.final_rank ?? Infinity) - (b.final_rank ?? Infinity))
          else if (gold) snapshot.sort(goldRank)
          setQuizTitle(roster.quiz_title)
          setPlayers(snapshot)
          failed = false
          setError('')
          return
        }
        const roster = await db.from('room_players')
          .select('player_id,nickname,avatar_id,final_rank,xp_awarded,score,streak,kicked_at,joined_at,gold,correct_count,wrong_count').eq('room_id', next.id)
          .order(gold ? 'gold' : 'score', { ascending: false }).order('joined_at').order('player_id')
          .abortSignal(AbortSignal.timeout(10000))
        if (cancelled) return
        if (roster.error) throw roster.error
        if (roster.data.some(p => p.player_id === userId && p.kicked_at)) setKicked(true)
        // A finished room's final DB snapshot supersedes any in-flight updates.
        const snapshot = roster.data.map(p => next.status === 'playing' ? changes.get(p.player_id) ?? p : p)
          .filter(p => !p.kicked_at)
        if (next.status === 'finished') {
          snapshot.sort((a, b) => (a.final_rank ?? Infinity) - (b.final_rank ?? Infinity))
        } else if (gold) snapshot.sort(goldRank)
        setPlayers(snapshot)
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
      if ((current?.game_mode !== 'battle_royale' || current.host_type === 'student') && navigator.onLine && !document.hidden) void reload()
    }
    const fallback = window.setInterval(() => {
      if ((current?.game_mode === 'battle_royale' && current.host_type !== 'student') || !navigator.onLine || document.hidden || running) return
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

  return { room, quizTitle, players, loading, error, refresh, kicked, offline }
}
