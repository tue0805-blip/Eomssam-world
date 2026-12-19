import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelFlask, PixelPlanet } from '../pixel/PixelIcons'
import { PixelMonster } from './PixelMonsters'
import { useSound } from '../../contexts/SoundContext'
import { getRpgLevel } from '../../lib/rpgLevel'
import { getSoloCatalog, soloNames, type SoloCatalog, type SoloMode, type SoloQuiz } from '../../lib/soloApi'
import type { Profile } from '../../lib/student'
import { errorText } from '../../lib/supabase'

export type SoloActions = {
  start: (quiz: string, mode: SoloMode, shuffle: boolean, source?: string) => void
  busy: boolean
  problem: string
}

function Best({ quiz, mode }: { quiz: SoloQuiz; mode: SoloMode }) {
  if (mode === 'study' && quiz.best_study_accuracy !== null)
    return <span className="text-gold">최고 정답률 {quiz.best_study_accuracy}%</span>
  if (mode === 'survival' && quiz.best_survival_score !== null)
    return <span className="text-gold">서바이벌 최고 {quiz.best_survival_score.toLocaleString()}점 · {quiz.best_survival_streak}콤보</span>
  return <span className="text-muted">아직 기록이 없어요</span>
}

function Explorer({ profile, catalog }: { profile: Profile; catalog: SoloCatalog }) {
  const { level, rankTitle } = getRpgLevel(catalog.total_xp)
  const { solo_daily_xp_cap: cap, today_solo_xp: xp, remaining_daily_xp: left } = catalog
  return <section className="panel solo-hero">
    <div className="solo-portrait"><PixelAvatar avatarId={profile.avatar_id} size={80} /></div>
    <div>
      <p className="pixel-caption">SOLO LAB</p>
      <h1>싱글플레이</h1>
      <p className="font-pixel text-sm"><b className="text-gold">LV.{level}</b> {rankTitle} · {profile.display_name}</p>
    </div>
    <div className="solo-daily">
      <p className="flex flex-wrap items-center justify-between gap-1 font-pixel font-bold">
        오늘 연습 XP <span className="text-mint">{xp}{cap > 0 && ' / ' + cap} XP</span>
      </p>
      {cap > 0 && <div className="hp-gauge my-2"><div className="bg-mint" style={{ width: Math.min(100, 100 * xp / cap) + '%' }} /></div>}
      <p className="text-sm text-muted">{profile.role === 'teacher' ? '교사 테스트는 XP를 지급하지 않아요.'
        : !cap ? '지금은 XP 없이 연습만 할 수 있어요.'
        : left ? '오늘 ' + left + ' XP 더 받을 수 있어요. 한국 시간 자정에 초기화돼요.'
        : '오늘 연습 XP 완료! 이후에도 자유롭게 연습할 수 있습니다'}</p>
    </div>
  </section>
}

type LobbyProps = SoloActions & { profile: Profile; open: (id: string) => void }

