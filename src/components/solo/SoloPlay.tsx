import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Dialog from '../Dialog'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelBolt, PixelHeart } from '../pixel/PixelIcons'
import { PixelMonster, waveMonster } from './PixelMonsters'
import { useSound } from '../../contexts/SoundContext'
import { buildShuffledChoices } from '../../lib/choiceShuffle'
import {
  finishSoloSessionEarly, soloNames, submitSoloAnswer, type PlayingSolo, type SoloFeedback, type SoloSnapshot,
} from '../../lib/soloApi'
import type { Profile } from '../../lib/student'
import { errorText } from '../../lib/supabase'

type Props = {
  run: PlayingSolo
  profile: Profile
  advance: (next: SoloSnapshot) => void
  reload: () => void
}

// Keep the submitted question on screen while the HUD reflects the committed state.
// The parent mounts a new step only when the learner advances.
export default function SoloPlay({ run, profile, advance, reload }: Props) {
  const { session_state: before, question } = run
  const { session_id: id, current_index: index, solo_mode: mode, wave } = before
  const survival = mode === 'survival'
  const { play } = useSound()
  const [feedback, setFeedback] = useState<SoloFeedback & { selected: number }>()
  const [quitting, setQuitting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const nextButton = useRef<HTMLButtonElement>(null)
  const state = feedback?.next.session_state ?? before
  const items = buildShuffledChoices(question.options, [id, question.id, index].join(':'), before.shuffle_choices)
  const hit = feedback && !feedback.is_correct && survival

  useEffect(() => {
    if (!feedback || quitting || busy || error) return
    nextButton.current?.scrollIntoView({ block: 'nearest' })
    function shortcut(event: KeyboardEvent) {
      if (event.key !== 'Enter' && event.key !== ' ') return
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
      if (event.target !== document.body && event.target !== nextButton.current) return
      event.preventDefault()
      if (!event.repeat) nextButton.current?.click()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [feedback, quitting, busy, error])

  async function commit(selected?: number) {
    if (locked.current || error || (feedback && selected !== undefined)) return
    locked.current = true
    setBusy(true)
    setQuitting(false)
    try {
      if (selected === undefined) {
        advance(await finishSoloSessionEarly(id))
      } else {
        const result = await submitSoloAnswer(id, selected, index)
        setFeedback({ ...result, selected })
        if (result.is_correct) play('correct', { streak: result.next.session_state.current_streak })
        else play('wrong')
      }
    } catch (err) {
      // A lost response may already have committed. Recover the server step before another attempt.
      setError(errorText(err))
    } finally {
      setBusy(false)
      locked.current = false
    }
  }

  return <div className={'solo-play' + (hit ? ' solo-shake' : '')}>
    <header className="solo-hud">
      <div className="solo-strip">
        <h1><span className="text-brand">{soloNames[mode]}</span> · {before.quiz_title}</h1>
        {!feedback?.next.summary && <button disabled={busy || !!error} onClick={() => setQuitting(true)}>그만두기</button>}
      </div>
      <div className="solo-values">
        {survival ? <div className="flex" role="img" aria-label={'남은 하트 ' + state.hp + '개'}>
          {Array.from({ length: state.max_hp }, (_, i) => <PixelHeart size={30} key={i}
            className={i < state.hp ? '' : hit && i === state.hp ? 'solo-broken' : 'solo-empty'} />)}
        </div> : <b>{index + 1} / {before.total_questions} 문항</b>}
        <span className="solo-score">{state.score.toLocaleString()} <small>PTS</small></span>
        <span className="solo-combo"><PixelBolt size={22} />{state.current_streak} COMBO</span>
      </div>
      {!survival && <div className="hp-gauge"><div className="bg-brand" style={{ width: 100 * (index + 1) / before.total_questions + '%' }} /></div>}
    </header>
    {survival && <section className="solo-stage">
      <div className={'solo-fighter' + (hit ? ' solo-hit' : '')}><PixelAvatar avatarId={profile.avatar_id} size={76} /></div>
      <div className="solo-boss">
        <p className="pixel-caption">WAVE {wave}</p>
        <h2>{waveMonster(wave).name}</h2>
        <div className="solo-health" aria-label="다음 웨이브까지 필요한 연속 정답">
          {[0, 1, 2].map(i => <span key={i} className={state.wave === wave && i >= state.current_streak % 3 ? 'alive' : ''} />)}
        </div>
      </div>
      <div className={'solo-fighter' + (feedback?.is_correct ? ' solo-hit' : '')}><PixelMonster wave={wave} size={88} /></div>
    </section>}
    <section className="panel solo-question">
      <p className="pixel-caption">Q.{String(index + 1).padStart(2, '0')}</p>
      <h2 className="question-text">{question.prompt}</h2>
    </section>
    <div className="solo-answers">
      {items.map(({ originalIndex, displayIndex, text }) => {
        const correct = feedback?.correct_index === originalIndex
        const wrong = !correct && feedback?.selected === originalIndex
        return <button key={originalIndex} disabled={busy || !!feedback || !!error}
          className={'play-choice' + (correct ? ' correct' : wrong ? ' solo-wrong' : '')}
          onClick={() => commit(originalIndex)}>
          <span className="choice-number">{correct ? '✓' : wrong ? '×' : displayIndex + 1}</span>
          <span>{text}</span>
        </button>
      })}
    </div>
    {error ? <div className="grid gap-3 text-center">
      <p className="error" role="alert">{error}</p>
      <button className="btn" onClick={reload}>진행 상태 다시 불러오기</button>
      <Link className="text-brand" replace to="/solo">퀴즈 목록으로</Link>
    </div> : busy ? <p role="status" className="text-center">기록 저장 중…</p>
      : feedback && <div className="solo-feedback">
        <p role="status">{feedback.is_correct
          ? <><b className="text-mint">정답!</b> <b className="solo-points">+{feedback.earned_points} PTS</b>{wave !== state.wave && ' · 몬스터 격파!'}</>
          : <><b className="text-alert">아쉬워요!</b> 정답은 <b className="text-mint">{question.options[feedback.correct_index]}</b> 입니다!</>}</p>
        <button className="btn" ref={nextButton} onClick={() => advance(feedback.next)}>
          {feedback.next.summary ? '결과 보기' : '다음 문제'} <small className="hidden sm:inline">(Enter / Space)</small> ▶
        </button>
      </div>}
    {quitting && <Dialog title="탐험을 마칠까요?" close={() => setQuitting(false)}>
      <p>지금까지 푼 기록으로 마감합니다. {mode === 'review_wrong' || profile.role === 'teacher'
        ? '이번 연습은 XP가 지급되지 않아요.' : '중간에 마칠 때는 3문항 이상 맞혀야 남은 한도 내에서 XP를 받을 수 있어요.'}</p>
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button className="btn secondary" onClick={() => setQuitting(false)}>계속 풀기</button>
        <button className="btn" onClick={() => commit()}>탐험 종료</button>
      </div>
    </Dialog>}
  </div>
}
