import test from 'node:test'
import assert from 'node:assert/strict'
import { blooketSampleCsv, parseQuizCsv, readCsvFileText, sampleCsv, validateQuestion } from '../src/lib/quizCsvParser.ts'

const header = 'prompt,choice1,choice2,choice3,choice4,correct_index,time_limit_sec,base_points'
const valid = '문제,가,나,다,라,0,5,1'

test('the UTF-8 BOM sample and both of its answers round-trip', () => {
  assert.ok(sampleCsv.startsWith('\ufeff' + header))
  const preview = parseQuizCsv(sampleCsv)
  assert.equal(preview.detectedFormat, 'eomssam')
  assert.equal(preview.error, undefined)
  assert.deepEqual(preview.rows.flatMap(row => row.errors), [])
  assert.deepEqual(preview.rows.map(({ question: q }) => q.options[q.correct_index]), ['서울', '가을'])
})

test('quoted commas, escaped quotes, embedded newlines and trailing CRLF are supported', () => {
  const { rows } = parseQuizCsv(header + '\r\n"문제, ""예시""\r\n두 번째 줄", 가 ,나,다,라,3,300,10000\r\n')
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].errors, [])
  assert.deepEqual(rows[0].question, {
    prompt: '문제, "예시"\n두 번째 줄', options: ['가', '나', '다', '라'],
    correct_index: 3, time_limit_seconds: 300, base_points: 10000,
  })
})

test('invalid headers, unsupported encoding, missing data and broken quoting block the file', () => {
  for (const content of [
    '', header, header.replace('choice2', 'choice3') + '\n' + valid,
    header + '\n' + valid + '\u0000', header + '\n"문제,가,나,다,라,1,5,1',
    header + ('\n' + valid).repeat(201),
  ]) assert.ok(parseQuizCsv(content).error)
})

test('bad rows are reported separately and empty numeric fields never turn into zero', () => {
  const bad = [
    '문제,가,나,다,라,,5,1', '문제,가,나,다,라,-1,5,1', '문제,가,나,다,라,4,5,1',
    '문제,가,나,다,라,1.5,5,1', '문제,가,나,다,라,0,4,1', '문제,가,나,다,라,0,301,1',
    '문제,가,나,다,라,0,5,0', '문제,가,나,다,라,0,5,10001', '문제,가,나,다,라,0,5,1e3',
    '  ,가,나,다,라,0,5,10', '문제,가, ,다,라,0,5,10', '문제,가,나,0,5,10', valid + ',extra',
  ]
  const { rows } = parseQuizCsv([header, valid, ...bad].join('\n'))
  assert.equal(rows.length, bad.length + 1)
  assert.deepEqual(rows[0].errors, [])
  for (const row of rows.slice(1)) assert.ok(row.errors.length > 0, row.cells.join(','))
})

test('manual editor accepts two options and enforces text length and answer bounds', () => {
  const question = { prompt: '질문', options: ['O', 'X'], correct_index: 1, time_limit_seconds: 10, base_points: 500 }
  assert.deepEqual(validateQuestion(question), [])
  for (const change of [
    { options: ['O'] }, { options: ['1', '2', '3', '4', '5'] },
    { prompt: '문'.repeat(2001) }, { options: ['O', 'X'.repeat(501)] },
    { correct_index: 2 }, { time_limit_seconds: 9.1 }, { base_points: NaN },
  ]) assert.ok(validateQuestion({ ...question, ...change }).length)
})

test('accepts 200 rows exactly, and never silently truncates rows following blanks', () => {
  const full = header + ('\n' + valid).repeat(200) + '\n'
  const preview = parseQuizCsv(full)
  assert.equal(preview.error, undefined)
  assert.equal(preview.rows.length, 200)
  assert.equal(parseQuizCsv(header + ('\n\n' + valid).repeat(200)).rows.length, 200)
  assert.ok(parseQuizCsv(header + ('\n\n' + valid).repeat(201)).error)
  const middle = parseQuizCsv([header, valid, '', valid].join('\n'))
  assert.deepEqual(middle.rows.map(row => row.rowNumber), [2, 4])
})
const blooketHeader = 'Question Text,Answer 1,Answer 2,Answer 3,Answer 4,Time Limit,Correct Answer(s)'

test('official Blooket sample detects its banner and optional fields and ignores spare template rows', () => {
  assert.ok(blooketSampleCsv.startsWith('\ufeffBlooket Import Template'))
  const { rows, detectedFormat, error } = parseQuizCsv(blooketSampleCsv + '\r\n4,,,,,,20,1\r\n,,,,,,,')
  assert.equal(error, undefined)
  assert.equal(detectedFormat, 'blooket')
  assert.deepEqual(rows.map(r => r.rowNumber), [3, 4, 5])
  assert.deepEqual(rows.flatMap(r => r.errors), [])
  assert.deepEqual(rows.map(r => r.question.options.length), [2, 3, 4])
  assert.deepEqual(rows.map(r => r.question.correct_index), [0, 1, 0])
  assert.equal(rows[2].multipleAnswers, true)
  assert.deepEqual(rows[2].warnings, ['복수 정답 감지(원본: 1,3) — 첫 번째 정답을 기본 선택했습니다'])
})

