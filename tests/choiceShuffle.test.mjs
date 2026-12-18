import assert from 'node:assert/strict'
import test from 'node:test'
import { buildShuffledChoices } from '../src/lib/choiceShuffle.ts'

for (const choices of [['O', 'X'], ['A', 'B', 'C'], ['같음', '다름', '같음', '하나 더']]) {
  test(choices.length + ' choices keep stable positions, distinct slots and original answer indices', () => {
    const input = Object.freeze([...choices])
    const identity = choices.map((text, i) => ({ text, originalIndex: i, displayIndex: i }))
    assert.deepEqual(buildShuffledChoices(input, 'room:q:student', false), identity)
    const seen = new Set()
    for (let student = 0; student < 64; student++) {
      const seed = 'room:q:' + student
      const items = buildShuffledChoices(input, seed, true)
      assert.deepEqual(items, buildShuffledChoices(choices, seed, true))
      assert.deepEqual(items.map(i => i.originalIndex).sort(), choices.map((_, i) => i))
      items.forEach(({ text, displayIndex, originalIndex }, i) => {
        assert.equal(displayIndex, i)
        assert.equal(text, input[originalIndex])
      })
      seen.add(items.find(item => item.originalIndex === 1).displayIndex)
    }
    assert.equal(seen.size, input.length)
  })
}

test('Gold uses the answer count for repeated questions and does not depend on time', () => {
  const choices = ['목성','화성','지구','토성']
  const draw = n => buildShuffledChoices(choices, 'room:planet:student:' + n, true)
  assert.deepEqual(draw(7), draw(7))
  assert.ok([8,9,10,11].some(n => JSON.stringify(draw(n)) !== JSON.stringify(draw(7))))
})
