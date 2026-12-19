import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSound } from '../../contexts/SoundContext'
import { buildShuffledChoices } from '../../lib/choiceShuffle'
import { displayMs, maskNameWithO, matchVerdict, personalDuel } from '../../lib/battle'
import {
  getMyBattleState, submitBattleAnswer, type BattleChoiceIndex, type BattlePlayer, type BattleQuestion,
  type BattleState, type MyBattleMatch, type SpectatorMatch,
} from '../../lib/battleRoyaleApi'
import { errorText } from '../../lib/supabase'
import { useBattleClock, useBattleLive, type Sample } from '../../lib/useBattleLive'
import type { Room } from '../../lib/useRoom'
import { RoomExit } from '../rooms/StudentLobby'
import { FinishedLevel } from '../LevelUpBanner'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelBolt, PixelCrown } from '../pixel/PixelIcons'
import SoundToggleButton from '../pixel/SoundToggleButton'
import { BattleConnection, BattlePodium, BattleTimer } from './BattleParts'
import EnergyBar from './EnergyBar'
import { MatchGrid, MatchupCard } from './MatchupCard'

function HudPlayer({ player, max, mine }: { player: BattlePlayer; max: number; mine?: boolean }) {
  return <div className="hud-fighter">
    <PixelAvatar avatarId={player.avatar_id} size={48} />
    <strong>{mine ? player.nickname : maskNameWithO(player.nickname)}</strong>
    <EnergyBar value={player.energy} max={max} />
  </div>
}

function BattleHud({ data, seconds, percent }: { data: BattleState; seconds: number | null; percent: number }) {
  const { me, match, starting_energy: max, is_spectator, survivor_count, total_players } = data
  return <section className="battle-hud" aria-label="내 대결 상태">
    <div className="battle-hud-head">
      <b>{data.battle_round ? 'ROUND ' + data.battle_round : 'LOBBY'}</b>
      <span>{data.battle_phase === 'lobby' ? '대기 ' + total_players + '명' : '생존 ' + survivor_count + ' / ' + total_players}</span>
      <SoundToggleButton />
    </div>
    {match && !is_spectator && <div className="hud-pair">
      <HudPlayer player={me} mine max={max} />
      <span>VS</span>
      {match.opponent ? <HudPlayer player={match.opponent} max={max} /> :
        <strong className="text-center text-sm text-mint">BYE · 안전 라운드</strong>}
    </div>}
    {seconds !== null && <BattleTimer key={data.battle_round} seconds={seconds} percent={percent} />}
  </section>
}

function BattleWaiting({ data, pin }: { data: BattleState; pin: string }) {
  return <section className="battle-wait panel">
    <p className="pixel-caption">BATTLE ROYALE · PIN {pin}</p>
    <PixelAvatar avatarId={data.me.avatar_id} size={104} />
    <h1>{data.me.nickname}님, 대결 준비 완료!</h1>
    <EnergyBar value={data.starting_energy} max={data.starting_energy} />
    <p>시작 에너지 {data.starting_energy}칸 · 더 빠른 정답이 승리합니다.<br />선생님이 시작하면 상대가 정해져요.</p>
    <ul aria-label="함께 대기 중인 학생">
      {data.roster.map(p => <li key={p.id}><PixelAvatar avatarId={p.avatar_id} />
        {p.id === data.me.id ? '나' : maskNameWithO(p.nickname)}</li>)}
    </ul>
  </section>
}

