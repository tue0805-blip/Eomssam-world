import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowRightLeft, CheckCircle2, CircleAlert, Coins, HandCoins, Medal, Timer, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatGoldTime, type GoldEvent, type OpenChests } from '../lib/goldQuestApi'
import { attackText } from '../lib/goldLive'
import { useGoldClock, useGoldEvents } from '../lib/useGoldLive'
import { useGoldTurn } from '../lib/useGoldTurn'
import type { Player, Room } from '../lib/useRoom'
import { GoldFinal } from './GoldBoard'
import { Chests, rewardName } from './TreasureChest'
import './GoldPlay.css'

type Props = {
  room: Room; userId: string; players: Player[]; offline: boolean; refresh: () => void
}

const colors = ['bg-violet-200', 'bg-amber-200', 'bg-sky-200', 'bg-pink-200']
const gold = (amount: number) => amount.toLocaleString('ko-KR') + 'G'
const signed = (amount: number) => (amount > 0 ? '+' : '') + gold(amount)

function Alerts({ alerts, belowBalance = false }: { alerts: GoldEvent[]; belowBalance?: boolean }) {
  return (
    <div className={'pointer-events-none absolute inset-x-0 top-full z-20 mx-auto grid max-w-md gap-2 ' +
      (belowBalance ? 'pt-9 sm:pt-14' : 'pt-2')} role="alert">
      {alerts.map(event => (
        <div key={event.id} className="flex items-center gap-2 rounded-xl border-2 border-ink bg-rose-100 p-3 text-left text-sm font-bold text-rose-950 shadow-lg sm:text-base">
          <CircleAlert className="shrink-0" size={21} /><span className="wrap-anywhere">{attackText(event)}</span>
        </div>
      ))}
    </div>
  )
}

function Balance({ amount }: { amount: number }) {
  const previous = useRef(amount)
  const [delta, setDelta] = useState(0)
  useEffect(() => {
    setDelta(amount - previous.current)
    previous.current = amount
    const timer = window.setTimeout(() => setDelta(0), 1450)
    return () => window.clearTimeout(timer)
  }, [amount])
  return (
    <span className="relative text-amber-300">
      <span className="flex items-center justify-center gap-1" aria-label="내 골드">
        <Coins className="hidden size-6 min-[410px]:block" />
        {gold(amount)}
      </span>
      {!!delta && <span key={amount} className={'gold-pop absolute top-full left-1/2 rounded-full border-2 border-ink px-3 py-1 whitespace-nowrap ' +
        (delta > 0 ? 'bg-emerald-200 text-emerald-950' : 'bg-rose-200 text-rose-950')}>{signed(delta)}</span>}
    </span>
  )
}

