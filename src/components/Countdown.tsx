import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'
import { useCountdownSound } from '../contexts/SoundContext'
import { getClient } from '../lib/supabase'

export default function Countdown({ startedAt, seconds }: { startedAt: string | null; seconds: number }) {
  const [left, setLeft] = useState<number | null>(null)
  useCountdownSound(left)
  useEffect(() => {
    if (!startedAt) return
    let cancelled = false
    let timer: number | undefined
    setLeft(null)
    const requestStart = performance.now()
    getClient().rpc('room_clock').then(({ data, error }) => {
      if (cancelled || error || !data) return
      const end = (requestStart + performance.now()) / 2 + Date.parse(startedAt) + seconds * 1000 - Date.parse(data)
      const tick = () => {
        const remaining = Math.max(0, Math.ceil((end - performance.now()) / 1000))
        setLeft(remaining)
        if (!remaining) window.clearInterval(timer)
      }
      timer = window.setInterval(tick, 250)
      tick()
    })
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [startedAt, seconds])
  return (
    <span role="timer" className={'inline-flex items-center gap-2 font-black tabular-nums ' +
      (left !== null && left < 6 ? 'text-alert' : '')}>
      <Timer size="1em" />
      {left === null ? '제한 시간 ' + seconds + '초' : left === 0 ? '시간 종료' : left + '초'}
    </span>
  )
}
