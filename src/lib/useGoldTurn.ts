import { useCallback, useEffect, useRef, useState } from 'react'
import {
  expireChestTarget, getNextGoldQuestion, openGoldChest, resolveChestTarget, submitGoldAnswer,
  type GoldStep, type OpenChests,
} from './goldQuestApi'
import { errorText } from './supabase'

type Turn = GoldStep | { state: 'wrong' } | { state: 'timed_out' } |
  (OpenChests & { state: 'resolved'; delta: number; target?: string })
type Request = () => Promise<Turn>

export function useGoldTurn(roomId: string, refresh: () => void) {
  const [step, setStep] = useState<Turn>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const generation = useRef(0)

  // A synchronous lock also covers two taps before React commits a render.
  // A late response can never replace the screen after unmount or expiry.
  const run = useCallback(async (request?: Request) => {
    if (pending.current || !navigator.onLine) return
    const token = generation.current
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const next = await (request ? request() : getNextGoldQuestion(roomId))
      if (generation.current !== token) return
      setStep(next)
      if (next.state === 'resolved' || next.state === 'finished') refresh()
    } catch (err) {
      if (generation.current !== token) return
      setStep(undefined)
      setError(errorText(err))
      refresh()
    } finally {
      if (generation.current === token) {
        pending.current = false
        setBusy(false)
      }
    }
  }, [roomId, refresh])

  useEffect(() => {
    void run()
    return () => {
      generation.current++
      pending.current = false
    }
  }, [run])

  useEffect(() => {
    if (step?.state === 'wrong' || step?.state === 'timed_out') {
      const timer = window.setTimeout(() => void run(), step.state === 'wrong' ? 1200 : 1500)
      return () => window.clearTimeout(timer)
    }
    if (error && !busy) {
      // Reconcile a possibly committed write via get_next_gold_question.
      // Never repeat a random draw, an answer, or a transfer here.
      const timer = window.setTimeout(() => void run(), 1700)
      return () => window.clearTimeout(timer)
    }
  }, [step, error, busy, run])

  const expire = useCallback((offerId: string) => run(async () => {
    const result = await expireChestTarget(offerId)
    // The latency estimate can be slightly early. Resync the same deadline.
    return result.expired ? { state: 'timed_out' } : getNextGoldQuestion(roomId)
  }), [roomId, run])

  useEffect(() => {
    if (step?.state !== 'pick_target' || step.deadline === null || busy) return
    const timer = window.setTimeout(() => void expire(step.offer_id), Math.max(0, step.deadline - performance.now()))
    return () => window.clearTimeout(timer)
  }, [step, busy, expire])

  useEffect(() => {
    const resume = () => {
      if (document.hidden || step?.state === 'resolved' || step?.state === 'finished') return
      if (step?.state === 'pick_target' && step.deadline !== null && performance.now() >= step.deadline) {
        void expire(step.offer_id)
      } else void run()
    }
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [run, step, expire])

  function answer(index: number) {
    if (step?.state !== 'question') return
    void run(async () => {
      const result = await submitGoldAnswer(roomId, step.attempt_id, index)
      return result.is_correct
        ? { state: 'choose_chest', offer_id: result.offer_id, status: 'pending' }
        : { state: 'wrong' }
    })
  }
  function open(index: number) {
    if (step?.state !== 'choose_chest') return
    void run(async () => {
      const offer = await openGoldChest(roomId, step.offer_id, index)
      return offer.status === 'awaiting_target'
        ? { ...offer, state: 'pick_target', status: 'awaiting_target' }
        : { ...offer, state: 'resolved', delta: offer.gold_delta }
    })
  }
  function target(id: string, nickname: string) {
    if (step?.state !== 'pick_target') return
    if (step.deadline !== null && performance.now() >= step.deadline) {
      void expire(step.offer_id)
      return
    }
    void run(async () => {
      const result = await resolveChestTarget(roomId, step.offer_id, id)
      if (result.timed_out) return { state: 'timed_out' }
      return { ...step, state: 'resolved', target: nickname, delta: result.gold_delta }
    })
  }
  return { step, busy, error, answer, open, target, next: () => void run() }
}
