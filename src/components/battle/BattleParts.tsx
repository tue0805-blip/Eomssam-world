import { useCountdownSound } from '../../contexts/SoundContext'
import { maskNameWithO } from '../../lib/battle'
import type { BattlePlayer } from '../../lib/battleRoyaleApi'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelCrown } from '../pixel/PixelIcons'
import './battle.css'

export function BattleTimer({ seconds, percent }: { seconds: number; percent: number }) {
  useCountdownSound(seconds)
  return <div className="duel-timer" data-danger={seconds <= 5}>
    <div role="progressbar" aria-label="남은 시간" aria-valuetext={seconds + '초'} aria-valuenow={Math.round(percent)}>
      <i style={{ width: percent + '%' }} />
    </div>
    <b>{seconds}<small>초</small></b>
  </div>
}

export function BattleConnection({ offline, error, refresh }: { offline: boolean; error: string; refresh: () => void }) {
  if (!offline && !error) return null
  return <div role="alert" className="error flex flex-wrap items-center justify-center gap-3">
    {offline ? '인터넷에 다시 연결되면 대결을 이어갑니다.' : error}
    {!offline && <button type="button" className="underline" onClick={refresh}>다시 확인</button>}
  </div>
}

export function BattlePodium({ players, masked = true, mine }: {
  players: BattlePlayer[]; masked?: boolean; mine?: string
}) {
  const name = (p: BattlePlayer) => masked && mine !== p.id ? maskNameWithO(p.nickname) : p.nickname
  if (!players[0]?.final_rank) return <p className="panel p-6 text-center">첫 문제 시작 전 방이 종료됐습니다.</p>
  return <section className="arena-awards">
    <h2 className="showdown"><PixelCrown size={42} /> {players[1]?.is_eliminated ? 'LAST SURVIVOR' : 'FINAL RANK'}</h2>
    <ol className="arena-podium" aria-label="최종 시상대">
      {players.slice(0, 3).map(p => <li key={p.id} data-place={p.final_rank}>
        {p.final_rank === 1 && <PixelCrown className="champion-crown" size={64} />}
        <PixelAvatar size={100} avatarId={p.avatar_id} />
        <strong>{name(p)}</strong>
        <b>{p.final_rank}<small>위</small></b>
      </li>)}
    </ol>
    <h3 className="font-pixel text-xl font-bold">전체 생존 순위</h3>
    <ol className="arena-ranks">
      {players.map(p => <li key={p.id} data-me={mine === p.id}>
        <b>{p.final_rank}위</b><PixelAvatar avatarId={p.avatar_id} />
        <strong>{name(p)}{mine === p.id && ' · 나'}</strong>
        <span>{p.battle_wins}승 {p.battle_losses}패</span>
        <span className={p.is_eliminated ? 'text-muted' : 'text-mint'}>
          {p.is_eliminated ? p.eliminated_round + 'R 탈락' : '생존'}
        </span>
      </li>)}
    </ol>
  </section>
}
