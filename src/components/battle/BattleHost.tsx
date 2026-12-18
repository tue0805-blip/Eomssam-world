import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChartColumn, Square } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useSound } from '../../contexts/SoundContext'
import {
  beginBattleQuestion, finishBattleRoyaleRoom, getBattleArena, prepareNextBattleRound,
  resolveBattleRound, startBattleRoyaleRoom, type BattleArena,
} from '../../lib/battleRoyaleApi'
import { canSettle, maskNameWithO, readAutoAdvance, saveAutoAdvance } from '../../lib/battle'
import { useBattleClock, useBattleLive, type Sample } from '../../lib/useBattleLive'
import { errorText, getClient } from '../../lib/supabase'
import type { Room } from '../../lib/useRoom'
import RoomLobby from '../RoomLobby'
import { MatchGrid } from './MatchupCard'
import { BattleConnection, BattlePodium, BattleTimer } from './BattleParts'

const actions = {
  lobby: startBattleRoyaleRoom, matchup: beginBattleQuestion, question: resolveBattleRound,
  round_result: prepareNextBattleRound, finished: finishBattleRoyaleRoom,
}
const nextLabel = { lobby: '게임 시작', matchup: '문제 시작', question: '라운드 정산', round_result: '다음 라운드', finished: '종료' }
type HostProps = { room: Room; sample: Sample<BattleArena>; refresh: () => void; paused: boolean }

