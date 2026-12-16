import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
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

export function useCreateRoom() {
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  async function createRoom(quizId: string) {
    if (!quizId || creating) return
    setCreating(true)
    setError('')
    const result = await getClient().rpc('create_game_room', { p_quiz_set_id: quizId })
    if (!result.error && /^\d{6}$/.test(result.data)) {
      navigate('/teacher/room/' + result.data)
      return
    }
    setError(errorText(result.error))
    setCreating(false)
  }
  return { creating, createRoom, error }
}
