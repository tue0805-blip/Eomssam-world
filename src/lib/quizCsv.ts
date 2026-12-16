import Papa from 'papaparse'

export type QuizQuestion = {
  prompt: string
  options: string[]
  correct_index: number
  time_limit_seconds: number
  base_points: number
}

type CsvRow = {
  cells: string[]
  question: QuizQuestion
  errors: string[]
}

export type CsvPreview = { rows: CsvRow[]; error?: string }

const header = [
  'prompt', 'choice1', 'choice2', 'choice3', 'choice4',
  'correct_index', 'time_limit_sec', 'base_points',
]

export const sampleCsv = '\ufeff' + Papa.unparse([
  header,
  ['우리나라의 수도는 어디인가요?', '서울', '부산', '대전', '제주', 0, 20, 1000],
  ['봄, 여름 다음에 오는 계절은?', '겨울', '봄', '가을', '여름', 2, 30, 1500],
])

function inRange(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max
}

export function validateQuestion(q: QuizQuestion, csv = false): string[] {
  const errors: string[] = []
  if (!q.prompt.trim()) errors.push('문제를 입력하세요.')
  if (Array.from(q.prompt.trim()).length > 2000) errors.push('문제는 최대 2,000자예요.')
  if (!inRange(q.options.length, 2, 4)) errors.push('보기는 2~4개가 필요해요.')
  q.options.forEach((option, index) => {
    if (!option.trim()) errors.push(`${index + 1}번 보기를 입력하세요.`)
    if (Array.from(option.trim()).length > 500) errors.push(`${index + 1}번 보기는 최대 500자예요.`)
  })
  if (!inRange(q.correct_index, 0, q.options.length - 1)) {
    errors.push(csv ? '정답은 정수 0~3으로 입력하세요.' : '정답을 선택하세요.')
  }
  if (!inRange(q.time_limit_seconds, 5, 300)) errors.push('제한 시간은 정수 5~300초예요.')
  if (!inRange(q.base_points, 1, 10000)) errors.push('배점은 정수 1~10,000점이에요.')
  return errors
}

// Keep empty strings, decimals and exponent notation from coercing to a valid answer.
function integer(cell: string) {
  return /^\d+$/.test(cell) ? Number(cell) : NaN
}

export function parseQuizCsv(text: string): CsvPreview {
  if (text.includes('\u0000') || text.includes('\ufffd')) {
    return { rows: [], error: '파일을 UTF-8 CSV 형식으로 다시 저장해 주세요.' }
  }

  const { data, errors, meta } = Papa.parse<string[]>(text.trimEnd().replace(/\r\n?/g, '\n'), {
    delimiter: ',',
    newline: '\n',
    preview: 202, // Header, up to 200 questions, and one overflow record.
  })
  const [columns, ...records] = data
  if (columns?.length !== header.length || header.some((name, i) => columns[i] !== name)) {
    return { rows: [], error: '첫 줄의 열 이름과 순서가 샘플과 달라요. 샘플 CSV의 첫 줄을 그대로 사용하세요.' }
  }
  if (!records.length) return { rows: [], error: '첫 줄 아래에 문항을 추가하세요.' }
  if (meta.truncated || records.length > 200) return { rows: [], error: '한 세트에 최대 200문항까지 추가할 수 있어요.' }

  const rows = records.map(record => {
    const cells = record.map(cell => cell.trim())
    const question: QuizQuestion = {
      prompt: cells[0],
      options: cells.slice(1, 5),
      correct_index: integer(cells[5]),
      time_limit_seconds: integer(cells[6]),
      base_points: integer(cells[7]),
    }
    return {
      cells, question,
      errors: cells.length === header.length
        ? validateQuestion(question, true)
        : [`열이 ${cells.length}개예요. 8개가 필요해요.`],
    }
  })
  if (errors.length) {
    const row = errors[0].row
    const position = row === undefined ? '' : `${row + 1}행에서 `
    return { rows, error: `${position}큰따옴표가 올바르게 닫혔는지 확인하세요.` }
  }
  return { rows }
}
