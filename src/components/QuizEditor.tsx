import { useEffect, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { ArrowDown, ArrowUp, Check, Plus, Save, Trash2 } from 'lucide-react'
import { errorText, getClient } from '../lib/supabase'
import { validateQuestion, type QuizQuestion } from '../lib/quizCsvParser'
import CsvImport from './CsvImport'

export type QuizDraft = { id: string | null; title: string; questions: QuizQuestion[] }

function blankQuestion(): QuizQuestion {
  return {
    prompt: '', options: ['', '', '', ''], correct_index: -1,
    time_limit_seconds: 30, base_points: 1000,
  }
}

function QuestionFields({ question: q, change }: {
  question: QuizQuestion; change: (patch: Partial<QuizQuestion>) => void
}) {
  function resize(size: number) {
    if (size < q.options.length && q.options.slice(size).some(o => o.trim()) &&
      !window.confirm('보기 수를 줄이면 뒤쪽 보기가 삭제됩니다. 계속할까요?')) return
    change({
      options: Array.from({ length: size }, (_, i) => q.options[i] ?? ''),
      correct_index: q.correct_index < size ? q.correct_index : -1,
    })
  }

  return (
    <>
      <label className="grid gap-2">문제
        <textarea className="field min-h-24 py-3!" placeholder="학생에게 보여 줄 문제를 입력하세요."
          value={q.prompt} onChange={e => change({ prompt: e.target.value })}/>
      </label>
      <div className="flex items-center justify-between gap-3">
        <p className="font-bold">정답 번호를 선택하세요.</p>
        <select className="border-2 bg-well p-2 font-bold" aria-label="보기 수"
          value={q.options.length} onChange={e => resize(Number(e.target.value))}>
          {[2, 3, 4].map(count => <option key={count} value={count}>{count}지선다</option>)}
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {q.options.map((text, i) => {
          const correct = q.correct_index === i
          return (
            <div key={i} className={'flex min-w-0 items-center gap-2 border-2 p-2 focus-within:border-brand ' +
              (q.options.length === 3 ? 'sm:last:col-span-2 ' : '') +
              (correct ? 'bg-mint/10 border-mint' : 'border-line')}>
              <button type="button" aria-pressed={correct} aria-label={i + 1 + '번을 정답으로 선택'}
                onClick={() => change({ correct_index: i })}
                className={'grid size-10 shrink-0 place-items-center border-2 font-extrabold ' +
                  (correct ? 'bg-mint text-night border-mint' : 'hover:bg-plasma/15')}>
                {correct ? <Check /> : i + 1}
              </button>
              <textarea rows={Math.min(4, text.split('\n').length)} aria-label={'보기 ' + (i + 1)}
                className="min-h-10 w-full min-w-0 resize-y px-1 py-1.5 font-semibold outline-none!"
                placeholder={'보기 ' + (i + 1)} value={text}
                onChange={e => change({ options: q.options.map((o, j) => j === i ? e.target.value : o) })} />
            </div>
          )
        })}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <label className="grid min-w-0 gap-2">제한 시간(초)
          <input className="field" type="number" inputMode="numeric" min={5} max={300}
            value={Number.isNaN(q.time_limit_seconds) ? '' : q.time_limit_seconds}
            onChange={e => change({ time_limit_seconds: e.target.valueAsNumber })}/>
        </label>
        <label className="grid min-w-0 gap-2">기본 배점
          <input className="field" type="number" inputMode="numeric" min={1} max={10000}
            value={Number.isNaN(q.base_points) ? '' : q.base_points}
            onChange={e => change({ base_points: e.target.valueAsNumber })}/>
        </label>
      </div>
    </>
  )
}

export default function QuizEditor({ initial, onClose }: { initial: QuizDraft; onClose: (message?: string) => void }) {
  const [title, setTitle] = useState(initial.title)
  const [questions, setQuestions] = useState(initial.questions.length ? initial.questions : [blankQuestion()])
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const q = questions[active]
  const placeholder = questions.length === 1 && !q.prompt && q.options.every(option => !option)
    && q.correct_index === -1 && q.time_limit_seconds === 30 && q.base_points === 1000
  const blocker = useBlocker(dirty)

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm('저장하지 않은 변경이 있어요. 이 화면을 떠날까요?')) blocker.proceed()
    else blocker.reset()
  }, [blocker])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function update(next: QuizQuestion[], index: number) {
    setQuestions(next)
    setActive(index)
    setDirty(true)
    setError('')
  }

  function move(by: number) {
    const next = [...questions]
    const target = active + by
    next[active] = next[target]
    next[target] = q
    update(next, target)
  }

  function remove() {
    if (!window.confirm((active + 1) + '번 문항을 삭제할까요?')) return
    const next = questions.filter((_, i) => i !== active)
    if (next.length) update(next, Math.min(active, next.length - 1))
    else update([blankQuestion()], 0)
  }

  async function save() {
    if (!title.trim() || Array.from(title.trim()).length > 120) {
      setError('퀴즈 제목을 1~120자로 입력하세요.')
      return
    }
    for (const [i, question] of questions.entries()) {
      const problems = validateQuestion(question)
      if (problems.length) {
        setActive(i)
        setError((i + 1) + '번 문항 · ' + problems.join(' '))
        return
      }
    }
    setBusy(true)
    setError('')
    const { error } = await getClient().rpc('save_quiz', {
      p_quiz_set_id: initial.id,
      p_title: title.trim(),
      p_questions: questions.map(item => ({
        ...item, prompt: item.prompt.trim(), options: item.options.map(value => value.trim()),
      })),
    })
    if (error) {
      setError(errorText(error))
      setBusy(false)
    } else onClose('퀴즈를 저장했어요.')
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-5 pt-3 pb-12">
      <fieldset className="min-w-0" disabled={busy}>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <h1 className="font-black text-3xl">{initial.id ? '퀴즈 편집' : '새 퀴즈'}</h1>
          <div className="flex items-center gap-5">
            <button className="font-bold" onClick={() => {
              if (!dirty || window.confirm('저장하지 않은 변경을 취소할까요?')) onClose()
            }}>취소</button>
            <button className="btn" onClick={save}><Save size={19}/>{busy ? '저장 중…' : '저장'}</button>
          </div>
        </div>
        <div className="panel mb-6 flex flex-wrap items-center gap-5 p-5">
          <input className="field flex-1 basis-72" value={title} placeholder="퀴즈 제목을 입력하세요" aria-label="퀴즈 제목"
            onChange={e => { setTitle(e.target.value); setDirty(true); setError('') }}/>
          <CsvImport remaining={200 - (placeholder ? 0 : questions.length)}
            onImport={rows => placeholder ? update(rows, 0) : update([...questions, ...rows], questions.length)} />
        </div>
        {error && <p className="error mb-5 border-2 bg-crimson/10 p-3" role="alert">{error}</p>}
        <div className="grid gap-6 items-start lg:grid-cols-[18rem_minmax(0,1fr)]">
          <section className="panel grid min-w-0 gap-4 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">문항 목록 · {questions.length}</h2>
              <button disabled={questions.length >= 200} className="flex items-center gap-1 font-bold text-brand"
                onClick={() => update([...questions, blankQuestion()], questions.length)}>
                <Plus size={18}/> 문항 추가
              </button>
            </div>
            <select className="field lg:hidden!" aria-label="편집할 문항" value={active} onChange={e => setActive(Number(e.target.value))}>
              {questions.map((item, i) => <option key={i} value={i}>{i + 1}. {item.prompt || '새 문제'}</option>)}
            </select>
            <ol className="hidden max-h-96 overflow-auto lg:grid gap-2 min-w-0">
              {questions.map((item, i) => (
                <li key={i} className="min-w-0">
                  <button className={'w-full flex gap-3 text-left p-3 font-bold ' +
                    (active === i ? 'bg-plasma/20 text-brand border-l-4 border-brand' : 'bg-well hover:bg-plasma/15')}
                    aria-current={active === i} onClick={() => setActive(i)}>
                    <span>{i + 1}</span><span className="truncate">{item.prompt || '새 문제'}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
          <section className="panel grid min-w-0 gap-5 p-5 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-2xl font-black">문제 {active + 1}</h2>
              <div className="flex gap-1">
                <button className="p-2" aria-label="문항 위로 이동" disabled={!active} onClick={() => move(-1)}><ArrowUp size={21}/></button>
                <button className="p-2" aria-label="문항 아래로 이동" disabled={active === questions.length - 1}
                  onClick={() => move(1)}><ArrowDown size={21}/></button>
                <button className="p-2 text-alert" aria-label="문항 삭제" onClick={remove}><Trash2 size={21}/></button>
              </div>
            </div>
            <QuestionFields question={q} change={patch => update(questions.map((item, i) =>
              i === active ? { ...item, ...patch } : item), active)} />
          </section>
        </div>
      </fieldset>
    </main>
  )
}
