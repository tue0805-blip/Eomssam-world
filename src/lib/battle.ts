import type { BattlePhase, BattleState, SpectatorMatch } from './battleRoyaleApi'

export function maskNameWithO(name: string) {
  const letters = Array.from(name.trim())
  if (letters.length < 2) return 'O'
  return letters[0] + 'O'.repeat(Math.max(1, letters.length - 2)) + (letters.length > 2 ? letters.at(-1) : '')
}

export function displayMs(ms: number | null) {
  return ms == null ? '미제출' : (ms / 1000).toFixed(2) + '초'
}

const preferences = new Map<string, boolean>()
const key = (pin: string) => 'eomssam_battle_auto_' + pin

export function saveAutoAdvance(pin: string, enabled: boolean) {
  preferences.set(pin, enabled)
  try { localStorage.setItem(key(pin), String(enabled)) } catch { /* In-memory preference remains available. */ }
}

export function readAutoAdvance(pin: string) {
  // Don't take over a game automatically on a different projector.
  try { return preferences.get(pin) ?? (localStorage.getItem(key(pin)) === 'true') }
  catch { return preferences.get(pin) ?? false }
}

export function stepDelay(phase: BattlePhase) {
  return phase === 'matchup' ? 3000 : phase === 'round_result' ? 4000 : 0
}

export function canSettle(count: number, total: number, remainingMs: number) {
  // 008 accepts answers through the inclusive one-second grace period.
  return (total > 0 && count >= total) || remainingMs < -1000
}

export function matchVerdict(match: SpectatorMatch, side: 'p1' | 'p2') {
  if (match.outcome === 'both_wrong') return 'loss'
  if (match.outcome !== 'p1_win' && match.outcome !== 'p2_win') return match.outcome
  return match.outcome === side + '_win' ? 'win' : 'loss'
}

// Keep the student's own avatar on the left, including when assigned player 2.
// Orient the verdict as well as the two elapsed times.
export function personalDuel({ match, me }: BattleState): SpectatorMatch | null {
  if (!match) return null
  const swapped = match.side === 'p2'
  const outcome = !swapped ? match.outcome
    : match.outcome === 'p1_win' ? 'p2_win' : match.outcome === 'p2_win' ? 'p1_win' : match.outcome
  return {
    id: match.id, is_bye: match.is_bye, status: match.status, outcome, winner_player_id: match.winner_player_id,
    player1: me, player2: match.opponent, p1_elapsed_ms: match.elapsed_ms, p2_elapsed_ms: match.opponent_elapsed_ms,
    p1_submitted: match.submitted, p2_submitted: match.opponent_submitted,
  }
}
