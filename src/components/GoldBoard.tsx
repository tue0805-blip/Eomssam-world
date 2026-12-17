import { memo, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowLeftRight, Coins, Crown, HandCoins, Sparkles, Square, Timer, Trophy, Zap } from 'lucide-react'
import { formatGoldTime, type GoldEvent } from '../lib/goldQuestApi'
import type { Player } from '../lib/useRoom'
import './GoldBoard.css'

type BoardProps = {
  players: Player[]
  events: GoldEvent[]
  seconds: number | null
  finished: boolean
  onFinish: () => void
  busy: boolean
}

const medals = ['bg-[#ffda38]', 'bg-[#d1deee]', 'bg-[#ffad75]']
const clock = new Intl.DateTimeFormat('ko-KR', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 })
const gold = (value: number) => value.toLocaleString('ko-KR') + 'G'
const signed = (value: number) => (value > 0 ? '+' : '') + gold(value)

function accuracy(player: Player) {
  const answered = player.correct_count + player.wrong_count
  return answered ? percent.format(player.correct_count / answered) : '—'
}

// Key each row by player, so a reorder compares that player's own two snapshots.
// A clock tick or an identical poll must not reset the change indicators.
function useChange(value: number) {
  const previous = useRef(value)
  const [delta, setDelta] = useState(0)
  useEffect(() => {
    const change = value - previous.current
    previous.current = value
    if (!change) return
    setDelta(change)
    const clear = window.setTimeout(() => setDelta(0), 3000)
    return () => window.clearTimeout(clear)
  }, [value])
  return delta
}

