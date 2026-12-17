import Papa from 'papaparse'
import type { AvatarId } from '../components/pixel/PixelAvatars'

type Counts = { correct_count: number; answered_count: number }
type ReportDetails = {
  room_id: string
  pin: string
  title: string
}

export type ClassicReport = ReportDetails & {
  game_mode?: 'classic'
  question_count: number
  players: (Counts & {
    avatar_id: AvatarId
    player_id: string
    nickname: string
    score: number
    avg_response_ms: number | null
  })[]
  questions: (Counts & { position: number; prompt: string })[]
}

type GoldPlayer = {
  avatar_id: AvatarId
  player_id: string
  nickname: string
  gold: number
  correct_count: number
  wrong_count: number
}

export type RoomReport = ClassicReport | (ReportDetails & {
  game_mode: 'gold_quest'
  players: GoldPlayer[]
})

export function attempts(player: GoldPlayer) {
  return player.correct_count + player.wrong_count
}

export function accuracy(correct: number, total: number) {
  return total > 0 ? Math.round(correct * 1000 / total) / 10 : null
}

export function seconds(ms: number | null) {
  return ms === null ? null : (Math.round(ms / 10) / 100).toFixed(2)
}

function classicRows({ players, questions, question_count }: ClassicReport) {
  // Keep one rectangular table so either type of row can be filtered in Excel.
  return [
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
}

function goldRows(players: GoldPlayer[]) {
  return [
    ['순위', '닉네임', '최종 골드(G)', '총 풀이 문항 수', '정답 수', '오답 수', '정답률(%)'],
    ...players.map((p, i) => [
      i + 1, p.nickname, p.gold, attempts(p), p.correct_count, p.wrong_count, accuracy(p.correct_count, attempts(p)),
    ]),
  ]
}

export function reportCsv(report: RoomReport) {
  const rows = report.game_mode === 'gold_quest' ? goldRows(report.players) : classicRows(report)
  return '\ufeff' + Papa.unparse(rows, {
    newline: '\r\n',
    // Nicknames and prompts can start with spreadsheet formulas, even after whitespace.
    escapeFormulae: /^[\s\u0000-\u001f]*[=+@＝＋－＠-]/,
  })
}
