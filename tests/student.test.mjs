import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, registrationMeta, studentEmail, studentInfo, validName } from '../src/lib/student.ts'

test('seven digits determine the enrollment year, grade, class and student number', () => {
  assert.deepEqual(studentInfo('2610201'), { className: '1학년 2반', description: '2026년 1학년 2반 1번' })
  assert.equal(studentInfo('0931028').description, '2009년 3학년 10반 28번')
  assert.equal(studentEmail('0931028'), '0931028@student.eomssam.local')
  for (const code of ['', '261201', '26102010', '26 0201', '261020a', ' 2610201', '2610201\n']) {
    assert.equal(studentInfo(code), null)
  }
})

test('real names exclude whitespace and use the same character count as PostgreSQL', () => {
  assert.equal(cleanName(' 김\t우 주　'), '김우주')
  assert.equal(validName('김 하'), true)
  assert.equal(validName('유'.repeat(10)), true)
  assert.equal(validName('가'.repeat(11)), false)
  assert.equal(validName(' 김 '), false)
  assert.equal(validName('  '), false)
  assert.equal(validName('학생\u0000'), false)
})

test('only consented valid enrollment metadata is passed to Auth', () => {
  assert.throws(() => registrationMeta('2610201', '김별', false), /privacy_required/)
  assert.throws(() => registrationMeta('2610201', ' 김', true), /invalid_student_name/)
  assert.throws(() => registrationMeta('26a0001', '김별', true), /invalid_student_code/)
  assert.deepEqual(registrationMeta('2610201', '김 별', true), {
    student_code: '2610201', class_name: '1학년 2반', display_name: '김별',
    privacy_agreed: true, privacy_consent_version: 'v1',
  })
})
