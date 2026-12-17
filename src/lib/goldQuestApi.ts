import { getClient } from './supabase'

export type Reward = { kind: 'gold' | 'triple' | 'steal' | 'swap'; amount: number }
export type GoldEvent = {
  id: string
  room_id: string
  created_at: string
  kind: Reward['kind']
  actor_player_id: string
  actor_nickname: string
  target_player_id: string | null
  target_nickname: string | null
  gold_delta: number
}

export type OpenChests = {
  offer_id: string
  selected_index: number
  chests: [Reward, Reward, Reward]
}

export type GoldStep =
  | { state: 'question'; attempt_id: string; prompt: string; options: string[] }
  | { state: 'choose_chest'; offer_id: string; status: 'pending' }
  | ({ state: 'pick_target'; status: 'awaiting_target' } & OpenChests)
  | { state: 'finished' }

// Never retry mutations here. If a response is lost, recover the active attempt
// or offer by asking the server for the player's current step.
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args).abortSignal(AbortSignal.timeout(8000))
  if (error) throw error
  return data
}

export function createGoldRoom(quizSetId: string, durationSec: number, allowStealSwap: boolean) {
  return rpc<string>('create_gold_room', {
    p_quiz_set_id: quizSetId, p_duration_sec: durationSec, p_allow_steal_swap: allowStealSwap,
  })
}

export function startGoldQuest(roomId: string) {
  return rpc<void>('start_gold_quest', { p_room_id: roomId })
}

export function finishGoldQuest(roomId: string, early = false) {
  return rpc<void>('finish_gold_quest', { p_room_id: roomId, p_early: early })
}

export function getNextGoldQuestion(roomId: string) {
  return rpc<GoldStep>('get_next_gold_question', { p_room_id: roomId })
}

export function submitGoldAnswer(roomId: string, attemptId: string, index: number) {
  return rpc<{ is_correct: true; offer_id: string } | { is_correct: false; offer_id: null }>(
    'submit_gold_answer', { p_room_id: roomId, p_attempt_id: attemptId, p_selected_index: index },
  )
}

export function openGoldChest(roomId: string, offerId: string, index: number) {
  return rpc<OpenChests & { status: 'awaiting_target' | 'resolved'; gold_delta: number }>(
    'open_gold_chest', { p_room_id: roomId, p_offer_id: offerId, p_chest_index: index },
  )
}

export function resolveChestTarget(roomId: string, offerId: string, targetId: string) {
  return rpc<{ gold_delta: number }>('resolve_chest_target', {
    p_room_id: roomId, p_offer_id: offerId, p_target_player_id: targetId,
  })
}

export function formatGoldTime(seconds: number | null) {
  if (seconds === null) return '--:--'
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
}

export async function getGoldDeadline(endsAt: string) {
  const before = performance.now()
  const timestamp = await rpc<string>('room_clock', {})
  const midpoint = (before + performance.now()) / 2
  const end = midpoint + (Date.parse(endsAt) - Date.parse(timestamp))
  if (!Number.isFinite(end)) throw new Error('invalid_clock')
  return end
}
