import { useEffect, useState, type ReactNode } from 'react'
import type { Player, Room } from '../lib/useRoom'
import { PixelCoin, PixelCrown, PixelExplorer, PixelHeart } from './pixel/PixelIcons'

export function PlayerStats({ name, rank, children }: { name?: string; rank?: number; children: ReactNode }) {
  return <div className="player-stats">
    <span className="flex min-w-0 items-center gap-2">
      <PixelExplorer size={32} /><span className="truncate" title={name}>{name ?? '탐험가'}</span>
    </span>
    {children}
    <span className="flex items-center gap-1.5" aria-label="내 순위"><PixelCrown />{rank ?? '—'}위</span>
  </div>
}

export function TimeMeter({ remaining, duration, urgent, children }: {
  remaining: number | null; duration: number; urgent: boolean; children: ReactNode
}) {
  return <div className="time-meter">
    <PixelHeart />
    <div role="progressbar" aria-label="남은 시간" aria-valuemin={0} aria-valuemax={duration}
      aria-valuenow={remaining === null ? undefined : Math.ceil(remaining)}
      aria-valuetext={remaining === null ? '시간 확인 중' : Math.ceil(remaining) + '초'} className="hp-gauge">
      <div className={urgent ? 'bg-crimson' : 'bg-mint'}
        style={{ transform: 'scaleX(' + Math.min(1, (remaining ?? duration) / duration) + ')' }} />
    </div>
    <span className={urgent ? 'text-alert' : 'text-ink'}>{children}</span>
  </div>
}

export function ClassicHud({ players, userId, room }: { players: Player[]; userId: string; room: Room }) {
  // Classic mode hides the roster during questions. Only display the last
  // published snapshot for this player, never estimate points or a live rank.
  const [last, setLast] = useState<{ name: string; score: number; rank?: number }>()
  useEffect(() => {
    const index = players.findIndex(player => player.player_id === userId)
    if (index < 0 || (room.status !== 'waiting' && room.status !== 'revealed')) return
    const me = players[index]
    setLast({ name: me.nickname, score: me.score, rank: room.status === 'revealed' ? index + 1 : undefined })
  }, [players, userId, room.status])

  if (room.status !== 'playing') return null
  return <div className="player-hud" aria-label="최근 공개 기록">
    <PlayerStats name={last?.name} rank={last?.rank}>
      <span className="flex items-center gap-1.5 text-gold"><PixelCoin />{last?.score.toLocaleString() ?? '—'}점</span>
    </PlayerStats>
    {!last && <p className="text-sm text-muted">내 기록은 정답 공개 때 표시돼요.</p>}
  </div>
}
