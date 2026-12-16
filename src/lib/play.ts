import { useEffect, useState } from 'react'
import { errorText, getClient } from './supabase'
import type { Room } from './useRoom'

export const stage = {
  waiting: 'waiting', playing: 'question', revealed: 'leaderboard', finished: 'finished',
} as const

type Question = {
  id: string
  prompt: string
  options: string[]
  time_limit_seconds: number
  question_started_at: string
  server_time: string
}

export type Summary = {
  status: 'revealed' | 'finished'
  current_question_index: number
  nickname: string
  player_count: number
  rank: number
  score: number
  streak: number
  correct_count: number
  question_count: number
  marks: (boolean | null)[]
  prompt: string | null
  selected_text: string | null
  is_correct: boolean | null
  points: number | null
}

export async function readRound(room: Room, signal: AbortSignal) {
  const db = getClient()
  const args = { p_room_id: room.id }
  const start = performance.now()
  const [active, prior] = await Promise.all([
    db.rpc('get_active_question', args).abortSignal(signal).maybeSingle<Question>()
      .then(result => ({ ...result, midpoint: (start + performance.now()) / 2 })),
    db.rpc('has_submitted', args).abortSignal(signal),
  ])
  if (active.error) throw active.error
  if (prior.error) throw prior.error
  const question = active.data
  if (question && room.question_started_at &&
      Date.parse(question.question_started_at) !== Date.parse(room.question_started_at)) return null

  // Anchor the server's remaining time to a monotonic clock, independent of device clock skew.
  const deadline = question ? active.midpoint + question.time_limit_seconds * 1000 +
    Date.parse(question.question_started_at) - Date.parse(question.server_time) : 0
  return { question, deadline, submitted: Boolean(prior.data) }
}

export async function readSummary(room: Room, signal: AbortSignal): Promise<Summary | null> {
  const { data, error } = await getClient().rpc('get_player_summary', { p_room_id: room.id })
    .abortSignal(signal)
  if (error || !data) throw error
  if (data.status !== room.status || data.current_question_index !== room.current_question_index) return null
  return data
}

export type PlayProps = { room: Room; refresh: () => void }

// A new room snapshot (including reconnects) revalidates the current screen.
// Only retry reads. If a write loses its response, check for a stored submission first.
export function useSnapshot<T>({ room, refresh }: PlayProps, read: (room: Room, signal: AbortSignal) => Promise<T | null>) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  function recheck() {
    setData(undefined)
    setRetry(n => n + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    async function load() {
      try {
        const timeout = AbortSignal.timeout(8000)
        // Older mobile Safari supports timeout(), but not any().
        const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([controller.signal, timeout]) : timeout
        const result = await read(room, signal)
        if (controller.signal.aborted) return
        if (result === null) {
          // The host advanced between reading the room and reading the RPC.
          refresh()
          return
        }
        setData(result)
        setError('')
      } catch (err) {
        if (controller.signal.aborted) return
        setError(errorText(err))
        timer = window.setTimeout(load, 2500)
      }
    }
    void load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [room, refresh, read, retry])
  return { data, error, recheck }
}
