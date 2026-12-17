import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createGoldRoom } from './goldQuestApi'
import { errorText, getClient } from './supabase'

export type QuizSummary = { id: string; title: string; questions: { count: number }[] }

export function useQuizzes() {
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(n => n + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    getClient().from('quiz_sets').select('id,title,questions(count)')
      .eq('archived', false).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return
        setQuizzes(data ?? [])
        setError(error ? errorText(error) : '')
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [revision])
  return { quizzes, error, loading, refresh }
}

type GoldSettings = { durationSec: number; allowStealSwap: boolean }

async function createClassicRoom(quizId: string) {
  const { data, error } = await getClient().rpc('create_game_room', { p_quiz_set_id: quizId })
    .abortSignal(AbortSignal.timeout(10000))
  if (error) throw error
  return data
}

export function useCreateRoom() {
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  async function createRoom(quizId: string, gold?: GoldSettings) {
    if (!quizId || creating) return
    setCreating(true)
    setError('')
    try {
      const pin = gold
        ? await createGoldRoom(quizId, gold.durationSec, gold.allowStealSwap)
        : await createClassicRoom(quizId)
      if (!/^\d{6}$/.test(pin)) throw new Error('pin_unavailable')
      await navigate('/teacher/room/' + pin)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setCreating(false)
    }
  }
  return { creating, createRoom, error }
}