export default function SoloLobby({ profile, open, start, problem, busy }: LobbyProps) {
  const { play } = useSound()
  const [catalog, setCatalog] = useState<SoloCatalog>()
  const [mode, setMode] = useState<'study' | 'survival'>('study')
  const [shuffle, setShuffle] = useState(true)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let alive = true
    setError('')
    const load = () => getSoloCatalog().then(data => {
      if (alive) { setCatalog(data); setError('') }
    }).catch(err => { if (alive) setError(errorText(err)) })
    void load()
    const resume = () => { if (!document.hidden) void load() }
    document.addEventListener('visibilitychange', resume)
    return () => { alive = false; document.removeEventListener('visibilitychange', resume) }
  }, [reload])

  const quizzes = catalog?.quizzes.filter(q => q.title.toLowerCase().includes(query.trim().toLowerCase()))
  const last = catalog?.active_run
  return <>
    {error && <p role="alert" className="error">{error} <button onClick={() => setReload(n => n + 1)}>다시 확인</button></p>}
    {!catalog && !error && <p role="status">퀴즈 목록을 불러오는 중…</p>}
    {catalog && <>
      <Explorer profile={profile} catalog={catalog} />
      {last && <div className="solo-resume">
        <div><p className="text-sm text-brand">{soloNames[last.solo_mode]} · {last.current_index}문항 풀이</p>
          <strong>{last.quiz_title}</strong></div>
        <button className="btn secondary" disabled={busy} onClick={() => open(last.session_id)}>이어하기</button>
      </div>}
      <div className="solo-modes" role="group" aria-label="연습 모드">
        {(['study', 'survival'] as const).map(value => {
          const study = value === 'study'
          return <button key={value} aria-pressed={mode === value} disabled={busy}
            onClick={() => { play('menuMove'); setMode(value) }}>
            {study ? <PixelFlask size={68} /> : <PixelMonster wave={1} />}
            <span>
              <span className="pixel-caption">{study ? 'STUDY RUN' : 'RPG SURVIVAL'}</span>
              <strong>{soloNames[value]}</strong>
              <span className="solo-mode-note">{study ? '한 단원을 끝까지 풀고 틀린 문제만 다시 도전!' : '하트 3개로 도전! 3콤보마다 새 몬스터 등장'}</span>
            </span>
          </button>
        })}
      </div>
      <section>
        <div className="solo-filters">
          <h2 className="text-xl">퀴즈 선택 <span className="text-brand">{quizzes?.length}</span></h2>
          <button role="switch" aria-checked={shuffle} disabled={busy} onClick={() => { play('menuMove'); setShuffle(!shuffle) }}>
            선지 랜덤 섞기 <b>{shuffle ? 'ON' : 'OFF'}</b>
          </button>
          <label className="relative"><Search size={19} aria-hidden />
            <input type="search" className="field" placeholder="퀴즈 제목 검색" aria-label="퀴즈 제목 검색"
              value={query} onChange={e => setQuery(e.target.value)} />
          </label>
        </div>
        {problem && <p className="error my-4" role="alert">{problem}</p>}
        <div className="solo-grid">
          {quizzes?.map(quiz => <article key={quiz.id}>
            <p className="flex items-center gap-2 font-pixel text-sm text-brand">
              <PixelPlanet size={26} />{quiz.question_count}문항
              {quiz.play_count > 0 && <span className="ml-auto text-muted">{quiz.play_count}회 탐험</span>}
            </p>
            <h3>{quiz.title}</h3>
            <Best quiz={quiz} mode={mode} />
            <button className="btn" disabled={busy} onClick={() => start(quiz.id, mode, shuffle)}>
              {busy ? '준비 중…' : '▶ 출발하기'}
            </button>
          </article>)}
        </div>
        {!quizzes?.length && <p className="p-6 text-center text-muted">{query ? '제목이 일치하는 퀴즈가 없어요.' : '아직 연습할 퀴즈가 없어요.'}</p>}
      </section>
      <details className="solo-log">
        <summary>최근 솔로 탐험 기록 <span className="text-brand">{catalog.recent_runs.length}</span></summary>
        {catalog.recent_runs.map(run => <button key={run.session_id} disabled={busy} onClick={() => open(run.session_id)}>
          <span><span className="text-brand">{soloNames[run.solo_mode]}</span> · {run.quiz_title}
            <small className="block text-muted">{new Date(run.finished_at).toLocaleString('ko-KR')}{run.ended_early && ' · 중도 종료'}</small>
          </span>
          <span>{run.score.toLocaleString()}점 · <span className="text-mint">+{run.xp_awarded} XP</span>  〉</span>
        </button>)}
        {!catalog.recent_runs.length && <p className="p-4 text-muted">완료한 탐험이 여기에 기록돼요.</p>}
      </details>
    </>}
  </>
}
