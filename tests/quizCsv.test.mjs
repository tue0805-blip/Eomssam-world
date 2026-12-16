import test from 'node:test'
import assert from 'node:assert/strict'
import { parseQuizCsv, sampleCsv, validateQuestion } from '../src/lib/quizCsv.ts'

const header = 'prompt,choice1,choice2,choice3,choice4,correct_index,time_limit_sec,base_points'
const valid = '문제,가,나,다,라,0,5,1'

test('the UTF-8 BOM sample and both of its answers round-trip', () => {
  assert.ok(sampleCsv.startsWith('\ufeff' + header))
  const preview = parseQuizCsv(sampleCsv)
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
  assert.ok(parseQuizCsv(header + ('\n\n' + valid).repeat(200)).error)
  const middle = parseQuizCsv([header, valid, '', valid].join('\n'))
  assert.equal(middle.rows.length, 3)
  assert.ok(middle.rows[1].errors.length)
})