function TargetPicker({ offer, players, disabled, choose, alerts, seconds }: {
  offer: OpenChests; players: Player[]; disabled: boolean; choose: (id: string, nickname: string) => void
  alerts: GoldEvent[]; seconds: number | null
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const reward = offer.chests[offer.selected_index]
  const steal = reward.kind === 'steal'
  const Icon = steal ? HandCoins : ArrowRightLeft
  // Give students a moment to see all three contents, then bring up the list.
  // Dismissing the list never discards the server's outstanding offer.
  useEffect(() => {
    const el = dialog.current!
    const timer = window.setTimeout(() => { if (!el.open) el.showModal() }, 1100)
    return () => {
      window.clearTimeout(timer)
      el.close()
    }
  }, [])
  return (
    <>
      <button className="btn justify-self-center" onClick={() => dialog.current?.showModal()}>
        대상 선택 <ArrowRight size={20} />
      </button>
      <dialog ref={dialog} aria-labelledby="target-title" className="panel modal gold-picker">
        <div className="relative flex items-center gap-2 border-b-2 bg-amber-100 px-4 py-3">
          <Icon className="shrink-0" size={23} />
          <h2 id="target-title" className="text-lg font-black sm:text-2xl">{rewardName(reward)} 대상</h2>
          <span className="ml-auto text-base font-extrabold tabular-nums">{formatGoldTime(seconds)}</span>
          <button className="shrink-0 p-1" aria-label="닫기" onClick={() => dialog.current?.close()}><X size={21} /></button>
          <Alerts alerts={alerts} />
        </div>
        <p className="p-4 pb-2 text-left font-semibold">
          {steal ? '한 명을 골라 최대 ' + gold(reward.amount) + '를 가져오세요.' : '한 명을 골라 서로의 골드를 모두 바꿔요.'}
        </p>
        <div className="grid gap-2 overflow-y-auto overscroll-contain p-4 pt-2">
          {players.map(player => (
            <button key={player.player_id} disabled={disabled} onClick={() => choose(player.player_id, player.nickname)}
              className="flex min-h-14 items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-left text-lg font-bold enabled:hover:bg-violet-50">
              <span className="wrap-anywhere">{player.nickname}</span>
              <strong className="shrink-0 font-black text-brand tabular-nums">{gold(player.gold)}</strong>
            </button>
          ))}
          {!players.length && <p role="status">참가자를 확인하고 있어요…</p>}
        </div>
      </dialog>
    </>
  )
}

function GoldTurn({ room, userId, players, offline, refresh, alerts, seconds }: Props & {
  alerts: GoldEvent[]; seconds: number | null
}) {
  const { step, busy, error, next, answer, open, target } = useGoldTurn(room.id, refresh)
  const disabled = busy || offline
  const state = step?.state
  useEffect(() => { window.scrollTo(0, 0) }, [state])

  if (!step || state === 'finished') return (
    <section className="panel grid justify-items-center gap-4 p-8 text-center font-bold" role="status">
      {error || (state === 'finished' ? '최종 순위를 확인하고 있어요…' : '진행 상황을 확인하고 있어요…')}
      {error && <button className="btn secondary" onClick={next} disabled={disabled}>다시 확인</button>}
    </section>
  )
  if (step.state === 'wrong') return (
    <section className="panel grid justify-items-center gap-3 p-10 text-center" role="status">
      <img className="w-44" src="/star.svg" alt="" />
      <h2 className="text-3xl font-black text-rose-700">아쉬워요!</h2>
      <p className="text-lg font-bold">괜찮아요. 다음 문제에 도전해요!</p>
    </section>
  )
  if (step.state === 'question') return (
    <section className="panel grid gap-5 p-4 sm:gap-7 sm:p-8">
      <div className="flex items-center justify-between gap-1 font-bold">
        <span className="flex items-center gap-1.5 text-amber-900"><Coins fill="#ffcf37" /> 골드 퀘스트</span>
        <span className="text-sm text-gray-600 sm:text-base">정답을 맞히면 상자 1개!</span>
      </div>
      <h1 className="text-center text-[clamp(1.4rem,4vw,2.4rem)] leading-snug font-black whitespace-pre-line wrap-anywhere">
        {step.prompt}
      </h1>
      <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-5">
        {step.options.map((option, index) => (
          <button key={index} type="button" className={'play-choice ' + colors[index]}
            disabled={disabled} onClick={() => answer(index)}>
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border-2 bg-white font-black sm:size-12">{index + 1}</span>
            <span className="whitespace-pre-line wrap-anywhere">{option}</span>
          </button>
        ))}
      </div>
      <p className="text-center text-sm font-semibold text-gray-600" role="status">
        {busy ? '채점하고 있어요…' : '보기를 누르면 바로 제출돼요.'}
      </p>
    </section>
  )

  const opened = step.state === 'choose_chest' ? undefined : step
  return (
    <section className="panel grid min-w-0 gap-6 px-3 py-6 text-center sm:gap-8 sm:p-10">
      <div>
        <p className="mb-2 inline-flex items-center gap-1.5 font-black text-emerald-800"><CheckCircle2 size={21} /> 정답이에요!</p>
        <h1 className="text-2xl font-black sm:text-4xl">
          {opened ? rewardName(opened.chests[opened.selected_index]) + ' 당첨!' : '보물상자를 골라요'}
        </h1>
      </div>
      <Chests opened={opened} disabled={disabled} select={open} />
      {step.state === 'choose_chest' && <p className="font-semibold text-gray-600" role="status">
        {busy ? '상자를 열고 있어요…' : '세 상자 중 하나만 열 수 있어요.'}
      </p>}
      {step.state === 'pick_target' && <TargetPicker offer={step} disabled={disabled} choose={target}
        players={players.filter(p => p.player_id !== userId)} alerts={alerts} seconds={seconds} />}
      {step.state === 'resolved' && <>
        <p role="status" className="text-xl font-bold wrap-anywhere">
          {step.target && <span>{step.target}님과 {rewardName(step.chests[step.selected_index])} 완료 · </span>}
          내 골드 <strong className={step.delta < 0 ? 'text-rose-700' : 'text-emerald-800'}>{signed(step.delta)}</strong>
        </p>
        <button className="btn justify-self-center" onClick={next} disabled={disabled}>다음 문제 <ArrowRight size={20} /></button>
      </>}
    </section>
  )
}

export default function GoldPlay(props: Props) {
  const { room, userId, players, refresh } = props
  const { seconds, clockError } = useGoldClock(room, refresh, false)
  const { alerts } = useGoldEvents(room, userId)
  const index = players.findIndex(p => p.player_id === userId)
  const me = players[index]
  if (room.status === 'finished') return <>
    <GoldFinal players={players} userId={userId} />
    <Link className="btn justify-self-center" to="/">홈으로</Link>
  </>
  return <>
    <div className="sticky top-0 z-10 flex items-center justify-between gap-1 rounded-2xl bg-ink px-3 py-3 text-[clamp(1rem,4.4vw,1.8rem)] font-black text-white tabular-nums sm:px-6">
      <span role="timer" aria-label="남은 시간" className={'flex items-center gap-1 ' +
        (seconds !== null && seconds < 30 ? 'text-rose-300' : '')}>
        <Timer size="1em" />{formatGoldTime(seconds)}
      </span>
      {me && <Balance amount={me.gold} />}
      <span className="flex items-center gap-1" aria-label="내 순위"><Medal size="1em" />{me ? index + 1 : '—'}위</span>
      <Alerts alerts={alerts} belowBalance />
    </div>
    {clockError && <p role="status" className="text-center font-bold">서버와 시간을 다시 맞추고 있어요.</p>}
    {seconds === 0
      ? <p role="status" className="panel p-8 text-center text-xl font-black">시간 종료! 최종 순위를 확인하고 있어요.</p>
      : <GoldTurn {...props} alerts={alerts} seconds={seconds} />}
  </>
}
