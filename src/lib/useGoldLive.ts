import { useEffect, useState } from 'react'
import { useSound } from '../contexts/SoundContext'
import { finishGoldQuest, getGoldDeadline, type GoldEvent } from './goldQuestApi'
import { mergeEvents } from './goldLive'
import { getClient } from './supabase'
import type { Room } from './useRoom'

// A server sample anchors the display to a monotonic clock. Only PostgreSQL
// can end the game, even when a background tab wakes up after the deadline.
export function useGoldClock(room: Room, refresh: () => void, host: boolean) {
  const { id, ends_at, status } = room
  const [seconds, setSeconds] = useState<number | null>(null)
  const [clockError, setClockError] = useState(false)
  useEffect(() => {
    if (status !== 'playing' || !ends_at) return
    const end = ends_at
    let closed = false
    let syncing = false
    let finishing = false
    let deadline: number | undefined
    let nextCheck = 0
    let finishAt = Infinity
    const grace = host ? 100 : 1200 + Math.random() * 1800

    async function sync() {
      if (syncing || closed || !navigator.onLine) return
      syncing = true
      try {
        const result = await getGoldDeadline(end)
        if (closed) return
        deadline = result
        finishAt = deadline + grace
        setClockError(false)
        nextCheck = performance.now() + 30000
      } catch {
        if (!closed) setClockError(true)
        nextCheck = performance.now() + 2500
      } finally {
        syncing = false
      }
    }
    async function finish() {
      finishing = true
      try {
        await finishGoldQuest(id)
      } catch {
        // The DB may still have a fraction of a second left, or a request may
        // have been interrupted. Re-sample and reconcile; never force an early end.
        nextCheck = 0
      } finally {
        finishing = false
        finishAt = performance.now() + 3000
        if (!closed) refresh()
      }
    }
    function tick() {
      const now = performance.now()
      if (deadline !== undefined) setSeconds(Math.max(0, Math.ceil((deadline - now) / 1000)))
      if (now >= finishAt && !finishing && navigator.onLine) void finish()
      else if (now >= nextCheck && !finishing) void sync()
    }
    function resume() {
      if (!document.hidden) void sync()
    }
    tick()
    const timer = window.setInterval(tick, 200)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      closed = true
      window.clearInterval(timer)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [id, status, ends_at, host, refresh])
  return { seconds: status === 'finished' ? 0 : seconds, clockError }
}

// The host loads a rolling feed. Students receive only live notifications for
// their own attacks and never replay an old toast when refreshing a page.
export function useGoldEvents(room: Room, studentId?: string) {
  const { play } = useSound()
  const [events, setEvents] = useState<GoldEvent[]>([])
  const [alerts, setAlerts] = useState<GoldEvent[]>([])
  const [feedError, setFeedError] = useState(false)
  const { id, status } = room
  useEffect(() => {
    if (status !== 'playing') return
    const db = getClient()
    let closed = false
    let connected = false
    let failed = false
    let loading = false
    let pending = false
    const recent = new Set<string>()
    let lastMajor = -Infinity
    async function load() {
      if (studentId || closed || !navigator.onLine) return
      // The initial query can start before the subscription is acknowledged.
      // Read once more after joining to cover inserts in the intervening gap.
      if (loading) {
        pending = true
        return
      }
      loading = true
      const { data, error } = await db.from('room_events').select('*').eq('room_id', id)
        .order('created_at', { ascending: false }).limit(15).abortSignal(AbortSignal.timeout(8000))
      loading = false
      if (closed) return
      failed = !!error
      setFeedError(failed)
      if (data) setEvents(previous => mergeEvents(previous, data))
      if (pending) {
        pending = false
        void load()
      }
    }
    const channel = db.channel('gold-events:' + id)
      .on<GoldEvent>('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'room_events',
        filter: studentId ? 'target_player_id=eq.' + studentId : 'room_id=eq.' + id,
      }, ({ new: event }) => {
        if (closed || event.room_id !== id) return
        // The catch-up feed above is intentionally silent. Only live inserts
        // may make a sound, even when subscription and fetch results overlap.
        const attack = event.kind === 'steal' || event.kind === 'swap'
        if (!studentId) {
          setEvents(previous => mergeEvents(previous, [event]))
          if ((attack || event.kind === 'triple') && !recent.has(event.id)) {
            recent.add(event.id)
            const now = performance.now()
            if (now - lastMajor >= 1500) {
              lastMajor = now
              play(attack ? 'stealAlert' : 'chestJackpot')
            }
          }
        } else if (event.target_player_id === studentId && !recent.has(event.id)) {
          recent.add(event.id)
          setAlerts(previous => [...previous.slice(-2), event])
          if (attack) play('stealAlert')
        }
      })
      .subscribe(state => {
        connected = state === 'SUBSCRIBED'
        if (connected) void load()
      })
    void load()
    const fallback = window.setInterval(() => {
      if (!connected || failed) void load()
    }, 3000)
    window.addEventListener('focus', load)
    window.addEventListener('online', load)
    return () => {
      closed = true
      window.clearInterval(fallback)
      window.removeEventListener('focus', load)
      window.removeEventListener('online', load)
      void db.removeChannel(channel)
    }
  }, [id, studentId, status, play])
  const first = alerts[0]
  useEffect(() => {
    if (!first) return
    const timer = window.setTimeout(() => setAlerts(list => list.slice(1)), 3500)
    return () => window.clearTimeout(timer)
  }, [first])
  return { events, alerts, feedError }
}
