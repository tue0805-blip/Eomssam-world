import { PixelAvatar } from './pixel/PixelAvatars'
import { PixelCrown } from './pixel/PixelIcons'
import { useUser } from '../lib/auth'
import type { Player } from '../lib/useRoom'

export default function Leaderboard({ players, large = false, limit }: { players: Player[]; large?: boolean; limit?: number }) {
  const user = useUser()
  return (
    <section className={'panel min-w-0 p-5 sm:p-7 ' + (large ? 'md:text-2xl' : '')}>
      <h2 className="flex items-center gap-2 mb-5 text-[1.2em] font-extrabold">
        <PixelCrown size="1.25em" /> 길드 랭킹
        <small className="ml-auto">{limit ? 'TOP ' + Math.min(limit, players.length) : players.length + '명'}</small>
      </h2>
      {players.length === 0 && <p>참여한 학생이 없어요.</p>}
      <ol className="grid gap-1">
        {players.slice(0, limit).map(({ player_id, nickname, avatar_id, score }, i) => (
          <li key={player_id} className={'rank-entry flex items-center gap-3 px-2 py-3 text-lg leading-relaxed font-bold sm:text-[1em] ' +
            (player_id === user?.id ? 'bg-plasma/15 text-brand' : '')}>
            <span className="rank-chip">{i + 1}</span>
            <PixelAvatar avatarId={avatar_id} size={large ? 40 : 32} />
            <span className="min-w-0 wrap-anywhere">{nickname}</span>
            <span className="ml-auto text-gold tabular-nums whitespace-nowrap">{score.toLocaleString()}점</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

const podium = [
  'bg-[#ffda38] h-32 sm:h-48',
  'bg-[#d1deee] h-24 sm:h-32',
  'bg-[#ffad75] h-16 sm:h-24',
]

export function FinalResults({ players }: { players: Player[] }) {
  return (
    <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <section className="panel min-w-0 p-4 sm:p-8 text-center">
        <h2 className="font-black text-3xl sm:text-5xl mb-8">최종 시상대</h2>
        <div className="flex items-end justify-center gap-1.5 sm:gap-3">
          {players.slice(0, 3).map((player, i) => (
            <div key={player.player_id} style={{ order: [2,1,3][i] }} className="flex-1 max-w-48 min-w-0">
              {!i && <PixelCrown size={46} className="mx-auto mb-2" />}
              <PixelAvatar avatarId={player.avatar_id} className="mx-auto mb-1 size-11 sm:size-16" />
              <p className="font-extrabold wrap-anywhere sm:text-2xl">{player.nickname}</p>
              <p className="font-bold text-gold mb-3 sm:text-xl tabular-nums wrap-anywhere">{player.score.toLocaleString()}점</p>
              <div className={'podium-block border-2 border-b-0 pt-2 sm:pt-4 text-3xl sm:text-6xl font-black ' + podium[i]}>
                {i + 1}<span className="text-base sm:text-xl">위</span>
              </div>
            </div>
          ))}
        </div>
        <p className="border-t-4 pt-4 text-sm sm:text-lg font-bold">
          {players.length ? '동점이면 정답 수가 많은 순, 그다음 참가자 ID 순입니다.' : '참여한 학생이 없습니다.'}
        </p>
      </section>
      <Leaderboard players={players} large />
    </div>
  )
}