test('simplified Blooket headers accept missing optional columns, whitespace and reordered columns', () => {
  const csv = '  Correct Answers ,ANSWER 2,Question Text,Answer 1\n2,X," 달은, ""별""이다.\n맞을까요? ",O'
  const { rows, detectedFormat } = parseQuizCsv(csv)
  assert.equal(detectedFormat, 'blooket')
  assert.deepEqual(rows[0].errors, [])
  assert.equal(rows[0].usesDefaultTime, true)
  assert.deepEqual(rows[0].question, {
    prompt: '달은, "별"이다.\n맞을까요?', options: ['O', 'X'],
    correct_index: 1, time_limit_seconds: 20, base_points: 1000,
  })
})

test('first five records include blank rows but exclude line breaks within quoted headers and choices', () => {
  const body = '"Question\nText",Answer 1,Answer 2,Correct Answer\n문제,가,"나\n다",2'
  const preview = parseQuizCsv('\nBlooket Import Template\n,,,\n\n' + body)
  assert.equal(preview.rows[0].rowNumber, 6)
  assert.equal(preview.rows[0].question.options[1], '나\n다')
  assert.ok(parseQuizCsv('\n\n\n\n\n' + body).error)
  assert.ok(parseQuizCsv(body.replace('Answer 1', 'Answer 2')).error)
})

test('Blooket checks original slots for every answer before compacting choices', () => {
  const { rows } = parseQuizCsv([
    blooketHeader, '문제,O,,X,,20s,3', '문제,가,,다,라,10,"4, 1"', '문제,가,나,다,,,"1, 2"',
    ...['2', '"1,2"', '0', '5', '"3,5"', '', '3.5', '1,3'].map(a => '문제,가,,다,라,30,' + a),
    '문제,O,,,,10,1', ',O,X,,,20,1', '문제,O,,' + '가'.repeat(501) + ',,20,1',
  ].join('\n'))
  assert.deepEqual(rows.slice(0, 3).flatMap(r => r.errors), [])
  assert.deepEqual(rows[0].question.options, ['O', 'X'])
  assert.equal(rows[0].question.correct_index, 1)
  assert.deepEqual(rows[1].originalSlots, [1, 3, 4])
  assert.equal(rows[1].question.correct_index, 2)
  assert.ok(rows[1].multipleAnswers && rows[2].multipleAnswers)
  for (const row of rows.slice(3)) assert.ok(row.errors.length, row.cells.join(','))
  assert.match(rows[4].errors[0], /2번/)
  assert.match(rows.at(-1).errors[0], /3번/)
})

test('Blooket units, clamping, missing and invalid limits are distinguished', () => {
  const { rows } = parseQuizCsv([blooketHeader, ...['3', '301s', '60 초', '20s', '', 'invalid'].map(
    v => '문제,O,X,,,' + v + ',1',
  )].join('\n'))
  assert.deepEqual(rows.map(r => r.question.time_limit_seconds), [5, 300, 60, 20, 20, NaN])
  assert.deepEqual(rows.map(r => r.usesDefaultTime), [false, false, false, false, true, false])
  assert.deepEqual(rows.map(r => r.warnings.length), [1, 1, 0, 0, 0, 0])
  assert.deepEqual(rows.map(r => r.errors.length), [0, 0, 0, 0, 0, 1])
})

test('UTF-8 BOM is stripped and Korean Excel bytes fall back to EUC-KR', async () => {
  const file = new File([sampleCsv], '기본.csv')
  assert.equal(await readCsvFileText(file), sampleCsv.slice(1))
  const korean = new Uint8Array([199, 209, 177, 185, 190, 238]) // 한국어, CP949
  const excel = new File([blooketHeader + '\n', korean, ',O,X,,,20,1'], 'excel.csv')
  assert.equal(parseQuizCsv(await readCsvFileText(excel)).rows[0].question.prompt, '한국어')
})
test('all 2–4 choice slot layouts preserve each possible correct answer or reject its empty slot', () => {
  for (let mask = 0; mask < 16; mask++) {
    const slots = ['가', '나', '다', '라'].map((text, i) => mask & (1 << i) ? text : '')
    const options = slots.filter(Boolean)
    if (options.length < 2) continue
    const csv = slots.map((_, i) => ['문제', ...slots, '30', i + 1].join(','))
    const { rows } = parseQuizCsv([blooketHeader, ...csv].join('\n'))
    assert.equal(rows.length, 4)
    rows.forEach(({ question, errors }, i) => {
      assert.deepEqual(question.options, options)
      if (!slots[i]) return assert.ok(errors.length)
      assert.deepEqual(errors, [])
      assert.equal(question.options[question.correct_index], slots[i])
    })
  }
})
