import type { GoldEvent, GoldTarget, Reward } from './goldQuestApi'
import type { Player } from './useRoom'

// Postgres returns timestamptz in UTC. Compare the fractional part as well as
// milliseconds to preserve the tie-break for students joining almost together.
function instant(iso: string) {
  const micros = (iso.split('.')[1]?.match(/^\d+/)?.[0] ?? '').padEnd(6, '0')
  return Date.parse(iso) * 1000 + Number(micros.slice(3, 6))
}

export function goldRank(a: Player, b: Player) {
  return b.gold - a.gold || instant(a.joined_at) - instant(b.joined_at) || a.player_id.localeCompare(b.player_id)
}

export function stealPercent(reward: Reward) {
  if ('steal_percent' in reward && reward.steal_percent != null) return reward.steal_percent
  const legacy = /^steal_([1-9]\d?|100)$/.exec(reward.kind)
  return legacy ? Number(legacy[1]) : null
}

export function rewardName(reward: Reward) {
  if (reward.kind === 'gold') return '+' + reward.amount + 'G'
  if (reward.kind === 'triple') return '골드 3배'
  if (reward.kind === 'swap') return '바꾸기'
  const pct = stealPercent(reward)
  return pct === 30 ? '30% 강력 강탈!' : pct ? pct + '% 뺏기' : '뺏기'
}

// Keep the authorized nicknames from the offer. Student-room roster updates
// can contain masked names, so only merge live balances and avatars by ID.
export function rankTargets(targets: GoldTarget[], players: Player[]) {
  const live = new Map(players.map(p => [p.player_id, p]))
  return targets.map(target => {
    const p = live.get(target.id)
    return p ? { ...target, score: p.gold, avatar_id: p.avatar_id } : target
  }).sort((a, b) => b.score - a.score)
}

// Nonnegative integers only. Round the exact product once like Postgres numeric,
// then cap both sides of the transfer. This is never used to submit a payout.
export function estimatedSteal(score: number, pct: number | null, actorGold: number, fixed = 0) {
  if (score <= 0) return 0
  const amount = pct === null ? fixed : Math.max(1, Math.round(score * pct / 100))
  return Math.min(amount, score, Math.max(0, 999_999_999 - actorGold))
}

export function mergeEvents(current: GoldEvent[], incoming: GoldEvent[]) {
  const events = new Map([...current, ...incoming].map(event => [event.id, event]))
  return [...events.values()].sort((a, b) => instant(b.created_at) - instant(a.created_at) ||
    b.id.localeCompare(a.id)).slice(0, 15)
}

export function attackText(event: GoldEvent) {
  const amount = Math.abs(event.gold_delta).toLocaleString('ko-KR') + 'G'
  if (event.kind === 'steal') {
    const pct = event.steal_percent
    const value = pct ? pct + '% (' + amount + ')' : amount
    return event.gold_delta > 0
      ? '앗! ' + event.actor_nickname + '님이 내 골드 ' + value + (pct === 30 ? '를 강탈했어요!' : '를 가져갔어요!')
      : event.actor_nickname + '님이 뺏기를 시도했지만 골드를 지켰어요! ' + value
  }
  return event.actor_nickname + '님이 나와 골드를 바꿨어요! ' +
    (event.gold_delta < 0 ? '+' : event.gold_delta > 0 ? '−' : '') + amount
}
