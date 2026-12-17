import assert from 'node:assert/strict'
import test from 'node:test'
import { getRpgLevel, levelStart } from '../src/lib/rpgLevel.ts'

test('title and avatar boundaries agree with the database XP requirements', () => {
  const expected = [[1, 0, '견습 연구원'], [2, 100, '견습 연구원'], [3, 240, '시약 연금술사'],
    [4, 400, '시약 연금술사'], [5, 600, '플라즈마 탐험가'], [8, 1500, '양자 수호자'],
    [10, 2400, '우주 대현자'], [11, 2900, '우주 대현자'], [12, 3450, '우주 대현자']]
  for (const [level, xp, title] of expected) {
    const info = getRpgLevel(xp)
    assert.equal(info.level, level)
    assert.equal(info.rankTitle, title)
    assert.equal(info.progressPercent, 0)
    if (level > 1) assert.equal(getRpgLevel(xp - 1).level, level - 1)
  }
})

test('XP gauge uses only the current level interval and continues past level 10', () => {
  assert.deepEqual(getRpgLevel(500), { level: 4, rankTitle: '시약 연금술사', currentXp: 500,
    levelStartXp: 400, nextLevelXp: 600, progressPercent: 50, remainingXp: 100 })
  for (const n of [-1, NaN, Infinity]) assert.equal(getRpgLevel(n).currentXp, 0)
  for (let level = 1; level < 500; level++) {
    const lastXp = levelStart(level + 1) - 1
    const info = getRpgLevel(lastXp)
    assert.equal(info.level, level)
    assert.equal(info.remainingXp, 1)
    assert.ok(info.progressPercent >= 0 && info.progressPercent < 100)
  }
})
