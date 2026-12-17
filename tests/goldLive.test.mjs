import assert from 'node:assert/strict'
import test from 'node:test'
import { attackText, goldRank, mergeEvents } from '../src/lib/goldLive.ts'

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
