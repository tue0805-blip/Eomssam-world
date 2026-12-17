import { useEffect, useState } from 'react'
import { ArrowLeft, ChartNoAxesColumn, Coins, Download, ListChecks, Target, Trophy, Users } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { accuracy, attempts, reportCsv, seconds, type ClassicReport, type RoomReport } from '../lib/report'
import { errorText, getClient } from '../lib/supabase'

function downloadReport(report: RoomReport) {
  const blob = new Blob([reportCsv(report)], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `quizpop-${report.pin}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function percent(value: number | null) {
  return value === null ? '—' : `${value}%`
}

function PlayerTable(report: RoomReport) {
  const { players } = report
  const gold = report.game_mode === 'gold_quest'
  return (
    <section className="panel min-w-0 overflow-hidden">
      <h2 className="flex items-center gap-2 p-4 text-xl font-extrabold sm:p-6 sm:text-2xl">
        <Trophy className="fill-amber-300" /> 학생별 결과
      </h2>
      {!players.length ? <p className="px-5 pb-6">참가한 학생이 없어요.</p> : <>
        <div className="max-h-[34rem] overflow-auto">
          <table aria-label="학생별 결과" className="w-full text-right text-sm tabular-nums sm:text-base">
            <thead className={'sticky top-0 text-xs text-gray-700 sm:text-sm ' + (gold ? 'bg-amber-100' : 'bg-violet-50')}>
              <tr>
                <th className="py-3 pl-3 text-left sm:pl-6">순위 · 닉네임</th>
                <th className="px-1">{gold ? '최종 골드' : '최종 점수'}</th>
                <th className="px-1">{gold ? <>총 풀이<span className="hidden sm:inline"> 문항 수</span></> : '정답률'}</th>
                <th className="pr-3 pl-1 sm:pr-6">{gold ? '정답률' : <>평균 응답<span className="hidden sm:inline"> 시간</span></>}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {players.map((player, i) => (
                <tr key={player.player_id} className="hover:bg-violet-50">
                  <th scope="row" className="py-3 pl-3 text-left sm:pl-6">
                    <div className="flex items-center gap-1.5 sm:gap-3">
                      <span className={`min-w-6 rounded-lg p-1 text-center text-xs sm:min-w-8 sm:text-sm ${i < 3 ? 'bg-amber-200' : 'bg-gray-100'}`}>
                        {i + 1}
                      </span>
                      <span className="wrap-anywhere">{player.nickname}</span>
                    </div>
                  </th>
                  {'gold' in player ? <>
                    <td className="px-1 font-extrabold whitespace-nowrap text-amber-800">{player.gold.toLocaleString('ko-KR')}G</td>
                    <td className="px-1 font-semibold">{attempts(player)}</td>
                    <td className="py-2 pr-3 pl-1 font-bold sm:pr-6">
                      {percent(accuracy(player.correct_count, attempts(player)))}
                      {!!attempts(player) && <span className="block text-xs font-medium text-gray-600">{player.correct_count}/{attempts(player)}</span>}
                    </td>
                  </> : !gold && <>
                    <td className="px-1 font-extrabold text-brand">{player.score.toLocaleString('ko-KR')}</td>
                    <td className="px-1 py-2 font-bold">
                      {percent(accuracy(player.correct_count, report.question_count))}
                      {!!report.question_count && <span className="block text-xs font-medium text-gray-600">{player.correct_count}/{report.question_count}</span>}
                    </td>
                    <td className="pr-3 pl-1 font-semibold sm:pr-6">
                      {player.avg_response_ms === null ? '—' : `${seconds(player.avg_response_ms)}초`}
                    </td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-gray-200 p-4 text-sm text-gray-600 sm:px-6">
          {gold ? '정답률은 학생마다 푼 문항 중 맞힌 비율이에요. 한 문제도 풀지 않으면 —로 표시해요.'
            : '미제출은 오답으로 계산해요. 평균 응답 시간은 기록이 있는 답안만 반영해요.'}
        </p>
      </>}
    </section>
  )
}

function QuestionChart({ players, questions }: ClassicReport) {
  const [hardestFirst, setHardestFirst] = useState(true)
  const sorted = [...questions].sort((a, b) => {
    if (hardestFirst && a.correct_count !== b.correct_count) return a.correct_count - b.correct_count
    return a.position - b.position
  })

  return (
    <section className="panel min-w-0 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-extrabold sm:text-2xl">
          <ChartNoAxesColumn strokeWidth={3} className="text-brand" /> 문항별 정답률
        </h2>
        {!!players.length && sorted.length > 1 && (
          <select aria-label="문항 정렬" className="rounded-xl border-2 bg-white px-2 py-2 text-sm font-bold"
            value={hardestFirst ? 'accuracy' : 'position'} onChange={e => setHardestFirst(e.target.value === 'accuracy')}>
            <option value="accuracy">정답률 낮은 순</option>
            <option value="position">문항 번호순</option>
          </select>
        )}
      </div>
      {!questions.length ? <p className="mt-4">진행한 문항이 없어요.</p> :
        !players.length ? <p className="mt-4">참가자가 없어 정답률을 계산할 수 없어요.</p> : <>
          <p className="mt-3 text-sm text-gray-600">정답률 50% 미만인 문항에 <strong className="text-rose-700">복습</strong> 표시를 했어요.</p>
          <ol className="mt-5 space-y-6">
            {sorted.map(q => {
              const rate = accuracy(q.correct_count, players.length)
              const review = q.correct_count * 2 < players.length
              return (
                <li key={q.position}>
                  <div className="mb-2 flex items-center gap-2 text-sm font-bold tabular-nums">
                    <span className="text-brand">Q{q.position + 1}</span>
                    {review && <span className="rounded-md bg-rose-100 px-2 py-0.5 text-xs text-rose-800">복습</span>}
                    <span className="ml-auto text-gray-600">{q.correct_count}/{players.length}명</span>
                    <strong className={`text-lg ${review ? 'text-rose-700' : 'text-brand'}`}>{percent(rate)}</strong>
                  </div>
                  <p className="mb-3 font-semibold whitespace-pre-line wrap-anywhere">{q.prompt}</p>
                  <div aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-gray-100">
                    <div className={`h-full rounded-full ${review ? 'bg-rose-500' : 'bg-brand'}`} style={{ width: percent(rate) }} />
                  </div>
                </li>
              )
            })}
          </ol>
        </>}
    </section>
  )
}

function Report({ roomId }: { roomId: string }) {
  const [report, setReport] = useState<RoomReport>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    getClient().rpc('get_room_report', { p_room_id: roomId }).abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error?.message === 'room_not_finished') setError('게임이 끝난 후 결과를 볼 수 있어요.')
        else if (error?.message === 'not_host') setError('이 방을 개설한 교사만 결과를 볼 수 있어요.')
        else if (error?.code === '22P02') setError('방 주소를 확인해 주세요.')
        else if (error || !data) setError(errorText(error))
        else setReport(data)
      })
    return () => controller.abort()
  }, [roomId, attempt])

  if (error) return (
    <div className="panel grid justify-items-center gap-4 p-8">
      <p role="alert" className="error">{error}</p>
      <button className="btn secondary" onClick={() => { setError(''); setAttempt(attempt + 1) }}>다시 시도</button>
    </div>
  )
  if (!report) return <p role="status">결과를 불러오는 중…</p>

  const gold = report.game_mode === 'gold_quest'
  const totalCorrect = report.players.reduce((sum, p) => sum + p.correct_count, 0)
  const total = gold ? report.players.reduce((sum, p) => sum + attempts(p), 0)
    : report.players.length * report.question_count
  return (
    <>
      <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="mb-2 font-extrabold text-brand">{gold && '골드 퀘스트 · '}결과 리포트 · PIN {report.pin}</p>
          <h1 className="text-3xl font-black wrap-anywhere sm:text-4xl">{report.title}</h1>
        </div>
        <button type="button" className="btn shrink-0" onClick={() => downloadReport(report)}>
          <Download size={20} /> CSV 내보내기
        </button>
      </div>
      <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-bold sm:text-base">
        <span className="flex items-center gap-1.5"><Users size={18} /> 참가 {report.players.length}명</span>
        {gold && <span className="flex items-center gap-1.5">
          <Coins size={18} className="fill-amber-300" /> 총 골드 {report.players.reduce((sum, p) => sum + p.gold, 0).toLocaleString('ko-KR')}G
        </span>}
        <span className="flex items-center gap-1.5">
          <ListChecks size={18} /> {gold ? '총 풀이 ' + total.toLocaleString('ko-KR') : report.question_count}문항
        </span>
        <span className="flex items-center gap-1.5"><Target size={18} /> 전체 정답률 {percent(accuracy(totalCorrect, total))}</span>
      </div>
      <div className={'grid items-start gap-7 ' + (gold ? '' : 'lg:grid-cols-[1.15fr_1fr]')}>
        <PlayerTable {...report} />
        {!gold && <QuestionChart {...report} />}
      </div>
    </>
  )
}

export default function TeacherResults() {
  const { roomId } = useParams()
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-3 pb-12 sm:px-6">
      <Link to="/teacher" className="mb-6 inline-flex items-center gap-2 font-bold hover:text-brand">
        <ArrowLeft size={18} /> 교사 대시보드
      </Link>
      {roomId && <Report key={roomId} roomId={roomId} />}
    </main>
  )
}
