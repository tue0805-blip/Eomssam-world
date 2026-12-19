import assert from 'node:assert/strict'
import test from 'node:test'
import { attackText, estimatedSteal, goldRank, mergeEvents, rankTargets, rewardName, stealPercent } from '../src/lib/goldLive.ts'

test('gold ranks match DB order including ties joined within one millisecond', () => {
  const earlier = '2026-02-01T02:00:00.825001+00:00'
  const later = '2026-02-01T02:00:00.825002+00:00'
  const players = [
    { player_id: 'a', gold: 100, joined_at: later },
    { player_id: 'c', gold: 100, joined_at: earlier },
    { player_id: 'd', gold: 200, joined_at: later },
    { player_id: 'b', gold: 100, joined_at: earlier },
  ]
  assert.deepEqual(players.sort(goldRank).map(p => p.player_id), ['d', 'b', 'c', 'a'])
})

test('realtime and catch-up reads keep only the 15 newest distinct events in server order', () => {
  const events = Array.from({ length: 21 }, (_, i) => ({
    id: String(i), created_at: '2026-02-01T02:00:00.423' + String(i).padStart(3, '0') + 'Z',
  }))
  const live = mergeEvents([], events.slice(10).reverse())
  const feed = mergeEvents(live, [...events.slice(0, 20), events[19]])
  assert.deepEqual(feed, events.slice(6).reverse())
  assert.deepEqual(mergeEvents(feed, [events[0]]), feed)
})

test('a transfer is shown from the target’s point of view', () => {
  const event = { actor_nickname: '민수', kind: 'steal', gold_delta: 150 }
  assert.match(attackText(event), /민수.*150G/)
  assert.match(attackText({ ...event, gold_delta: 0 }), /지켰어요/)
  assert.match(attackText({ ...event, kind: 'swap', gold_delta: -50 }), /\+50G/)
  assert.match(attackText({ ...event, kind: 'swap' }), /−150G/)
})

test('all revealed chest labels, including previously committed offers', () => {
  assert.equal(rewardName({ kind: 'steal_10', steal_percent: 10 }), '10% 뺏기')
  assert.equal(rewardName({ kind: 'steal_20', steal_percent: 20 }), '20% 뺏기')
  assert.equal(rewardName({ kind: 'steal_30', steal_percent: 30 }), '30% 강력 강탈!')
  assert.equal(rewardName({ kind: 'steal_25' }), '25% 뺏기')
  assert.equal(stealPercent({ kind: 'steal', amount: 150 }), null)
  assert.equal(rewardName({ kind: 'gold', amount: 50, fallback: true }), '+50G')
})

test('estimates use PostgreSQL positive rounding, minimum 1G and both balance limits', () => {
  assert.deepEqual([10,20,30].map(p => estimatedSteal(1200, p, 0)), [120,240,360])
  for (const [score,pct,value] of [[0,30,0],[1,10,1],[2,20,1],[14,10,1],[15,10,2],
    [25,30,8],[26,25,7],[999999999,30,300000000]]) {
    assert.equal(estimatedSteal(score,pct,0),value)
  }
  assert.equal(estimatedSteal(1200,30,999999998),1)
  assert.equal(estimatedSteal(1200,30,999999999),0)
  assert.equal(estimatedSteal(99,null,0,150),99)
})

test('live balances reorder projected targets without leaking extra players or replacing names', () => {
  const targets = [{ id:'a', nickname:'김철수', score:1200 }, { id:'b', nickname:'홍길동', score:500 }]
  const live = [{player_id:'a',gold:0,nickname:'김O수'}, {player_id:'c',gold:9999,nickname:'다른 사람'}]
  assert.deepEqual(rankTargets(targets,live).map(x => [x.nickname,x.score]), [['홍길동',500],['김철수',0]])
  assert.equal(targets[0].score,1200)
})

test('alerts show the actual percentage and loss, including jackpot and zero', () => {
  const attack = { kind: 'steal', actor_nickname: '홍길동', steal_percent: 20, gold_delta: 240 }
  assert.match(attackText(attack), /홍길동.*20% \(240G\)/)
  assert.match(attackText({ ...attack, steal_percent: 30, gold_delta: 360 }), /30% \(360G\).*강탈/)
  assert.match(attackText({ ...attack, gold_delta: 0 }), /20% \(0G\)/)
})
