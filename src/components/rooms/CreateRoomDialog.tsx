import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Search } from 'lucide-react'
import { useSound } from '../../contexts/SoundContext'
import { createStudentRoom, getStudentPlayableQuizzes, type CreateStudentRoomInput, type StudentPlayableQuiz } from '../../lib/studentRoomsApi'
import { errorText } from '../../lib/supabase'
import Dialog from '../Dialog'
import { modes } from './RoomBadges'

function Options({ label, values, unit, value, choose }: {
  label: string; values: number[]; unit: string; value: number; choose: (n: number) => void
}) {
  return <fieldset>
    <legend>{label}</legend>
    <div className="arena-options">
      {values.map(n => <button key={n} type="button" aria-pressed={value === n}
        onClick={() => choose(n)}>{n}{unit}</button>)}
    </div>
  </fieldset>
}

export default function CreateRoomDialog({ close, refresh }: { close: () => void; refresh: () => void }) {
  const navigate = useNavigate()
  const { play } = useSound()
  const [quizzes, setQuizzes] = useState<StudentPlayableQuiz[]>()
  const [search, setSearch] = useState('')
  const [step, setStep] = useState(1)
  const [input, setInput] = useState<CreateStudentRoomInput>({
    quizSetId: '', gameMode: 'classic', maxPlayers: 20, durationSec: 300, allowStealSwap: true,
    stealSwapTimeoutSec: 15, startingEnergy: 5, shuffleChoices: true,
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = quizzes?.find(q => q.id === input.quizSetId)
  const matches = quizzes?.filter(q => q.title.toLowerCase().includes(search.trim().toLowerCase()))
  const update = (patch: Partial<CreateStudentRoomInput>) => setInput(prev => ({ ...prev, ...patch }))

  useEffect(() => {
    let active = true
    getStudentPlayableQuizzes().then(list => { if (active) setQuizzes(list) })
      .catch(err => { if (active) setError(errorText(err)) })
    return () => { active = false }
  }, [])

  async function next() {
    if (!selected || busy) return
    if (step < 3) {
      play('menuMove')
      setStep(step + 1)
      return
    }
    setBusy(true)
    try {
      const { pin_code } = await createStudentRoom(input)
      play('menuConfirm')
      navigate('/play/' + pin_code)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
      refresh()
    }
  }

  return <Dialog title="새 방 만들기" close={() => { if (!busy) close() }}>
    <div className="arena-wizard">
      <ol className="arena-steps">
        {['퀴즈 선택', '게임 모드', '세부 옵션'].map((label, i) =>
          <li key={label} aria-current={step === i + 1 ? 'step' : undefined}>{i + 1}. {label}</li>)}
      </ol>
      {step === 1 ? <>
        <label className="relative"><Search className="absolute top-3.5 left-3 text-muted" size={20} />
          <input className="field pl-10!" aria-label="퀴즈 검색" placeholder="퀴즈 이름 검색" type="search"
            value={search} onChange={e => { setSearch(e.target.value); update({ quizSetId: '' }) }} />
        </label>
        <div className="arena-picks" role="group" aria-label="퀴즈 선택">
          {!error && !matches && <p role="status">퀴즈를 불러오는 중…</p>}
          {matches?.length === 0 && <p className="text-muted">{quizzes?.length
            ? '검색 결과가 없습니다.' : '공개된 퀴즈가 없습니다. 선생님께 문의해 주세요.'}</p>}
          {matches?.map(q => <button key={q.id} type="button" aria-pressed={selected === q}
            onClick={() => update({ quizSetId: q.id })}>
            <span className="wrap-anywhere">{q.title}</span>
            <small className="shrink-0">{q.question_count}문항</small>
          </button>)}
        </div>
      </> : <p className="arena-selection">{selected?.title} · {selected?.question_count}문항
        {step === 3 && <strong>{modes[input.gameMode].name}</strong>}</p>}
      {step === 2 && <div className="arena-picks">
        {(Object.keys(modes) as CreateStudentRoomInput['gameMode'][]).map(mode => {
          const { name, icon: Icon } = modes[mode]
          return <button key={mode} type="button" data-mode={mode} aria-pressed={mode === input.gameMode}
            onClick={() => update({ gameMode: mode })}>
            <Icon size={42} /><span className="mr-auto">{name}</span>{mode === input.gameMode && <Check />}
          </button>
        })}
      </div>}
      {step === 3 && <>
        <Options label="최대 인원" values={[4, 8, 15, 20]} value={input.maxPlayers} unit="명" choose={maxPlayers => update({ maxPlayers })} />
        <label><input type="checkbox" checked={input.shuffleChoices}
          onChange={e => update({ shuffleChoices: e.target.checked })} />선지 랜덤 섞기</label>
        {input.gameMode === 'gold_quest' && <>
          <Options label="제한 시간" values={[3, 5, 7]} value={input.durationSec / 60} unit="분" choose={n => update({ durationSec: n * 60 })} />
          <label><input type="checkbox" checked={input.allowStealSwap}
            onChange={e => update({ allowStealSwap: e.target.checked })} />뺏기·바꾸기 허용</label>
          {input.allowStealSwap && <Options label="선택 제한시간" values={[10, 15, 20]} value={input.stealSwapTimeoutSec}
            unit="초" choose={stealSwapTimeoutSec => update({ stealSwapTimeoutSec })} />}
        </>}
        {input.gameMode === 'battle_royale' && <Options label="초기 에너지" values={[3, 5, 7]}
          value={input.startingEnergy} unit="칸" choose={startingEnergy => update({ startingEnergy })} />}
        <p className="text-sm text-muted">자동 진행 · 방장도 함께 플레이합니다. 게임이 끝날 때까지 이 창을 열어 두세요.</p>
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="flex gap-3">
        {step > 1 && <button className="btn secondary" disabled={busy} onClick={() => { setError(''); setStep(step - 1) }}>이전</button>}
        <button className="btn flex-1" disabled={!selected || busy} onClick={next}>
          {busy ? '만드는 중…' : step === 3 ? '방 만들기' : '다음'}<ArrowRight size={18} />
        </button>
      </div>
    </div>
  </Dialog>
}