function Arena({ room, sample, refresh, paused }: HostProps) {
  const { data } = sample
  const { battle_phase: phase, battle_round: round, matches, roster, question } = data
  const [masked, setMasked] = useState(true)
  const [auto, setAuto] = useState(() => readAutoAdvance(room.pin))
  const [ending, setEnding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const { seconds, percent, nextIn, remainingMs } = useBattleClock(sample)
  const { play } = useSound()
  const step = round + '-' + phase
  const played = useRef('')
  const acted = useRef('')
  const inFlight = useRef(false)
  const active = roster.filter(p => !p.is_eliminated).length
  const eliminated = roster.filter(p => p.eliminated_round === round)
  const sudden = matches.some(m => m.outcome === 'sudden_death')
  const ready = phase !== 'question' || canSettle(data.submitted_count, active, remainingMs)
  const playing = phase !== 'lobby' && phase !== 'finished'
  const nickname = (name: string) => masked ? maskNameWithO(name) : name

  useEffect(() => {
    if (played.current === step) return
    played.current = step
    setMessage('')
    if (document.fullscreenElement) document.fullscreenElement.scrollTo(0, 0)
    else window.scrollTo(0, 0)
    if (phase === 'matchup') play('menuConfirm')
    if (phase === 'round_result') play(sudden || eliminated.length ? 'stealAlert' : 'chestGood')
    if (phase === 'finished' && round > 0) play('levelUp')
  }, [step, phase, play, round, sudden, eliminated.length])

  async function run(kind: 'next' | 'finish' | 'kick', playerId?: string) {
    if (inFlight.current || paused) return
    inFlight.current = true
    acted.current = step
    setBusy(true)
    setMessage('')
    try {
      if (kind === 'kick') {
        const { error } = await getClient().rpc('kick_player', { p_room_id: room.id, p_player_id: playerId })
          .abortSignal(AbortSignal.timeout(10000))
        if (error) throw error
      } else if (kind === 'finish') await finishBattleRoyaleRoom(room.id)
      else await actions[phase](room.id)
    } catch (err) {
      const code = (err as { message?: string })?.message
      if (code === 'round_still_open') {
        // A clock estimate can be just ahead of the server. It rejected the
        // operation, so a fresh timestamp can safely schedule a later close.
        await new Promise(resolve => window.setTimeout(resolve, 350))
        acted.current = ''
      } else {
        setMessage(errorText(err))
        setEnding(false)
      }
    } finally {
      inFlight.current = false
      setBusy(false)
      refresh()
    }
  }

  // Trigger once per round/phase, even across duplicate Realtime events.
  // Never repeat a mutation whose outcome is unknown after a network failure.
  useEffect(() => {
    if (!playing || paused || busy || !ready || acted.current === step) return
    if (ending) void run('finish')
    else if (auto && (phase === 'question' || nextIn === 0)) void run('next')
  }, [auto, ending, playing, paused, busy, ready, step, nextIn, phase])

  function finish() {
    if (ending) { setEnding(false); return }
    const warning = !ready ? '현재 문제의 응답을 마감한 뒤 바로 종료할까요?'
      : !round || (round === 1 && phase === 'matchup') ? '첫 문제를 시작하지 않고 방을 종료할까요? XP는 지급되지 않습니다.'
      : '게임을 종료하고 지금까지의 생존 순위를 공개할까요?'
    if (!window.confirm(warning)) return
    if (ready) void run('finish')
    else setEnding(true)
  }

  return <div className="battle-host" data-phase={phase}>
    <section aria-label="배틀로얄 관제" className="battle-console">
      <div className="battle-telemetry">
        <strong>{phase === 'lobby' ? 'BATTLE ROYALE' : phase === 'finished' ? 'GAME OVER' : 'ROUND ' + round}</strong>
        <b>{phase === 'lobby' ? '초기 에너지 ' + data.starting_energy + '칸' : '생존 ' + active + ' / ' + roster.length + '명'}</b>
      </div>
      <button type="button" className="battle-switch" role="switch" aria-checked={masked}
        onClick={() => setMasked(value => !value)}>이름 마스킹 <b>{masked ? 'ON' : 'OFF'}</b></button>
      {phase !== 'finished' && <button type="button" className="battle-switch" role="switch" aria-checked={auto}
        onClick={() => {
          saveAutoAdvance(room.pin, !auto)
          setAuto(!auto)
        }}>자동 진행 <b>{auto ? 'ON' : 'OFF'}</b></button>}
      {playing && <>
        <button className="btn" disabled={paused || busy || !ready || ending} onClick={() => void run('next')}>
          {nextLabel[phase]}{auto && phase !== 'question' && nextIn > 0 && ' · ' + nextIn + '초'} <ArrowRight size={18} />
        </button>
        <button className="btn secondary" disabled={paused || busy} onClick={finish}>
          <Square size={14} />{ending ? '종료 예약 취소' : '조기 종료'}
        </button>
      </>}
      {phase === 'finished' && <Link className="btn" to={'/teacher/results/' + room.id}><ChartColumn /> 결과 리포트</Link>}
    </section>
    {message && <p className="error" role="alert">{message}</p>}
    {ending && phase === 'question' && <p role="status" className="battle-note">현재 문제 응답 마감 후 자동으로 종료합니다.</p>}
    {phase === 'lobby' && <>
      {roster.length < 2 && <p className="battle-note">두 명 이상 입장하면 대결을 시작할 수 있어요.</p>}
      <RoomLobby room={room} busy={busy || paused} players={roster.map(p => ({ ...p, nickname: nickname(p.nickname) }))}
        advance={a => a === 'start' ? void run('next') : finish()}
        kick={player => {
          if (window.confirm(player.nickname + ' 학생을 강제 퇴장할까요?')) void run('kick', player.player_id)
        }} />
    </>}
    {question && seconds !== null && <section className="battle-problem panel">
      <div>
        <b>{data.submitted_count} / {active}명 응답 완료</b>
        {room.shuffle_choices && <span className="text-base text-gold">학생별 보기 순서 다름</span>}
        <BattleTimer key={round} seconds={seconds} percent={percent} />
      </div>
      <h2>{question.prompt}</h2>
      <ol>{question.choices.map((option, index) =>
        <li className="play-choice" key={index}>{!room.shuffle_choices && <span className="choice-number">{index + 1}</span>}{option}</li>)}</ol>
    </section>}
    {data.correct_answer && <div className="border-2 border-mint bg-mint/10 px-4 py-2 text-center text-lg text-mint" role="status">
      {phase === 'finished' ? '마지막 문제 정답' : '정답'} <strong className="ml-2 font-sans text-3xl whitespace-pre-line wrap-anywhere">{data.correct_answer}</strong>
    </div>}
    {phase === 'round_result' && (
      sudden ? <p className="battle-note danger" role="alert">서든데스! 동시 탈락 무효 · 에너지 1칸으로 재대결</p>
        : <p className="battle-note" role="status">{eliminated.length
          ? '이번 라운드 탈락 ' + eliminated.length + '명 · ' + eliminated.map(p => nickname(p.nickname)).join(', ')
          : '이번 라운드 전원 생존!'}</p>
    )}
    {playing && <MatchGrid duels={matches} phase={phase} max={data.starting_energy} masked={masked} />}
    {phase === 'finished' && <BattlePodium players={roster} masked={masked} />}
  </div>
}

export default function BattleHost({ room }: { room: Room }) {
  const live = useBattleLive(room.id, getBattleArena)
  return <>
    <BattleConnection {...live} />
    {live.sample ? <Arena room={room} sample={live.sample} paused={!!live.error || live.offline} refresh={live.refresh} />
      : !live.error && !live.offline && <p role="status">배틀 아레나를 여는 중…</p>}
  </>
}