function AnswerPanel({ room, userId, question, match, blocked, timedOut, refresh }: {
  room: Room; userId: string; question: BattleQuestion; match: MyBattleMatch; blocked: boolean; timedOut: boolean; refresh: () => void
}) {
  const [receipt, setReceipt] = useState<{ ms: number; complete: boolean }>()
  const [selected, setSelected] = useState<number>()
  const [error, setError] = useState('')
  const sending = useRef(false)
  const done = match.submitted || !!receipt
  const complete = match.is_bye || match.opponent_submitted || receipt?.complete
  const locked = done || blocked || timedOut || selected !== undefined

  async function answer(index: number) {
    if (locked || sending.current || index < 0 || index > 3) return
    sending.current = true
    setSelected(index)
    setError('')
    try {
      const result = await submitBattleAnswer(room.id, match.id, index as BattleChoiceIndex)
      setReceipt({ ms: result.elapsed_ms, complete: result.match_complete })
    } catch (err) {
      setError(errorText(err))
      if ((err as { message?: string })?.message !== 'already_submitted') setSelected(undefined)
    } finally {
      sending.current = false
      refresh()
    }
  }

  return <section className="arena-question" aria-label="대결 문제">
    <div className="panel">
      <p className="pixel-caption"><PixelBolt size={20} /> {match.is_bye ? 'BONUS +50' : 'BATTLE QUIZ'}</p>
      <h1 className="question-text">{question.prompt}</h1>
    </div>
    <div className="arena-answers">
      {buildShuffledChoices(question.choices, `${room.id}:${question.id}:${userId}`, room.shuffle_choices).map(item => <button type="button" key={item.originalIndex} className="play-choice"
        onClick={() => void answer(item.originalIndex)} disabled={locked} data-selected={selected === item.originalIndex}>
        <span className="choice-number">{item.displayIndex + 1}</span><span>{item.text}</span>
      </button>)}
    </div>
    <div role="status" className="battle-answer-state">
      {done ? <>
        <strong>제출 완료 · {displayMs(receipt?.ms ?? match.elapsed_ms)}</strong>
        <span>{complete || timedOut ? '라운드 결과를 기다리는 중…' : '상대 응답 대기 중...'}</span>
      </> : error || (selected !== undefined ? '제출을 확인하고 있어요…'
        : timedOut ? '시간 종료! 정산을 기다리고 있어요.' : match.opponent_submitted ? '상대가 응답했습니다.' : '')}
    </div>
  </section>
}

function Outcome({ duel, correct }: { duel: SpectatorMatch; correct?: boolean | null }) {
  const result = matchVerdict(duel, 'p1')
  const a = duel.p1_elapsed_ms
  const b = duel.p2_elapsed_ms
  if (!result) return null
  return <div role="status" className="battle-note outcome" data-result={result}>
    {result === 'win' && <><b>VICTORY!</b>{a != null && b != null && b > a
      ? '상대보다 ' + displayMs(b - a) + ' 빨랐습니다!' : '정답으로 대결에서 이겼습니다!'}</>}
    {result === 'loss' && <><b>−1 ENERGY</b>{duel.outcome === 'both_wrong' ? '둘 다 정답을 맞히지 못했어요.' :
      a === null ? '시간 안에 제출하지 못했어요.' : correct && b != null
        ? '정답이지만 상대가 ' + displayMs(a - b) + ' 빨랐어요.' : '아쉬워요. 상대만 정답을 맞혔어요.'}</>}
    {result === 'sudden_death' && <><b>서든데스!</b>동시 탈락 무효 — 다시 맞붙습니다!</>}
    {result === 'bye' && <><b>부전승!</b>에너지를 보존했습니다.</>}
    {result === 'draw' && <><b>DRAW</b>같은 시간에 정답! 둘 다 에너지를 지켰어요.</>}
    {!duel.is_bye && <span>나 {displayMs(a)} · 상대 {displayMs(b)}</span>}
  </div>
}

function BattleFinish({ room, data, duel }: { room: Room; data: BattleState; duel: SpectatorMatch | null }) {
  const { me } = data
  const answered = (me.correct_count ?? 0) + (me.wrong_count ?? 0)
  return <>
    <FinishedLevel roomId={data.room_id} award={me.xp_awarded} />
    {!!me.final_rank && <section className="battle-summary panel">
      <h1><PixelCrown size={40} /> {me.nickname}님 · 최종 {me.final_rank}위</h1>
      <dl>
        <div><dt>대결 전적</dt><dd>{me.battle_wins}승 {me.battle_losses}패</dd></div>
        <div><dt>정답률</dt><dd>{answered ? Math.round((me.correct_count ?? 0) * 1000 / answered) / 10 + '%' : '—'}</dd></div>
        <div><dt>획득 XP</dt><dd className="text-mint">{me.xp_awarded == null ? '미지급' : '+' + me.xp_awarded + ' XP'}</dd></div>
      </dl>
    </section>}
    {duel && <Outcome duel={duel} correct={data.match?.is_correct} />}
    <BattlePodium mine={me.id} players={data.roster.map(p => p.id === me.id ? me : p)} />
    <RoomExit room={room} xp={me.xp_awarded} />
  </>
}

