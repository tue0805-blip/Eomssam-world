import assert from 'node:assert/strict'
import test from 'node:test'
import { canSettle, displayMs, maskNameWithO, matchVerdict, personalDuel, stepDelay } from '../src/lib/battle.ts'

test('projector masking preserves the server mask and works on Unicode nicknames', () => {
  assert.equal(maskNameWithO('홍길동'), '홍O동')
  assert.equal(maskNameWithO('김수'), '김O')
  assert.equal(maskNameWithO('빛'), 'O')
  assert.equal(maskNameWithO('🪐과학왕'), '🪐OO왕')
  assert.equal(maskNameWithO('홍O동'), '홍O동')
})

test('auto steps allow all submissions immediately or wait through the inclusive server grace period', () => {
  assert.equal(stepDelay('matchup'), 3000)
  assert.equal(stepDelay('round_result'), 4000)
  assert.ok(canSettle(3, 3, 1000))
  assert.equal(canSettle(2, 3, 0), false)
  assert.equal(canSettle(2, 3, -1000), false)
  assert.ok(canSettle(2, 3, -1001))
})

test('player two is oriented left without reversing a victory or the elapsed times', () => {
  const me = { id: 'b' }
  const match = { id: 'm', side: 'p2', opponent: { id: 'a' }, submitted: true, opponent_submitted: true,
    elapsed_ms: 1820, opponent_elapsed_ms: 2300, outcome: 'p2_win', winner_player_id: 'b' }
  const card = personalDuel({ match, me })
  assert.equal(card.player1.id, 'b')
  assert.equal(card.player2.id, 'a')
  assert.equal(matchVerdict(card, 'p1'), 'win')
  assert.equal(matchVerdict(card, 'p2'), 'loss')
  assert.equal(displayMs(card.p2_elapsed_ms - card.p1_elapsed_ms), '0.48초')
  assert.equal(displayMs(0), '0.00초')
  assert.equal(displayMs(null), '미제출')
  assert.equal(personalDuel({ match: null, me }), null)
})

test('both wrong loses energy, but draws, byes and sudden death keep it', () => {
  for (const side of ['p1','p2']) {
    assert.equal(matchVerdict({ outcome: 'both_wrong' }, side), 'loss')
    for (const outcome of ['bye','draw','sudden_death',null]) {
      assert.equal(matchVerdict({ outcome }, side), outcome)
    }
  }
})
