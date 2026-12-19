import { useEffect, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { tickStudentRoom } from './studentRoomsApi'
import type { Room } from './useRoom'

// Timers belong to the room, not to a question component (the host may have
// submitted, been eliminated, or reloaded). The DB decides which action is due.
export function useStudentHost(room: Room | null, userId: string, refresh: () => void) {
  const hosting = room?.host_type === 'student' && room.host_id === userId && room.status !== 'finished'
  // useGoldClock already samples server time and finishes Gold at ends_at.
  const roomId = hosting && room.status !== 'waiting' && room.game_mode !== 'gold_quest' ? room.id : null
  const [delayed, setDelayed] = useState(false)

  // Header links and browser history do not fire beforeunload in the SPA.
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    hosting && currentLocation.pathname !== nextLocation.pathname &&
    nextLocation.state?.closedRoom !== room.id)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!hosting || window.confirm('방장이 나가면 자동 진행이 멈출 수 있습니다. 방을 나갈까요?')) blocker.proceed()
    else blocker.reset()
  }, [blocker, hosting])

  useEffect(() => {
    if (!hosting) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hosting])

  useEffect(() => {
    if (!roomId) return
    const id = roomId
    let active = true
    let running = false
    let timer: number
    async function check() {
      if (!active || running) return
      window.clearTimeout(timer)
      running = true
      let retry = 650
      try {
        const advanced = await tickStudentRoom(id)
        if (active) {
          if (advanced) refresh()
          setDelayed(false)
        }
      } catch {
        if (active) {
          setDelayed(true)
          refresh()
          retry = 2000
        }
      } finally {
        running = false
        if (active) timer = window.setTimeout(check, retry)
      }
    }
    void check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [roomId, refresh])
  return !!roomId && delayed
}
