import type { AvatarId } from '../components/pixel/PixelAvatars'
import { getClient } from './supabase'

export type BattlePhase = 'lobby' | 'matchup' | 'question' | 'round_result' | 'finished'
export type BattleOutcome = 'p1_win' | 'p2_win' | 'both_wrong' | 'draw' | 'bye' | 'sudden_death'
export type BattleChoiceIndex = 0 | 1 | 2 | 3

export interface BattlePlayer {
  /** The per-room ID used by battle_matches, not the account ID. */
  id: string
  nickname: string
  avatar_id: AvatarId
  energy: number
  score: number
  is_eliminated: boolean
  eliminated_round: number | null
  bye_count: number
  battle_wins: number
  battle_losses: number
  final_rank: number | null
}

export interface MyBattlePlayer extends BattlePlayer {
  xp_awarded: number | null
  // Live counts would disclose whether the last answer was right.
  correct_count: number | null
  wrong_count: number | null
}

export interface BattleQuestion {
  id: string
  prompt: string
  choices: [string, string] | [string, string, string] | [string, string, string, string]
  time_limit_sec: number
}

interface MatchResult {
  id: string
  is_bye: boolean
  status: 'pending' | 'resolved'
  outcome: BattleOutcome | null
  winner_player_id: string | null
}

/** Public projection for a round board or a Realtime change. */
export interface BattleMatch extends MatchResult {
  room_id: string
  round_number: number
  question_id: string
  player1_id: string
  player2_id: string | null
  p1_elapsed_ms: number | null
  p1_submitted_at: string | null
  p2_elapsed_ms: number | null
  p2_submitted_at: string | null
  created_at: string
}

export interface MyBattleMatch extends MatchResult {
  side: 'p1' | 'p2'
  opponent: BattlePlayer | null
  submitted: boolean
  opponent_submitted: boolean
  opponent_elapsed_ms: number | null
  elapsed_ms: number | null
  is_correct: boolean | null
}

export interface SpectatorMatch extends MatchResult {
  player1: BattlePlayer
  player2: BattlePlayer | null
  p1_submitted: boolean
  p2_submitted: boolean
  p1_elapsed_ms: number | null
  p2_elapsed_ms: number | null
}

export interface BattleEvent {
  id: string
  room_id: string
  created_at: string
  kind: 'battle_round' | 'battle_final'
  round_number: number
  message: string
}

interface BattleProgress {
  status: 'waiting' | 'playing' | 'finished'
  battle_round: number
  starting_energy: number
  submitted_count: number
}

export interface BattleRoom extends BattleProgress {
  id: string
  pin: string
  quiz_set_id: string
  game_mode: 'battle_royale'
  current_question_index: number
  battle_phase: BattlePhase
  round_started_at: string | null
  round_ends_at: string | null
}

interface BattleSnapshot extends BattleProgress {
  room_id: string
  server_time: string
  survivor_count: number
  total_players: number
  me: MyBattlePlayer
  match: MyBattleMatch | null
  is_spectator: boolean
  spectator_matches: SpectatorMatch[]
  roster: BattlePlayer[]
}

export type BattleState = BattleSnapshot & (
  | {
      battle_phase: 'question'
      question: BattleQuestion
      round_started_at: string
      round_ends_at: string
    }
  | {
      battle_phase: Exclude<BattlePhase, 'question'>
      question: null
      round_started_at: string | null
      round_ends_at: string | null
    }
)

export interface BattleSubmission {
  submitted: true
  elapsed_ms: number
  match_complete: boolean
  all_submitted: boolean
}

export interface BattleArena extends BattleProgress {
  room_id: string
  server_time: string
  battle_phase: BattlePhase
  round_started_at: string | null
  round_ends_at: string | null
  question: BattleQuestion | null
  correct_answer: string | null
  matches: SpectatorMatch[]
  roster: (BattlePlayer & { player_id: string })[]
}

export interface BattleRoundResult {
  battle_round: number
  battle_phase: 'round_result' | 'finished'
  survivor_count: number
  eliminated_count: number
  sudden_death: boolean
  has_champion: boolean
  champion_player_id: string | null
}

// Never retry a mutation on a lost response. Refresh the room or fetch the
// student's current state, including the current match ID and submitted flag.
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args).abortSignal(AbortSignal.timeout(10000))
  if (error) throw error
  return data
}

export function createBattleRoyaleRoom(quizSetId: string, startingEnergy = 5, shuffle = true) {
  return rpc<string>('create_battle_royale_room', {
    p_quiz_set_id: quizSetId, p_starting_energy: startingEnergy, p_shuffle_choices: shuffle,
  })
}

export function startBattleRoyaleRoom(roomId: string) {
  return rpc<void>('start_battle_royale_room', { p_room_id: roomId })
}

export function prepareNextBattleRound(roomId: string) {
  return rpc<void>('prepare_next_battle_round', { p_room_id: roomId })
}

export function beginBattleQuestion(roomId: string) {
  return rpc<void>('begin_battle_question', { p_room_id: roomId })
}

export function getMyBattleState(roomId: string) {
  return rpc<BattleState>('get_my_battle_state', { p_room_id: roomId })
}

export function getBattleArena(roomId: string) {
  return rpc<BattleArena>('get_battle_arena', { p_room_id: roomId })
}

export function submitBattleAnswer(roomId: string, matchId: string, selectedIndex: BattleChoiceIndex) {
  return rpc<BattleSubmission>('submit_battle_answer', {
    p_room_id: roomId, p_match_id: matchId, p_selected_index: selectedIndex,
  })
}

export function resolveBattleRound(roomId: string) {
  return rpc<BattleRoundResult>('resolve_battle_round', { p_room_id: roomId })
}

export function finishBattleRoyaleRoom(roomId: string) {
  return rpc<void>('finish_battle_royale_room', { p_room_id: roomId })
}

export async function fetchBattleRoom(pin: string): Promise<BattleRoom> {
  const { data, error } = await getClient().from('game_rooms')
    .select('id,pin,quiz_set_id,game_mode,status,current_question_index,submitted_count,starting_energy,battle_round,battle_phase,round_started_at,round_ends_at')
    .eq('pin', pin).eq('game_mode', 'battle_royale').abortSignal(AbortSignal.timeout(10000))
    .single<BattleRoom>()
  if (error) throw error
  return data
}

export async function fetchBattleMatches(roomId: string, roundNumber: number): Promise<BattleMatch[]> {
  // The database explicitly denies access to selected indices and grades.
  const { data, error } = await getClient().from('battle_matches')
    .select('id,room_id,round_number,question_id,player1_id,player2_id,is_bye,p1_elapsed_ms,p1_submitted_at,p2_elapsed_ms,p2_submitted_at,winner_player_id,outcome,status,created_at')
    .eq('room_id', roomId).eq('round_number', roundNumber)
    .order('id').abortSignal(AbortSignal.timeout(10000))
  if (error) throw error
  return data
}