function LiveRow({ player, rank }: { player: Player; rank: number }) {
  const movement = -useChange(rank)
  const gain = useChange(player.gold)
  const Arrow = movement > 0 ? ArrowUp : ArrowDown
  return (
    <li className={'flex items-center gap-2 rounded-2xl px-2 py-3 font-extrabold sm:gap-4 sm:px-4 ' +
      (rank === 1 ? 'border-2 bg-amber-100' : 'even:bg-[#f3f2f8]')}>
      <div className="flex w-10 shrink-0 flex-col items-center gap-1 sm:w-26 sm:flex-row sm:gap-2">
        <span className={'relative grid size-9 place-items-center rounded-full text-lg font-black sm:size-11 sm:text-2xl ' +
          (rank <= 3 ? 'border-2 ' + medals[rank - 1] : '')}>
          {rank === 1 && <Crown aria-hidden className="absolute -top-3 -left-1 size-5 -rotate-15" fill="#ffd32a" />}
          {rank}<span className="sr-only">위</span>
        </span>
        {!!movement && <span key={rank} className={'gold-board-change flex items-center text-xs sm:text-lg ' +
          (movement > 0 ? 'text-emerald-800' : 'text-rose-800')}>
          <Arrow size="1em" strokeWidth={3} />{Math.abs(movement)}
          <span className="sr-only">{movement > 0 ? '계단 상승' : '계단 하락'}</span>
        </span>}
      </div>
      <span className="min-w-0 grow text-lg leading-tight wrap-anywhere sm:text-[clamp(1.25rem,2vw,2rem)]">{player.nickname}</span>
      <div className="flex max-w-[58%] flex-wrap-reverse items-center justify-end gap-x-3 gap-y-1">
        {!!gain && <span key={player.gold} className={'gold-board-change rounded-lg px-2 text-sm sm:text-lg lg:text-xl ' +
          (gain > 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-900')}>{signed(gain)}</span>}
        <strong className="text-lg font-black whitespace-nowrap sm:text-[clamp(1.5rem,2.4vw,2.5rem)]">{gold(player.gold)}</strong>
      </div>
    </li>
  )
}

const LiveRanks = memo(function LiveRanks({ players }: { players: Player[] }) {
  return (
    <section className="panel min-w-0 overflow-hidden">
      <h2 className="flex items-center gap-2 border-b-2 px-4 py-3 text-xl font-black sm:px-6 sm:text-2xl lg:text-3xl">
        <Trophy fill="#ffda38" size="1.2em" /> 골드 순위
        <span className="ml-auto text-base font-extrabold text-brand sm:text-xl">{players.length}명</span>
      </h2>
      <ol aria-label="실시간 골드 순위" className="gold-board-scroll grid content-start gap-1 overflow-y-auto p-2 sm:p-3">
        {players.map((player, index) => <LiveRow key={player.player_id} rank={index + 1} player={player} />)}
        {!players.length && <li className="p-5 text-center text-lg font-bold">참가한 학생이 없어요.</li>}
      </ol>
    </section>
  )
})

const eventStyles = {
  gold: { icon: Coins, label: '골드 획득', color: 'bg-amber-200 text-amber-950' },
  triple: { icon: Sparkles, label: '3배 당첨', color: 'bg-violet-200 text-violet-950' },
  steal: { icon: HandCoins, label: '훔치기', color: 'bg-rose-200 text-rose-950' },
  swap: { icon: ArrowLeftRight, label: '바꾸기', color: 'bg-sky-200 text-sky-950' },
}

const EventFeed = memo(function EventFeed({ events }: { events: GoldEvent[] }) {
  return (
    <section className="panel min-w-0 overflow-hidden">
      <h2 className="flex items-center gap-2 border-b-2 px-4 py-3 text-xl font-black sm:text-2xl lg:text-3xl">
        <Zap fill="#ffda38" size="1.2em" /> 이벤트 피드
      </h2>
      <ol aria-label="최근 이벤트 15개" aria-live="polite" aria-relevant="additions" className="gold-board-scroll divide-y-2 divide-ink/10 overflow-y-auto px-4">
        {!events.length && <li className="py-7 text-center font-bold text-gray-600">첫 상자가 열리길 기다리고 있어요.</li>}
        {events.slice(0, 15).map(event => {
          const { icon: Icon, label, color } = eventStyles[event.kind]
          return (
            <li key={event.id} className="gold-board-change grid gap-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className={'flex items-center gap-1.5 rounded-lg px-2 py-1 font-extrabold ' + color}>
                  <Icon size={17} /> {label}
                </span>
                <time className="text-sm font-semibold text-gray-600" dateTime={event.created_at}>
                  {clock.format(new Date(event.created_at))}
                </time>
              </div>
              <p className="text-lg leading-snug font-bold wrap-anywhere xl:text-xl">
                <strong>{event.actor_nickname}</strong>
                {event.kind === 'steal' && (event.gold_delta
                  ? <>님이 {event.target_nickname}님에게서 {gold(event.gold_delta)}를 가져갔어요!</>
                  : <>님의 시도! {event.target_nickname}님이 골드를 지켰어요.</>)}
                {event.kind === 'swap' && <>님이 {event.target_nickname}님과 골드를 바꿨어요. ({signed(event.gold_delta)})</>}
                {(event.kind === 'gold' || event.kind === 'triple') && <>님 {signed(event.gold_delta)}</>}
              </p>
            </li>
          )
        })}
      </ol>
    </section>
  )
})

export function GoldFinal({ players, userId }: { players: Player[]; userId?: string }) {
  const myIndex = players.findIndex(p => p.player_id === userId)
  const me = players[myIndex]
  return (
    <div className="grid min-w-0 gap-6 tabular-nums">
      {me && <div className="rounded-2xl bg-ink p-4 text-center font-bold text-white">
        <h2 className="mb-2 text-lg wrap-anywhere">{me.nickname}님의 최종 결과</h2>
        <p className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xl font-black text-amber-300 sm:text-2xl">
          <span>{myIndex + 1}위</span><span>{gold(me.gold)}</span><span>정답률 {accuracy(me)}</span>
        </p>
      </div>}
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
        <section className="panel min-w-0 p-4 text-center sm:p-6">
          <h2 className="mb-7 text-2xl font-black sm:text-4xl">골드 퀘스트 시상대</h2>
          <ol className="flex items-end justify-center gap-1.5 border-b-4 sm:gap-3">
            {players.slice(0, 3).map((player, index) => (
              <li key={player.player_id} style={{ order: [2, 1, 3][index] }} className="@container min-w-0 flex-1 wrap-anywhere">
                {!index && <Crown className="mx-auto mb-1 size-10 sm:size-14" fill="#ffda38" />}
                <p className="font-black sm:text-2xl">{player.nickname}</p>
                <p className={'mb-3 font-extrabold text-brand ' + (player.gold >= 1000000
                  ? 'text-[clamp(10px,12cqi,1.25rem)]' : 'text-sm sm:text-xl')}>{gold(player.gold)}</p>
                <div className={'rounded-t-xl border-2 border-b-0 pt-3 text-2xl font-black sm:text-4xl ' +
                  medals[index] + ' ' + ['h-28 sm:h-44', 'h-21 sm:h-33', 'h-14 sm:h-22'][index]}>
                  {index + 1}위
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 font-semibold">{players.length ? '동점일 때는 먼저 입장한 학생이 앞서요.' : '참가한 학생이 없어요.'}</p>
        </section>
        <section className="panel min-w-0 overflow-hidden">
          <h2 className="flex items-center gap-2 p-4 text-xl font-black sm:p-6 sm:text-2xl">
            <Coins fill="#ffda38" /> 전체 순위 <span className="ml-auto text-brand">{players.length}명</span>
          </h2>
          <table className="w-full text-right text-sm sm:text-lg">
            <thead className="bg-amber-100">
              <tr><th className="py-2 pl-3 text-left sm:pl-5">순위 · 닉네임</th><th className="px-1">최종 골드</th><th className="pr-3 sm:pr-5">정답률</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-200 font-bold">
              {players.map((player, index) => (
                <tr key={player.player_id} className={player.player_id === userId ? 'bg-violet-100 text-violet-950' : ''}>
                  <th scope="row" className="py-3 pl-3 text-left sm:pl-5">
                    <div className="flex items-center gap-1.5 sm:gap-3">
                      <span className={'min-w-6 rounded-md p-1 text-center text-xs sm:min-w-8 sm:text-base ' + (medals[index] ?? 'bg-gray-100')}>{index + 1}</span>
                      <span className="wrap-anywhere">{player.nickname}</span>
                    </div>
                  </th>
                  <td className="px-1 font-black whitespace-nowrap">{gold(player.gold)}</td>
                  <td className="py-2 pr-3 sm:pr-5">
                    {accuracy(player)}
                    <small className="block font-medium whitespace-nowrap text-gray-600">{player.correct_count}/{player.correct_count + player.wrong_count}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}

export default function GoldBoard({ players, events, seconds, finished, onFinish, busy }: BoardProps) {
  if (finished) return <GoldFinal players={players} />
  return (
    <div className="grid min-w-0 gap-5 tabular-nums sm:gap-6">
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-3xl bg-ink px-3 py-3 text-white sm:grid-cols-[1fr_auto_1fr] sm:px-6">
        <h2 className="hidden items-center gap-2 text-xl font-black sm:flex lg:text-3xl"><Coins className="text-amber-300" size="1.2em" /> 골드 퀘스트</h2>
        <div role="timer" aria-label="남은 시간" className={'flex items-center justify-center gap-2 text-[clamp(2.25rem,6vw,5.5rem)] leading-none font-black ' +
          (seconds !== null && seconds <= 30 ? 'text-rose-300' : 'text-amber-300')}>
          <Timer size="0.7em" />{formatGoldTime(seconds)}
        </div>
        <button className="flex min-h-12 items-center gap-1.5 justify-self-end rounded-xl bg-rose-100 px-3 py-2 font-extrabold text-rose-950 hover:bg-rose-200 sm:px-5 sm:text-xl"
          disabled={busy || seconds === 0} onClick={onFinish}>
          <Square fill="currentColor" size="0.9em" />{busy || seconds === 0 ? '종료 중…' : '조기 종료'}
        </button>
      </div>
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)] lg:gap-6">
        <LiveRanks players={players} />
        <EventFeed events={events} />
      </div>
    </div>
  )
}
