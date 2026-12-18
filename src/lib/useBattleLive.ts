import { useCallback, useEffect, useRef, useState } from 'react'
import type { BattleArena, BattleState } from './battleRoyaleApi'
import { stepDelay } from './battle'
import { errorText, getClient } from './supabase'

type Snapshot = BattleArena | BattleState
export type Sample<T> = { data: T; deadline: number; presentedAt: number }

// Realtime is an invalidation signal. Only the role-appropriate RPC snapshot
// drives the display, so a late packet can never reopen a resolved question.
export function useBattleLive<T extends Snapshot>(roomId: string, read: (roomId: string) => Promise<T>) {
  const [sample, setSample] = useState<Sample<T>>()
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(!navigator.onLine)
  const [removed, setRemoved] = useState(false)
  const reload = useRef<() => void>(() => {})
  const refresh = useCallback(() => reload.current(), [])

  useEffect(() => {
    const db = getClient()
    let current: T | undefined
    let closed = false
    let connected = false
    let running = false
    let pending = false
    let failed = false
    let lastRead = 0
    let timer: number | undefined

    async function load() {
      if (closed || !navigator.onLine) return
      if (running) { pending = true; return }
      running = true
      const start = performance.now()
      try {
        const data = await read(roomId)
        if (closed) return
        lastRead = performance.now()
        const midpoint = (start + lastRead) / 2
        const deadline = data.round_ends_at
          ? midpoint + Date.parse(data.round_ends_at) - Date.parse(data.server_time) : Infinity
        const same = current?.battle_round === data.battle_round && current.battle_phase === data.battle_phase
        current = data
        const received = lastRead
        setSample(prev => ({ data, deadline, presentedAt: same && prev ? prev.presentedAt : received }))
        setError('')
        failed = false
      } catch (err) {
        if (closed) return
        failed = true
        if ((err as { message?: string })?.message === 'not_a_player') setRemoved(true)
        setError(errorText(err))
      } finally {
        running = false
        if (pending) { pending = false; void load() }
      }
    }
    function schedule() {
      if (closed || timer !== undefined) return
      timer = window.setTimeout(() => { timer = undefined; void load() }, 90)
    }
    function resume() {
      setOffline(!navigator.onLine)
      if (!document.hidden) void load()
    }
    reload.current = load
    const filter = 'room_id=eq.' + roomId
    const channel = db.channel('battle:' + roomId)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + roomId },
        ({ new: row }) => {
          if (row.battle_round !== current?.battle_round || row.battle_phase !== current?.battle_phase ||
              current?.battle_phase === 'lobby' || (current && 'matches' in current)) schedule()
        })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter }, () => {
        if (current?.battle_phase === 'lobby') schedule()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'battle_matches', filter },
        ({ new: row }) => {
          if (!current || 'matches' in current || current.is_spectator || ('id' in row && row.id === current.match?.id)) schedule()
        })
      .subscribe(status => {
        connected = status === 'SUBSCRIBED'
        if (connected) schedule()
      })
    void load()
    const check = window.setInterval(() => {
      if (document.hidden || running || !navigator.onLine || current?.status === 'finished') return
      if (failed || !connected || performance.now() - lastRead > 5000) void load()
    }, 1500)
    window.addEventListener('online', resume)
    window.addEventListener('offline', resume)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      closed = true
      window.clearInterval(check)
      window.clearTimeout(timer)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', resume)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
      void db.removeChannel(channel)
    }
  }, [roomId, read])
  return { sample, error, offline, removed, refresh }
}

export function useBattleClock({ data, deadline, presentedAt }: Sample<Snapshot>) {
  const [now, setNow] = useState(() => performance.now())
  const phase = data.battle_phase
  const round = data.battle_round
  useEffect(() => {
    // Stop rendering the whole board when a manual step is waiting for the host.
    const until = phase === 'question' ? deadline + 1000 : presentedAt + stepDelay(phase)
    let timer: number | undefined
    function tick() {
      const time = performance.now()
      setNow(time)
      if (time <= until) timer = window.setTimeout(tick, 100)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [round, phase, deadline, presentedAt])
  const remainingMs = deadline - now
  const seconds = phase === 'question' ? Math.max(0, Math.ceil(remainingMs / 1000)) : null
  const duration = data.question?.time_limit_sec ?? 1
  const percent = Math.min(100, Math.max(0, remainingMs / (duration * 10)))
  const nextIn = Math.max(0, Math.ceil((presentedAt + stepDelay(phase) - now) / 1000))
  return { seconds, percent, remainingMs, nextIn }
}
