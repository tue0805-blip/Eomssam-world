import Papa from 'papaparse'

type Counts = { correct_count: number; answered_count: number }

export type RoomReport = {
  room_id: string
  pin: string
  title: string
  question_count: number
  players: (Counts & {
    player_id: string
    nickname: string
    score: number
    avg_response_ms: number | null
  })[]
  questions: (Counts & { position: number; prompt: string })[]
}

export function accuracy(correct: number, total: number) {
  return total > 0 ? Math.round(correct * 1000 / total) / 10 : null
}

export function seconds(ms: number | null) {
  return ms === null ? null : (Math.round(ms / 10) / 100).toFixed(2)
}

export function reportCsv({ players, questions, question_count }: RoomReport) {
  // Keep one rectangular table so either type of row can be filtered in Excel.
  const rows = [
    ['구분', '순위', '닉네임', '최종 점수', '평균 응답 시간(초)', '문항 번호', '문제', '전체 수', '제출 수', '정답 수', '정답률(%)'],
    ...players.map((p, index) => [
      '학생', index + 1, p.nickname, p.score, seconds(p.avg_response_ms), '', '',
      question_count, p.answered_count, p.correct_count, accuracy(p.correct_count, question_count),
    ]),
    ...questions.map(q => [
      '문항', '', '', '', '', q.position + 1, q.prompt,
      players.length, q.answered_count, q.correct_count, accuracy(q.correct_count, players.length),
    ]),
  ]
  return '\ufeff' + Papa.unparse(rows, {
    newline: '\r\n',
    // Nicknames and prompts can start with spreadsheet formulas, even after whitespace.
    escapeFormulae: /^[\s\u0000-\u001f]*[=+@＝＋－＠-]/,
  })
}
