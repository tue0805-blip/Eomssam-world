import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowRightLeft, CheckCircle2, CircleAlert, HandCoins, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatGoldTime, type GoldEvent, type OpenChests } from '../lib/goldQuestApi'
import { attackText } from '../lib/goldLive'
import { useGoldClock, useGoldEvents } from '../lib/useGoldLive'
import { useGoldTurn } from '../lib/useGoldTurn'
import { useCountdownSound, useSound } from '../contexts/SoundContext'
import { chestRewardSfx } from '../lib/retroSfx'
import type { Player, Room } from '../lib/useRoom'
import { PixelAvatar } from './pixel/PixelAvatars'
import { PixelCoin, PixelHeart } from './pixel/PixelIcons'
import { PlayerStats, TimeMeter } from './PlayerHud'
import { GoldFinal } from './GoldBoard'
import { Chests, rewardName } from './TreasureChest'
import './GoldPlay.css'

type Props = {
  room: Room; userId: string; players: Player[]; offline: boolean; refresh: () => void
}

const gold = (amount: number) => amount.toLocaleString('ko-KR') + 'G'
const signed = (amount: number) => (amount > 0 ? '+' : '') + gold(amount)

function Alerts({ alerts }: { alerts: GoldEvent[] }) {
  return (
    <div className="grid max-h-[18dvh] gap-2 overflow-y-auto empty:hidden" role="alert">
      {alerts.map(event => (
        <div key={event.id} className="flex items-center gap-2 battle-log border-2 border-crimson p-3 text-left text-sm font-bold text-white sm:text-base">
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
    <span className="flex max-w-[43vw] flex-wrap items-center justify-center gap-1 text-gold sm:gap-3">
      <span className="flex items-center justify-center gap-1" aria-label="내 골드">
        <PixelCoin />
        {gold(amount)}
      </span>
      {!!delta && <span key={amount} className={'gold-pop border border-current px-1 text-sm whitespace-nowrap sm:px-2 sm:text-lg ' +
        (delta > 0 ? 'bg-[#113c43] text-mint' : 'bg-[#561d3d] text-alert')}>{signed(delta)}</span>}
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
        <div className="relative flex items-center gap-2 border-b-2 bg-gold/15 px-4 py-3">
          <Icon className="shrink-0" size={23} />
          <h2 id="target-title" className="text-lg font-black sm:text-2xl">{rewardName(reward)} 대상</h2>
          <span className="ml-auto text-base font-extrabold tabular-nums">{formatGoldTime(seconds)}</span>
          <button className="shrink-0 p-1" aria-label="닫기" onClick={() => dialog.current?.close()}><X size={21} /></button>
        </div>
        <div>
          <Alerts alerts={alerts} />
          <p className="p-4 pb-2 text-left font-semibold">
            {steal ? '한 명을 골라 최대 ' + gold(reward.amount) + '를 가져오세요.' : '한 명을 골라 서로의 골드를 모두 바꿔요.'}
          </p>
        </div>
        <div className="grid gap-2 overflow-y-auto overscroll-contain p-4 pt-2">
          {players.map(player => (
            <button key={player.player_id} disabled={disabled} onClick={() => choose(player.player_id, player.nickname)}
              className="flex min-h-14 items-center justify-between gap-2 border-2 font-sans px-3 py-2 text-left text-lg font-bold enabled:hover:bg-well">
              <PixelAvatar avatarId={player.avatar_id} size={28} />
              <span className="min-w-0 grow wrap-anywhere">{player.nickname}</span>
              <strong className="shrink-0 font-sans font-black text-gold tabular-nums">{gold(player.gold)}</strong>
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
  const { play } = useSound()
  const previous = useRef<typeof step>(undefined)
  const opening = useRef(false)
  // Gold returns correctness, but no streak. Count confirmed turns for pitch
  // only. Restoring a pending offer must not replay a win or a chest reveal.
  const streak = useRef(0)
  useEffect(() => {
    const last = previous.current
    previous.current = step
    opening.current = false
    if (last?.state === 'question' && (step?.state === 'choose_chest' || step?.state === 'wrong')) {
      const correct = step.state === 'choose_chest'
      streak.current = correct ? streak.current + 1 : 0
      play(correct ? 'correct' : 'wrong', { streak: streak.current })
    }
    if (last?.state === 'choose_chest' && (step?.state === 'resolved' || step?.state === 'pick_target')) {
      const reward = step.chests[step.selected_index]
      play(chestRewardSfx(reward.kind, step.state === 'resolved' ? step.delta : reward.amount))
    }
  }, [step, play])
  useEffect(() => { window.scrollTo(0, 0) }, [state])

  if (!step || state === 'finished') return (
    <section className="panel grid justify-items-center gap-4 p-8 text-center font-bold" role="status">
      {error || (state === 'finished' ? '최종 순위를 확인하고 있어요…' : '진행 상황을 확인하고 있어요…')}
      {error && <button className="btn secondary" onClick={next} disabled={disabled}>다시 확인</button>}
    </section>
  )
  if (step.state === 'wrong') return (
    <section className="panel grid justify-items-center gap-3 p-10 text-center" role="status">
      <PixelHeart size={80} />
      <h2 className="text-3xl font-black text-alert">아쉬워요!</h2>
      <p className="text-lg font-bold">괜찮아요. 다음 문제에 도전해요!</p>
    </section>
  )
  if (step.state === 'question') return (
    <section className="panel question-panel grid gap-5 p-4 sm:gap-7 sm:p-8">
      <div className="flex items-center justify-between gap-1 font-bold">
        <span className="flex items-center gap-1.5 text-gold"><PixelCoin /> 골드 퀘스트</span>
        <span className="text-sm text-muted sm:text-base">정답을 맞히면 상자 1개!</span>
      </div>
      <h1 className="question-text text-center text-[clamp(1.4rem,4vw,2.4rem)] leading-relaxed font-black whitespace-pre-line wrap-anywhere">
        {step.prompt}
      </h1>
      <div className="grid gap-3.5 sm:grid-cols-2 sm:gap-5">
        {step.options.map((option, index) => (
          <button key={index} type="button" className="play-choice"
            disabled={disabled} onClick={() => answer(index)}>
            <span className="choice-number">{index + 1}</span>
            <span className="whitespace-pre-line wrap-anywhere">{option}</span>
          </button>
        ))}
      </div>
      <p className="text-center text-sm font-semibold text-muted" role="status">
        {busy ? '채점하고 있어요…' : '보기를 누르면 바로 제출돼요.'}
      </p>
    </section>
  )

  const opened = step.state === 'choose_chest' ? undefined : step
  return (
    <section className="panel grid min-w-0 gap-6 px-3 py-6 text-center sm:gap-8 sm:p-10">
      <div>
        <p className="mb-2 inline-flex items-center gap-1.5 font-black text-mint"><CheckCircle2 size={21} /> 정답이에요!</p>
        <h1 className="text-2xl font-black sm:text-4xl">
          {opened ? rewardName(opened.chests[opened.selected_index]) + ' 당첨!' : '보물상자를 골라요'}
        </h1>
      </div>
      <Chests opened={opened} disabled={disabled} select={index => {
        if (!opening.current) play('chestOpen')
        opening.current = true
        open(index)
      }} />
      {step.state === 'choose_chest' && <p className="font-semibold text-muted" role="status">
        {busy ? '상자를 열고 있어요…' : '세 상자 중 하나만 열 수 있어요.'}
      </p>}
      {step.state === 'pick_target' && <TargetPicker offer={step} disabled={disabled} choose={target}
        players={players.filter(p => p.player_id !== userId)} alerts={alerts} seconds={seconds} />}
      {step.state === 'resolved' && <>
        <p role="status" className="text-xl font-bold wrap-anywhere">
          {step.target && <span>{step.target}님과 {rewardName(step.chests[step.selected_index])} 완료 · </span>}
          내 골드 <strong className={step.delta < 0 ? 'text-alert' : 'text-mint'}>{signed(step.delta)}</strong>
        </p>
        <button className="btn justify-self-center" onClick={next} disabled={disabled}>다음 문제 <ArrowRight size={20} /></button>
      </>}
    </section>
  )
}

export default function GoldPlay(props: Props) {
  const { room, userId, players, refresh } = props
  const { seconds, clockError } = useGoldClock(room, refresh, false)
  useCountdownSound(seconds)
  const { alerts } = useGoldEvents(room, userId)
  const index = players.findIndex(p => p.player_id === userId)
  const me = players[index]
  if (room.status === 'finished') return <>
    <GoldFinal players={players} userId={userId} />
    <Link className="btn justify-self-center" to="/">홈으로</Link>
  </>
  return <>
    <div className="player-hud">
      <PlayerStats avatarId={me?.avatar_id} name={me?.nickname} rank={me ? index + 1 : undefined}>
        {me && <Balance amount={me.gold} />}
      </PlayerStats>
      <TimeMeter remaining={seconds} duration={room.duration_sec} urgent={seconds !== null && seconds < 30}>
        <span role="timer" aria-label="남은 시간">{formatGoldTime(seconds)}</span>
      </TimeMeter>
      <Alerts alerts={alerts} />
    </div>
    {clockError && <p role="status" className="text-center font-bold">서버와 시간을 다시 맞추고 있어요.</p>}
    {seconds === 0
      ? <p role="status" className="panel p-8 text-center text-xl font-black">시간 종료! 최종 순위를 확인하고 있어요.</p>
      : <GoldTurn {...props} alerts={alerts} seconds={seconds} />}
  </>
}
