import { useRef, useState } from 'react'
import { Download, FileUp, X } from 'lucide-react'
import { parseQuizCsv, sampleCsv, type CsvPreview, type QuizQuestion } from '../lib/quizCsv'

type Props = {
  onImport: (questions: QuizQuestion[]) => void
  remaining?: number
}

const columns = ['문제', '보기 1', '보기 2', '보기 3', '보기 4', '정답 인덱스', '시간(초)', '배점']
const sampleUrl = 'data:text/csv;charset=utf-8,' + encodeURIComponent(sampleCsv)

function PreviewTable({ rows }: { rows: CsvPreview['rows'] }) {
  return (
    <div className="max-h-[45svh] overflow-auto rounded-xl border-2 border-ink" tabIndex={0}>
      <table className="w-full min-w-225 text-left text-sm [&_th]:p-3 [&_td]:p-3 [&_td]:wrap-anywhere">
        <caption className="sr-only">CSV 문항별 검증 결과</caption>
        <thead className="sticky top-0 bg-ink text-white">
          <tr>
            <th scope="col">행</th>
            <th scope="col">검사 결과</th>
            {columns.map(column => <th key={column} scope="col">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ cells, question, errors }, index) => (
            <tr key={index} className={'border-t border-gray-200 align-top ' + (errors.length ? 'bg-rose-50' : '')}>
              <th scope="row">{index + 2}</th>
              <td className="max-w-44">
                {errors.length
                  ? errors.map(error => <p key={error} className="error">{error}</p>)
                  : <span className="font-bold text-emerald-800">정상</span>}
              </td>
              {columns.map((column, i) => (
                <td key={column} className={'max-w-56 whitespace-pre-wrap ' +
                  (i >= 1 && i <= 4 && i === question.correct_index + 1 ? 'bg-violet-100 font-bold text-brand' : '')}>
                  {cells[i] || '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function CsvImport({ onImport, remaining = 200 }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<CsvPreview>({ rows: [] })
  const { rows } = preview
  const invalid = rows.filter(row => row.errors.length).length
  const error = preview.error || (invalid ? `오류가 있는 ${invalid}개 행을 수정하고 다시 선택하세요.`
    : rows.length > remaining ? `현재 세트에 최대 ${remaining}문항을 더 추가할 수 있어요.` : '')

  async function readFile(file: File) {
    setBusy(true)
    try {
      if (file.size > 4 * 1024 * 1024) setPreview({ rows: [], error: '4MB 이하인 CSV 파일을 선택하세요.' })
      else setPreview(parseQuizCsv(await file.text()))
    } catch {
      setPreview({ rows: [], error: '파일을 읽지 못했어요. UTF-8 CSV 파일을 선택하세요.' })
    } finally {
      setBusy(false)
      dialog.current?.showModal()
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <input ref={input} type="file" accept=".csv,text/csv" hidden
        onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void readFile(file)
        }}
      />
      <button type="button" className="inline-flex items-center gap-2 rounded-xl border-2 border-ink bg-white px-3 py-2 text-sm font-bold hover:bg-violet-50"
        disabled={busy} onClick={() => input.current?.click()}>
        <FileUp size={17} />{busy ? '읽는 중…' : 'CSV 업로드'}
      </button>
      <a href={sampleUrl} download="quizpop-sample.csv" className="inline-flex items-center gap-1.5 py-2 text-sm font-bold text-brand hover:underline">
        <Download size={16} />샘플 CSV 다운로드
      </a>

      <dialog ref={dialog} className="panel m-auto w-[min(94%,70rem)] p-4 text-ink backdrop:bg-ink/40 sm:p-7"
        aria-labelledby="csv-title" onClose={() => setPreview({ rows: [] })}>
        <div className="mb-3 flex items-center justify-between">
          <h2 id="csv-title" className="text-xl font-extrabold sm:text-2xl">CSV 미리보기</h2>
          <button type="button" className="p-1" aria-label="미리보기 닫기" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        <p className="mb-4 text-sm sm:text-base">
          정답 인덱스는 <strong>첫 번째 보기부터 0, 1, 2, 3</strong>이에요. 추가 후 퀴즈를 저장하세요.
        </p>
        {error && <p role="alert" className="error mb-3">{error}</p>}
        {rows.length > 0 && <>
          <p className="mb-1 text-right text-xs font-bold text-brand lg:hidden">표를 옆으로 밀어 보기와 배점을 확인하세요 →</p>
          <PreviewTable rows={rows} />
        </>}
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" className="btn secondary" onClick={() => dialog.current?.close()}>취소</button>
          {error ? (
            <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>다시 선택</button>
          ) : (
            <button type="button" className="btn" disabled={!rows.length} onClick={() => {
              onImport(rows.map(row => row.question))
              dialog.current?.close()
            }}>{rows.length}문항 추가</button>
          )}
        </div>
      </dialog>
    </div>
  )
}
