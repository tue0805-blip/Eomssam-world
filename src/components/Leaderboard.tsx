import { Trophy } from 'lucide-react'
import { useUser } from '../lib/auth'
import type { Player } from '../lib/useRoom'

export default function Leaderboard({ players }: { players: Player[] }) {
  const user = useUser()
  let rank = 0
  return (
    <section className="panel min-w-0 p-6 sm:p-8">
      <h2 className="flex items-center gap-2 mb-5 text-xl font-extrabold">
        <Trophy fill="#ffdb53" /> 리더보드 <small className="ml-auto">{players.length}명</small>
      </h2>
      {players.length === 0 && <p>학생들의 입장을 기다리고 있어요.</p>}
      <ol className="grid gap-1">
        {players.map(({ player_id, nickname, score }, i) => {
          if (i === 0 || score !== players[i - 1].score) rank = i + 1
          return (
            <li key={player_id} className={'flex items-center gap-2 p-2 rounded-xl font-bold ' +
              (player_id === user?.id ? 'bg-violet-100 text-brand' : '')}>
              <span className="text-center w-6">{rank}</span>
              <span className="truncate">{nickname}</span>
              <span className="ml-auto tabular-nums">{score.toLocaleString()}점</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
