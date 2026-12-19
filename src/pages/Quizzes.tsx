import { useState } from 'react'
import { ArrowLeft, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PixelFlask } from '../components/pixel/PixelIcons'
import QuizEditor, { type QuizDraft } from '../components/QuizEditor'
import { useCreateRoom, useQuizzes, type QuizSummary } from '../lib/quizzes'
import { toggleQuizStudentPlayable } from '../lib/studentRoomsApi'
import { errorText, getClient } from '../lib/supabase'

export default function Quizzes() {
  const { quizzes, loading, error, refresh } = useQuizzes()
  const creation = useCreateRoom()
  const [draft, setDraft] = useState<QuizDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const disabled = busy || creation.creating

  function done(message = '') {
    setProblem('')
    setNotice(message)
    setDraft(null)
    if (message) refresh()
  }

  async function edit(quiz: QuizSummary) {
    setBusy(true)
    done()
    const { data, error } = await getClient().from('questions')
      .select('prompt,options,correct_index,time_limit_seconds,base_points')
      .eq('quiz_set_id', quiz.id).order('position')
    if (error) setProblem(errorText(error))
    else setDraft({ id: quiz.id, title: quiz.title, questions: data })
    setBusy(false)
  }

  async function changeVisibility(quiz: QuizSummary) {
    setBusy(true)
    done()
    try {
      await toggleQuizStudentPlayable(quiz.id, !quiz.is_student_playable)
      done(quiz.is_student_playable ? '자유 대전과 싱글플레이에서 숨겼어요.' : '자유 대전과 싱글플레이에 공개했어요.')
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(quiz: QuizSummary) {
    if (!window.confirm('“' + quiz.title + '” 퀴즈를 목록에서 삭제할까요? 종료된 게임 기록은 유지됩니다.')) return
    setBusy(true)
    done()
    const { error } = await getClient().rpc('delete_quiz', { p_quiz_set_id: quiz.id })
    if (error) setProblem(errorText(error))
    else done('퀴즈를 삭제했어요.')
    setBusy(false)
  }

  if (draft) return <QuizEditor initial={draft} onClose={done} />
  const message = error || problem || creation.error
  return (
    <main className="mx-auto w-full max-w-5xl px-5 pt-3 pb-12">
      <Link to="/teacher" className="inline-flex gap-2 font-bold hover:text-brand"><ArrowLeft size={20} /> 대시보드</Link>
      <div className="my-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-black text-3xl sm:text-4xl">퀴즈 관리</h1>
        <button className="btn" disabled={disabled} onClick={() => setDraft({ id: null, title: '', questions: [] })}>
          <Plus size={20}/> 새 퀴즈
        </button>
      </div>
      <p className="mb-5 text-muted">‘학생 자유 대전 공개’를 켜면 싱글플레이에서도 문제를 풀고 정답을 확인할 수 있어요. 시험용 퀴즈는 공개를 꺼 주세요.</p>
      {notice && <p role="status" className="mb-5 font-bold text-mint">{notice}</p>}
      {message && <p role="alert" className="error mb-5">{message}</p>}
      {loading ? <p role="status">목록을 불러오는 중…</p> :
        !quizzes.length && !error ? (
          <section className="panel grid justify-items-center text-center gap-4 p-10">
            <PixelFlask size={64} />
            <h2 className="text-2xl font-black">첫 퀴즈를 만들어 보세요.</h2>
            <p>새 퀴즈를 열고 문제를 직접 입력하거나 CSV 파일에서 불러올 수 있어요.</p>
          </section>
        ) : (
          <ul className="grid gap-5">
            {quizzes.map(quiz => (
              <li key={quiz.id} className="panel flex flex-wrap items-center gap-4 p-5 sm:p-6">
                <span className="grid size-12 place-items-center bg-plasma/15 text-brand">
                  <PixelFlask size={32} />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-sans font-extrabold text-xl wrap-anywhere">{quiz.title}</h2>
                  <p className="font-semibold text-muted">{quiz.questions[0]?.count ?? 0}문항</p>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-brand">
                    <input className="size-5" type="checkbox" role="switch" disabled={disabled}
                      checked={quiz.is_student_playable} onChange={() => changeVisibility(quiz)} />
                    학생 자유 대전 공개
                  </label>
                </div>
                <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:gap-6">
                  <button className="inline-flex items-center gap-1.5 py-3 font-bold hover:text-brand" disabled={disabled}
                    onClick={() => edit(quiz)}><Pencil size={17}/> 편집</button>
                  <button className="inline-flex items-center gap-1.5 py-3 font-bold text-alert" disabled={disabled}
                    onClick={() => remove(quiz)}><Trash2 size={17}/> 삭제</button>
                  <button className="btn" disabled={disabled || !quiz.questions[0]?.count} onClick={() => creation.createRoom(quiz.id)}>
                    <Play size={17}/> 방 열기
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
    </main>
  )
}