function Participant({ sample, room, userId, blocked, refresh }: {
  sample: Sample<BattleState>; room: Room; userId: string; blocked: boolean; refresh: () => void
}) {
  const { data } = sample
  const { me, match, battle_phase: phase, battle_round: round, is_spectator, spectator_matches } = data
  const { seconds, percent } = useBattleClock(sample)
  const { play } = useSound()
  const duel = personalDuel(data)
  const verdict = duel && matchVerdict(duel, 'p1')
  const step = round + '-' + phase
  const heard = useRef('')
  useEffect(() => {
    window.scrollTo(0, 0)
    // Ending a game from the results keeps the same resolved match.
    const cue = verdict ? match?.id : step
    if (!cue || heard.current === cue) return
    heard.current = cue
    if (phase === 'matchup') play('menuConfirm')
    if (verdict === 'win') play('correct')
    if (verdict === 'loss') play('wrong')
    if (verdict === 'sudden_death') play('stealAlert')
    if (verdict === 'bye' && match?.is_correct) play('chestGood')
  }, [step, phase, verdict, match?.id, match?.is_correct, play])

  if (phase === 'finished') return <BattleFinish room={room} data={data} duel={duel} />
  return <>
    <BattleHud data={data} seconds={seconds} percent={percent} />
    {phase === 'lobby' && <BattleWaiting data={data} pin={room.pin} />}
    {phase === 'matchup' && duel && <>
      <h1 className="match-title">ROUND {round} {duel.is_bye ? '부전승!' : '상대 확정!'}</h1>
      <MatchupCard duel={duel} phase={phase} max={data.starting_energy} personal large />
      <p className="text-center font-bold text-muted">곧 문제가 시작됩니다.</p>
    </>}
    {data.battle_phase === 'question' && match && !is_spectator && <AnswerPanel key={match.id}
      room={room} userId={userId} question={data.question} match={match} refresh={refresh} blocked={blocked} timedOut={seconds === 0} />}
    {phase === 'round_result' && duel && <section className="battle-feedback" key={step} data-hit={verdict === 'loss'}>
      <Outcome duel={duel} correct={match?.is_correct} />
      <MatchupCard duel={duel} phase={phase} max={data.starting_energy} personal large />
    </section>}
    {is_spectator && <>
      <h1 className="battle-note">에너지 소진! 관전석으로 이동했습니다 {me.final_rank && '(최종 ' + me.final_rank + '위)'}</h1>
      {data.question && <h2 className="panel p-5 text-xl">{data.question.prompt}</h2>}
      <MatchGrid duels={spectator_matches.filter(m => m.id !== match?.id)}
        roundSize={spectator_matches.length} phase={phase} max={data.starting_energy} />
    </>}
  </>
}

export default function BattlePlay({ room, userId }: { room: Room; userId: string }) {
  const live = useBattleLive(room.id, getMyBattleState)
  if (live.removed) return <main className="panel m-auto p-6">
    <p className="mb-4" role="alert">현재 이 방에 참여할 수 없습니다.</p><Link className="btn" to="/">홈으로</Link>
  </main>
  return <main className="battle-play" data-phase={live.sample?.data.battle_phase}>
    <BattleConnection {...live} />
    {live.sample ? <Participant room={room} userId={userId} sample={live.sample} refresh={live.refresh} blocked={live.offline || !!live.error} />
      : !live.error && !live.offline && <p role="status">상대를 확인하고 있어요…</p>}
  </main>
}
