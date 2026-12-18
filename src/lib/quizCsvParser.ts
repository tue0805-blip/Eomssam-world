import Papa from 'papaparse'

export type QuizQuestion = {
  prompt: string
  options: string[]
  correct_index: number
  time_limit_seconds: number
  base_points: number
}

export type CsvFormat = 'eomssam' | 'blooket'
export type CsvRow = {
  rowNumber: number
  originalSlots: number[]
  multipleAnswers: boolean
  usesDefaultTime: boolean
  warnings: string[]
  cells: string[]
  question: QuizQuestion
  errors: string[]
}

export type CsvPreview = { detectedFormat?: CsvFormat; rows: CsvRow[]; error?: string }

export const blooketDefaults = { basePoints: 1000, timeLimitSec: 20 }

const header = [
  'prompt', 'choice1', 'choice2', 'choice3', 'choice4',
  'correct_index', 'time_limit_sec', 'base_points',
]

export const sampleCsv = '\ufeff' + Papa.unparse([
  header,
  ['우리나라의 수도는 어디인가요?', '서울', '부산', '대전', '제주', 0, 20, 1000],
  ['봄, 여름 다음에 오는 계절은?', '겨울', '봄', '가을', '여름', 2, 30, 1500],
])

export const blooketSampleCsv = '\ufeff' + Papa.unparse([
  ['Blooket Import Template', '', '', '', '', '', '', ''],
  ['Question #', 'Question Text', 'Answer 1', 'Answer 2', 'Answer 3 (Optional)', 'Answer 4 (Optional)',
    'Time Limit (sec) (Max: 300 seconds)', 'Correct Answer(s) (Only include Answer #)'],
  [1, '지구는 태양 주위를 공전한다.', 'O', 'X', '', '', 20, 1],
  [2, '태양계에서 가장 큰 행성은?', '지구', '목성', '화성', '', 30, 2],
  [3, '다음 중 기체를 하나 고르세요.', '산소', '철', '질소', '얼음', '', '1,3'],
])

export async function readCsvFileText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer()
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  const text = utf8.includes('\ufffd') ? new TextDecoder('euc-kr').decode(bytes) : utf8
  return text.replace(/^\ufeff/, '')
}

function inRange(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max
}

function validateContent(q: QuizQuestion, originalSlots?: number[]): string[] {
  const errors: string[] = []
  if (!q.prompt.trim()) errors.push('문제를 입력하세요.')
  if (Array.from(q.prompt.trim()).length > 2000) errors.push('문제는 최대 2,000자예요.')
  if (!inRange(q.options.length, 2, 4)) errors.push('보기는 2~4개가 필요해요.')
  q.options.forEach((option, index) => {
    const slot = originalSlots?.[index] ?? index + 1
    if (!option.trim()) errors.push(slot + '번 보기를 입력하세요.')
    if (Array.from(option.trim()).length > 500) errors.push(slot + '번 보기는 최대 500자예요.')
  })
  if (!inRange(q.time_limit_seconds, 5, 300)) errors.push('제한 시간은 정수 5~300초예요.')
  if (!inRange(q.base_points, 1, 10000)) errors.push('배점은 정수 1~10,000점이에요.')
  return errors
}

export function validateQuestion(q: QuizQuestion, csv = false): string[] {
  const errors = validateContent(q)
  if (!inRange(q.correct_index, 0, q.options.length - 1)) {
    errors.push(csv ? '정답은 정수 0~3으로 입력하세요.' : '정답을 선택하세요.')
  }
  return errors
}

// Keep empty strings, decimals and exponent notation from coercing to a valid answer.
function integer(cell: string) {
  return /^\d+$/.test(cell) ? Number(cell) : NaN
}

function normalizeHeader(cell: string) {
  return cell.toLowerCase().replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^correct answers$/, 'correct answer')
}

function detectFormat(columns: string[]): CsvFormat | undefined {
  if (columns.length === header.length && header.every(name => columns.includes(name))) return 'eomssam'
  const required = ['question text', 'answer 1', 'answer 2', 'correct answer']
  const known = [...required, 'answer 3', 'answer 4', 'time limit']
  if (required.every(key => columns.includes(key)) &&
      known.every(key => columns.indexOf(key) === columns.lastIndexOf(key))) return 'blooket'
}

function eomssamRow(cells: string[], columns: string[], rowNumber: number): CsvRow {
  const values = header.map(key => cells[columns.indexOf(key)] ?? '')
  const question = {
    prompt: values[0],
    options: values.slice(1, 5),
    correct_index: integer(values[5]),
    time_limit_seconds: integer(values[6]),
    base_points: integer(values[7]),
  }
  const errors = cells.length === header.length ? validateQuestion(question, true)
    : ['열이 ' + cells.length + '개예요. 8개가 필요해요.']
  return {
    rowNumber, cells, question, errors, warnings: [], originalSlots: [1, 2, 3, 4],
    multipleAnswers: false, usesDefaultTime: false,
  }
}

