import { useEffect, useRef, useState } from 'react'
import { useSound } from '../contexts/SoundContext'
import { useProfile, useUser } from '../lib/auth'
import { readExplorer } from '../lib/explorer'
import { getRpgLevel } from '../lib/rpgLevel'
import { audioRunning } from '../lib/retroSfx'
import { AVATAR_CATALOG, PixelAvatar } from './pixel/PixelAvatars'
import { PixelCrown } from './pixel/PixelIcons'

// Keep a per-user fallback if storage is unavailable. Never lower the watermark
// when a delayed profile snapshot arrives after settlement.
const seen = new Map<string, number>()
function recordLevel(id: string, level: number, baseline: number) {
  const key = 'eomssam_last_level_' + id
  let previous = seen.get(id) ?? 0
  try {
    const stored = Number(localStorage.getItem(key))
    if (Number.isSafeInteger(stored)) previous = Math.max(previous, stored)
    if (previous < level) localStorage.setItem(key, String(level))
  } catch { /* In-memory tracking still works for this session. */ }
  seen.set(id, Math.max(previous, level))
  return previous || baseline
}

export default function LevelUpBanner({ userId, totalXp, award = 0 }: {
  userId: string; totalXp: number; award?: number
}) {
  const { play, muted } = useSound()
  const announced = useRef(0)
  const [promotion, setPromotion] = useState<{ from: number; to: number }>()
  const { level } = getRpgLevel(totalXp)
  useEffect(() => {
    const from = recordLevel(userId, level, getRpgLevel(totalXp - award).level)
    if (level <= from) return
    setPromotion({ from, to: level })
  }, [userId, level, totalXp, award])

  // A direct visit can show the banner before the first gesture. Its sound
  // expires with the banner and never gets queued across a mute or navigation.
  useEffect(() => {
    if (!promotion || announced.current >= promotion.to) return
    function announce() {
      if (!promotion || announced.current >= promotion.to) return
      announced.current = promotion.to
      if (!muted) play('levelUp')
    }
    if (muted || audioRunning()) return announce()
    window.addEventListener('click', announce)
    window.addEventListener('keydown', announce)
    return () => {
      window.removeEventListener('click', announce)
      window.removeEventListener('keydown', announce)
    }
  }, [promotion, play, muted])

  useEffect(() => {
    if (!promotion) return
    const timer = window.setTimeout(() => setPromotion(undefined), 8000)
    return () => window.clearTimeout(timer)
  }, [promotion])

  if (!promotion) return null
  const unlocked = AVATAR_CATALOG.filter(a => a.unlockLevel > promotion.from && a.unlockLevel <= promotion.to)
  return (
    <div role="status" className="promotion-banner">
      <div className="flex items-center justify-center gap-2">
        <PixelCrown size={34} />
        <strong>LEVEL UP!</strong>
        <span>LV.{promotion.to} 달성!</span>
      </div>
      {unlocked.map(avatar => <span key={avatar.id} className="flex items-center gap-2 text-mint">
        <PixelAvatar avatarId={avatar.id} size={36} />{avatar.name} 아바타 해금!
      </span>)}
    </div>
  )
}

// The room snapshot contains the award, not lifetime XP. Reuse the read-only
// profile API after settlement without blocking the results screen.
export function FinishedLevel({ roomId, award }: { roomId: string; award?: number | null }) {
  const user = useUser()
  const { profile } = useProfile()
  const eligible = user && !user.is_anonymous && profile?.role === 'student' &&
    profile.approval_status === 'approved' && !profile.must_change_password && award != null
  const [result, setResult] = useState<{ xp: number; latest: boolean }>()
  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 8000)
    readExplorer(controller.signal).then(data => {
      if (!controller.signal.aborted) {
        setResult({ xp: data.total_xp, latest: data.recent_history[0]?.room_id === roomId })
      }
    }).catch(() => { /* The next profile visit checks the level again. */ })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [eligible, roomId])
  if (!eligible || !result) return null
  return <LevelUpBanner userId={user.id} totalXp={result.xp} award={result.latest ? award : 0} />
}
