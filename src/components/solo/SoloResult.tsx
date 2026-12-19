import { Link } from 'react-router-dom'
import { PixelCrown, PixelPlanet } from '../pixel/PixelIcons'
import { soloNames, type FinishedSolo } from '../../lib/soloApi'
import type { SoloActions } from './SoloLobby'

export default function SoloResult({ run, start, busy, problem }: SoloActions & { run: FinishedSolo }) {
  const { session_state: state, summary } = run
  const { quiz_set_id: quiz, shuffle_choices: shuffle, solo_mode: mode } = state
  const count = summary.wrong_question_count
  return <>
    <section className="panel solo-result">
      <div className="flex flex-wrap items-center justify-center gap-3">
        {summary.is_record ? <span className="solo-record"><PixelCrown size={36} /> NEW RECORD!</span> : <PixelPlanet size={42} />}
        <span className="font-pixel text-brand">{soloNames[mode]} · {summary.ended_early ? '중도 종료' : '탐험 완료'}</span>
      </div>
      <h1>{state.quiz_title}</h1>
      <p className="solo-total">{summary.score.toLocaleString()} <small>PTS</small></p>
      <dl>
        <div><dt>정답</dt><dd className="text-mint">{summary.correct_count}</dd></div>
        <div><dt>오답</dt><dd className="text-alert">{summary.wrong_count}</dd></div>
        <div><dt>정답률</dt><dd>{summary.accuracy}%</dd></div>
        <div><dt>최대 콤보</dt><dd>{summary.max_streak}</dd></div>
      </dl>
      <p className="font-pixel text-xl font-bold text-mint">+{summary.xp_awarded} XP</p>
      {summary.daily_cap_reached && <p className="text-gold">오늘 연습 XP 완료! 이후에도 자유롭게 연습할 수 있습니다</p>}
      {mode === 'review_wrong' ? <p className="text-muted">오답 복습은 XP 없이 연습하는 모드예요.</p>
        : summary.ended_early && summary.correct_count < 3 && <p className="text-muted">중간에 마칠 때는 정답이 3개 이상이어야 XP를 받을 수 있어요.</p>}
    </section>
    {count > 0 ? <details className="solo-log" open>
      <summary>틀린 문제 확인하기 · {summary.wrong_count}개</summary>
      <ol>
        {summary.wrong_items.map(item => <li key={item.step_index}>
          <strong><span className="text-brand">Q.{item.step_index + 1}</span> {item.prompt}</strong>
          <p className="text-alert">내 답　<s>{item.selected_text}</s></p>
          <p className="text-mint">정답　{item.correct_text}</p>
        </li>)}
      </ol>
    </details> : summary.correct_count > 0 && <p className="text-center text-mint">푼 문제를 모두 맞혔어요!</p>}
    <div className="solo-result-actions">
      {problem && <p className="error" role="alert">{problem}</p>}
      {summary.can_replay ? <>
        {count > 0 && <button className="btn" disabled={busy} onClick={() => start(quiz, 'review_wrong', shuffle, state.session_id)}>
          🔥 틀린 문제만 다시 풀기 ({count}문항)
        </button>}
        <button className="btn secondary" disabled={busy}
          onClick={() => start(quiz, mode === 'review_wrong' ? 'study' : mode, shuffle)}>
          같은 퀴즈 다시 도전{mode === 'review_wrong' && ' (단원 전체)'}
        </button>
      </> : <p>이 퀴즈는 보관된 버전입니다. 목록에서 새 퀴즈를 선택해 주세요.</p>}
      <Link className="btn secondary" to="/solo" replace>퀴즈 목록으로</Link>
    </div>
  </>
}