function blooketRow(cells: string[], columns: string[], rowNumber: number): CsvRow | undefined {
  const read = (key: string) => cells[columns.indexOf(key)] ?? ''
  const prompt = read('question text')
  const slots = [1, 2, 3, 4].map(n => read('answer ' + n))
  if (!prompt && !slots.some(Boolean)) return // Numbered template rows often have a default time.

  const errors: string[] = []
  const warnings: string[] = []
  if (cells.slice(columns.length).some(Boolean)) {
    errors.push('열이 헤더보다 많아요. 쉼표가 있는 셀은 큰따옴표로 감싸세요.')
  }

  // Validate every source slot before removing gaps. The editor and both
  // submission RPCs use zero-based positions in the compact options array.
  const raw = read('correct answer')
  const answers = /^\d+(?:\s*,\s*\d+)*$/.test(raw) ? raw.split(/\s*,\s*/).map(Number) : []
  if (!answers.length || answers.some(n => !inRange(n, 1, 4))) {
    errors.push('정답은 1~4 중 보기 번호로 입력하세요.')
  }
  for (const n of new Set(answers)) {
    if (inRange(n, 1, 4) && !slots[n - 1]) errors.push('정답이 가리키는 ' + n + '번 보기가 비어 있어요.')
  }
  const originalSlots = [1, 2, 3, 4].filter(n => slots[n - 1])
  const correct = errors.length ? -1 : originalSlots.indexOf(answers[0])
  const multipleAnswers = correct >= 0 && answers.length > 1
  if (multipleAnswers) warnings.push('복수 정답 감지(원본: ' + raw + ') — 첫 번째 정답을 기본 선택했습니다')

  const time = read('time limit')
  let seconds = blooketDefaults.timeLimitSec
  if (time) {
    const match = time.match(/^([+-]?\d+)\s*(?:s|sec(?:ond)?s?\.?|초)?$/i)
    const value = match ? Number(match[1]) : NaN
    seconds = Number.isSafeInteger(value) ? Math.min(300, Math.max(5, value)) : NaN
    if (Number.isFinite(seconds) && seconds !== value) warnings.push('제한 시간 ' + value + '초를 ' + seconds + '초로 조정했어요.')
  }
  const question = {
    prompt, options: slots.filter(Boolean), correct_index: correct,
    time_limit_seconds: seconds, base_points: blooketDefaults.basePoints,
  }
  errors.push(...validateContent(question, originalSlots))
  return { rowNumber, cells, question, originalSlots, errors, warnings, multipleAnswers, usesDefaultTime: !time }
}

export function parseQuizCsv(text: string): CsvPreview {
  if (/[\u0000\ufffd]/.test(text)) {
    return { rows: [], error: 'UTF-8 또는 한국어 Excel CSV(CP949)로 다시 저장해 주세요.' }
  }
  const preview: CsvPreview = { rows: [] }
  let columns: string[] = []
  let rowNumber = 0
  // Count logical CSV records (including banner and blank rows), not line breaks
  // inside quoted cells. Stop on overflow instead of truncating the upload.
  Papa.parse<string[]>(text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), {
    delimiter: ',',
    newline: '\n',
    step({ data, errors }, parser) {
      rowNumber++
      if (errors.length) {
        preview.error = rowNumber + '행의 큰따옴표가 올바르게 닫혔는지 확인하세요.'
        parser.abort()
        return
      }
      if (!preview.detectedFormat) {
        columns = data.map(normalizeHeader)
        preview.detectedFormat = detectFormat(columns)
        if (!preview.detectedFormat && rowNumber >= 5) parser.abort()
        return
      }
      const cells = data.map(cell => cell.trim())
      if (!cells.some(Boolean)) return
      const row = preview.detectedFormat === 'blooket'
        ? blooketRow(cells, columns, rowNumber)
        : eomssamRow(cells, columns, rowNumber)
      if (!row) return
      if (preview.rows.length >= 200) {
        preview.error = '한 세트에 최대 200문항까지 추가할 수 있어요.'
        parser.abort()
        return
      }
      preview.rows.push(row)
    },
  })
  if (preview.error) return { ...preview, rows: [] }
  if (!preview.detectedFormat) return { rows: [], error: '첫 5행에서 지원하는 헤더를 찾지 못했어요. 두 샘플의 열 이름을 확인하세요.' }
  if (!preview.rows.length) preview.error = '헤더 아래에 문항을 추가하세요.'
  return preview
}
