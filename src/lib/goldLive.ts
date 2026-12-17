import type { GoldEvent } from './goldQuestApi'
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

export function mergeEvents(current: GoldEvent[], incoming: GoldEvent[]) {
  const events = new Map([...current, ...incoming].map(event => [event.id, event]))
  return [...events.values()].sort((a, b) => instant(b.created_at) - instant(a.created_at) ||
    b.id.localeCompare(a.id)).slice(0, 15)
}

export function attackText(event: GoldEvent) {
  const amount = Math.abs(event.gold_delta).toLocaleString('ko-KR') + 'G'
  if (event.kind === 'steal') {
    return event.gold_delta > 0
      ? '앗! ' + event.actor_nickname + '님이 내 골드 ' + amount + '를 가져갔어요!'
      : event.actor_nickname + '님이 뺏기를 시도했지만 골드를 지켰어요!'
  }
  return event.actor_nickname + '님이 나와 골드를 바꿨어요! ' +
    (event.gold_delta < 0 ? '+' : event.gold_delta > 0 ? '−' : '') + amount
}
