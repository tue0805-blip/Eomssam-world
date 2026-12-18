import { useEffect, useRef, useState } from 'react'
import { Check, Download, FileUp, X } from 'lucide-react'
import {
  blooketDefaults, blooketSampleCsv, parseQuizCsv, readCsvFileText, sampleCsv,
  type CsvPreview, type CsvRow, type QuizQuestion,
} from '../lib/quizCsvParser'
import './CsvImport.css'

type Props = {
  onImport: (questions: QuizQuestion[]) => void
  remaining: number
}

const samples = [
  { name: 'Eomssam 기본 CSV 샘플', filename: 'Eomssam-world-sample.csv', csv: sampleCsv },
  { name: 'Blooket 호환 CSV 샘플', filename: 'Blooket-sample.csv', csv: blooketSampleCsv },
]

function PreviewTable({ rows, onChoose }: {
  rows: CsvRow[]
  onChoose: (rowNumber: number, index: number) => void
}) {
  return (
    <table className="csv-table">
      <caption className="sr-only">CSV 문항별 검증 결과</caption>
      <thead className="sticky top-0">
        <tr>
          <th scope="col" className="w-14">행</th>
          <th scope="col" className="w-[25%]">문제</th>
          <th scope="col">보기 · 원본 번호</th>
          <th scope="col" className="w-22">제한시간</th>
          <th scope="col" className="w-20">배점</th>
          <th scope="col" className="w-[23%]">검사 결과</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ rowNumber, question: q, originalSlots, multipleAnswers, errors, warnings }) => (
          <tr key={rowNumber}>
            <th scope="row" className="text-muted">{rowNumber}<span className="md:hidden">행</span></th>
            <td className="csv-prompt">{q.prompt || '—'}</td>
            <td className="csv-answers">
              {q.options.map((option, i) => {
                const selected = q.correct_index === i
                const slot = originalSlots[i]
                const content = <>
                  <b>{slot}</b><span>{option || '—'}</span>
                  {selected && <><Check size={17} strokeWidth={3}/><span className="sr-only">정답</span></>}
                </>
                return multipleAnswers && !errors.length
                  ? <button key={slot} type="button" className="csv-option" aria-pressed={selected}
                      aria-label={rowNumber + '행 ' + slot + '번을 정답으로 선택, ' + option}
                      onClick={() => onChoose(rowNumber, i)}>{content}</button>
                  : <div key={slot} className="csv-option" data-correct={selected}>{content}</div>
              })}
            </td>
            <td className="csv-time">{Number.isFinite(q.time_limit_seconds) ? q.time_limit_seconds + '초' : '—'}</td>
            <td className="csv-points">{Number.isFinite(q.base_points) ? q.base_points.toLocaleString('ko-KR') + '점' : '—'}</td>
            <td className="csv-result">
              <span className={'csv-badge ' + (errors.length ? 'text-alert' : warnings.length ? 'text-gold' : 'text-mint')}>
                {errors.length ? '오류 · 제외' : warnings.length ? '주의' : '정상'}
              </span>
              {errors.map(issue => <p key={issue} className="text-alert">{issue}</p>)}
              {warnings.map(issue => <p key={issue} className="text-gold">{issue}</p>)}
              {multipleAnswers && !errors.length && <p aria-live="polite" className="font-bold text-mint">
                현재 정답 · 원본 {originalSlots[q.correct_index]}번
                {originalSlots[q.correct_index] !== q.correct_index + 1 && ' → 편집기 ' + (q.correct_index + 1) + '번'}
              </p>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function PreviewDialog({ preview, remaining, onImport, close, retry }: Props & {
  preview: CsvPreview
  close: () => void
  retry: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [points, setPoints] = useState(blooketDefaults.basePoints)
  const [seconds, setSeconds] = useState(blooketDefaults.timeLimitSec)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])

  const blooket = preview.detectedFormat === 'blooket'
  const rows = blooket ? preview.rows.map(row => ({
    ...row,
    question: {
      ...row.question,
      base_points: points,
      time_limit_seconds: row.usesDefaultTime ? seconds : row.question.time_limit_seconds,
      correct_index: answers[row.rowNumber] ?? row.question.correct_index,
    },
  })) : preview.rows
  const valid = rows.filter(row => !row.errors.length)
  const warnings = valid.filter(row => row.warnings.length).length
  const invalid = rows.length - valid.length
  const invalidPoints = !Number.isInteger(points) || points < 1 || points > 10000
  const invalidSeconds = !Number.isInteger(seconds) || seconds < 5 || seconds > 300
  const error = preview.error ||
    (invalidPoints ? '배점은 1~10,000 사이의 정수로 입력하세요.'
      : invalidSeconds ? '기본 제한시간은 5~300초 사이의 정수로 입력하세요.'
      : valid.length > remaining ? '현재 세트에 최대 ' + remaining + '문항을 더 추가할 수 있어요.'
      : !valid.length ? '가져올 수 있는 문항이 없어요. 오류를 수정한 뒤 다시 선택하세요.' : '')

  return (
    <dialog ref={dialog} className="panel csv-dialog" aria-labelledby="csv-title" onCancel={close}>
      <header className="flex shrink-0 items-center justify-between gap-2">
        <h2 id="csv-title" className="text-xl sm:text-2xl">CSV 미리보기</h2>
        <button type="button" className="p-1" aria-label="미리보기 닫기" onClick={close}><X /></button>
      </header>
      {!!rows.length && <div className="csv-body" tabIndex={0}>
        <div className="csv-settings">
          <div className="grid justify-items-start gap-2">
            <span className="csv-badge text-brand">[{blooket ? 'BLOOKET' : 'EOMSSAM-WORLD'} 포맷 자동 감지]</span>
            <p>{blooket ? '1~4 정답 번호가 자동 변환되었습니다.' : '정답 인덱스 0~3은 보기 1~4에 해당합니다.'}</p>
          </div>
          {blooket && <div className="grid grid-cols-2 gap-3">
            <label>일괄 기본 배점
              <input className="field" type="number" min={1} max={10000} inputMode="numeric" aria-invalid={invalidPoints}
                value={Number.isNaN(points) ? '' : points} onChange={e => setPoints(e.target.valueAsNumber)} />
            </label>
            <label>기본 제한시간(초)
              <input className="field" type="number" min={5} max={300} inputMode="numeric" aria-invalid={invalidSeconds}
                value={Number.isNaN(seconds) ? '' : seconds} onChange={e => setSeconds(e.target.valueAsNumber)} />
            </label>
            <p className="col-span-2 text-muted">기본 제한시간은 시간이 비어 있는 문항에만 적용돼요.</p>
          </div>}
        </div>
        <div className="csv-counts">
          <span className="text-mint">정상 {valid.length - warnings}문항</span>
          <span className="text-gold">주의 {warnings}문항</span>
          <span className="text-alert">오류(제외됨) {invalid}문항</span>
        </div>
        {valid.some(row => row.multipleAnswers) &&
          <p className="mb-3 text-sm text-gold">복수 정답은 원본 보기 번호를 확인한 뒤 원하는 보기를 눌러 정답을 바꿀 수 있어요.</p>}
        <PreviewTable rows={rows} onChoose={(rowNumber, index) => setAnswers(prev => ({ ...prev, [rowNumber]: index }))} />
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:gap-3">
        {!error && <p className="mr-auto text-sm text-muted">
          {warnings > 0 && '주의 문항 포함 · '}가져온 뒤 퀴즈를 저장하세요.
        </p>}
        <button type="button" className="btn secondary" onClick={retry}>다시 선택</button>
        {!rows.length || !valid.length
          ? <button type="button" className="btn" onClick={close}>닫기</button>
          : <button type="button" className="btn" disabled={!!error} onClick={() => {
              onImport(valid.map(row => row.question))
              close()
            }}>정상 문항만 가져오기 ({valid.length}개)</button>}
      </footer>
    </dialog>
  )
}

export default function CsvImport({ onImport, remaining }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState<CsvPreview | null>(null)

  async function readFiles(files: FileList | null) {
    if (busy || !files?.length) return
    const file = files[0]
    if (files.length !== 1 || !/\.csv$/i.test(file.name) || file.size > 4 * 1024 * 1024) {
      setPreview({ rows: [], error: '4MB 이하인 CSV 파일 한 개를 선택하세요.' })
      return
    }
    setBusy(true)
    try {
      setPreview(parseQuizCsv(await readCsvFileText(file)))
    } catch {
      setPreview({ rows: [], error: '파일을 읽지 못했어요. UTF-8 또는 한국어 Excel CSV인지 확인하세요.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid w-full min-w-0 items-center gap-3 md:grid-cols-[1fr_auto] md:gap-5">
      <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={e => {
        void readFiles(e.target.files)
        e.target.value = ''
      }}/>
      <button type="button" className="csv-drop" data-dragging={dragging} disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); void readFiles(e.dataTransfer.files) }}>
        <FileUp size={26} className="shrink-0 text-brand"/>
        <span>
          <span className="block text-brand">{busy ? '읽는 중…' : 'CSV 업로드'}</span>
          <span className="font-sans text-sm font-semibold">파일을 선택하거나 여기에 놓으세요. <span className="text-muted">최대 4MB</span></span>
          <span className="block font-sans text-sm font-medium text-muted">Eomssam-world 기본 CSV 및 Blooket 공식 CSV 템플릿 모두 지원</span>
        </span>
      </button>
      <div className="flex flex-wrap justify-center gap-x-5 md:grid">
        {samples.map(sample => <a key={sample.filename} download={sample.filename}
          className="inline-flex items-center gap-2 py-2 text-sm font-bold text-brand hover:underline"
          href={'data:text/csv;charset=utf-8,' + encodeURIComponent(sample.csv)}>
          <Download size={16} />{sample.name}
        </a>)}
      </div>
      {preview && <PreviewDialog preview={preview} remaining={remaining} onImport={onImport}
        close={() => setPreview(null)} retry={() => { setPreview(null); input.current?.click() }} />}
    </div>
  )
}
