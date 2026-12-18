import assert from 'node:assert/strict'
import test from 'node:test'
import Papa from 'papaparse'
import { accuracy, reportCsv, seconds } from '../src/lib/report.ts'

const players = [
  { nickname: '새싹, "구름"🌱', score: 830, correct_count: 1, answered_count: 1, avg_response_ms: 1236 },
  { nickname: '하늘', score: 0, correct_count: 0, answered_count: 0, avg_response_ms: null },
]
const questions = [
  { position: 0, prompt: '첫 문제\n"정답"을 고르세요.', correct_count: 1, answered_count: 1 },
  { position: 1, prompt: '두 번째 문제', correct_count: 0, answered_count: 0 },
]

function readCsv(csv) {
  const result = Papa.parse(csv, { header: true, newline: '\r\n' })
  assert.deepEqual(result.errors, [])
  return result.data
}

test('report distinguishes zero accuracy and time from unavailable data', () => {
  assert.equal(accuracy(0, 0), null)
  assert.equal(accuracy(0, 2), 0)
  assert.equal(accuracy(2, 3), 66.7)
  assert.equal(seconds(null), null)
  assert.equal(seconds(0), '0.00')
  assert.equal(seconds(1005), '1.01')
})

test('report CSV preserves Unicode, multiline questions and ranks, counting missed questions and absent responses', () => {
  const csv = reportCsv({ players, questions, question_count: 2 })
  assert.deepEqual([...Buffer.from(csv).subarray(0, 3)], [0xef, 0xbb, 0xbf])
  const rows = readCsv(csv)
  assert.equal(rows.length, 4)
  assert.equal(rows[0]['닉네임'], players[0].nickname)
  assert.equal(rows[0]['순위'], '1')
  assert.equal(rows[0]['최종 점수'], '830')
  assert.equal(rows[0]['정답률(%)'], '50')
  assert.equal(rows[0]['평균 응답 시간(초)'], '1.24')
  assert.equal(rows[1]['평균 응답 시간(초)'], '')
  assert.equal(rows[1]['정답률(%)'], '0')
  assert.equal(rows[2]['문제'], questions[0].prompt)
  assert.equal(rows[2]['정답률(%)'], '50')
  assert.equal(rows[3]['문항 번호'], '2')
  assert.equal(rows[3]['제출 수'], '0')
  assert.equal(rows[3]['정답률(%)'], '0')
})

test('report CSV neutralizes spreadsheet formulas in nicknames and prompts', () => {
  for (const prefix of ['=', ' +', '\t-', '\r@', '\n＝', '＋', '－', '＠']) {
    const unsafe = prefix + 'SUM(1,2)'
    const rows = readCsv(reportCsv({
      players: [{ ...players[0], nickname: unsafe }],
      questions: [{ ...questions[0], prompt: unsafe }],
      question_count: 1,
    }))
    assert.equal(rows[0]['닉네임'], "'" + unsafe)
    assert.equal(rows[1]['문제'], "'" + unsafe)
  }
})

test('report CSV leaves undefined percentages blank when no students joined', () => {
  const rows = readCsv(reportCsv({ players: [], questions: [questions[1]], question_count: 1 }))
  assert.equal(rows[0]['정답률(%)'], '')
})

test('gold CSV uses each player’s own attempts and never divides by zero', () => {
  const csv = reportCsv({
    game_mode: 'gold_quest',
    players: [
      { nickname: '한글, "별"', gold: 999999999, correct_count: 2, wrong_count: 1 },
      { nickname: ' =1+1', gold: 50, correct_count: 0, wrong_count: 5 },
      { nickname: '새싹', gold: 0, correct_count: 0, wrong_count: 0 },
    ],
  })
  assert.deepEqual([...Buffer.from(csv).subarray(0, 3)], [0xef, 0xbb, 0xbf])
  const rows = readCsv(csv)
  assert.equal(rows.length, 3)
  assert.equal(rows[0]['닉네임'], '한글, "별"')
  assert.equal(rows[0]['최종 골드(G)'], '999999999')
  assert.equal(rows[0]['총 풀이 문항 수'], '3')
  assert.equal(rows[0]['정답 수'], '2')
  assert.equal(rows[0]['오답 수'], '1')
  assert.equal(rows[0]['정답률(%)'], '66.7')
  assert.equal(rows[1]['닉네임'], "' =1+1")
  assert.equal(rows[1]['순위'], '2')
  assert.equal(rows[1]['총 풀이 문항 수'], '5')
  assert.equal(rows[1]['정답률(%)'], '0')
  assert.equal(rows[2]['총 풀이 문항 수'], '0')
  assert.equal(rows[2]['정답률(%)'], '')
})

test('gold CSV preserves column headers when the lobby was closed before anyone joined', () => {
  const csv = reportCsv({ game_mode: 'gold_quest', players: [] })
  assert.equal(csv, '\ufeff순위,닉네임,최종 골드(G),총 풀이 문항 수,정답 수,오답 수,정답률(%)')
})
test('battle CSV uses real names, final survival rank and submitted response times', () => {
  const p = { final_rank: 1, nickname: '홍길동', battle_wins: 3, battle_losses: 0, eliminated_round: null,
    avg_response_ms: 1820, correct_count: 3, wrong_count: 1 }
  const csv = reportCsv({ game_mode: 'battle_royale', players: [p,
    { ...p, final_rank: 2, eliminated_round: 4, nickname: '=123', avg_response_ms: null, correct_count: 0, wrong_count: 0 },
  ] })
  assert.equal(csv.charCodeAt(0), 0xfeff)
  const rows = readCsv(csv)
  assert.equal(rows[0]['이름'], '홍길동')
  assert.equal(rows[0]['탈락 라운드'], '생존')
  assert.equal(rows[0]['정답률(%)'], '75')
  assert.equal(rows[0]['평균 응답 시간(초)'], '1.82')
  assert.equal(rows[1]['최종 생존 순위'], '2')
  assert.equal(rows[1]['이름'], "'=123")
  assert.equal(rows[1]['탈락 라운드'], '4라운드')
  assert.equal(rows[1]['평균 응답 시간(초)'], '')
})
