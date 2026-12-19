import { getClient } from './supabase'
import type { AvatarId } from '../components/pixel/PixelAvatars'

export type Reward =
  | { kind: 'gold'; amount: number; fallback?: boolean; label?: string }
  | { kind: 'triple' | 'swap'; amount: number }
  | { kind: 'steal' | `steal_${number}`; amount?: number; steal_percent?: number; label?: string }

export type GoldTarget = { id: string; nickname: string; avatar_id: AvatarId; score: number }
export type GoldTransfer = {
  timed_out?: false
  gold_delta: number
  stolen_amount: number | null
  steal_percent: number | null
  target_nickname: string
  actor_new_score: number
  target_new_score: number
}

export type GoldEvent = {
  id: string
  room_id: string
  created_at: string
  kind: 'gold' | 'triple' | 'steal' | 'swap'
  actor_player_id: string
  actor_nickname: string
  target_player_id: string | null
  target_nickname: string | null
  gold_delta: number
  steal_percent: number | null
  message: string | null
}

export type OpenChests = {
  offer_id: string
  selected_index: number
  chests: [Reward, Reward, Reward]
}

type TargetTiming = { server_time: string; target_expires_at: string | null }
type TargetData = TargetTiming & { steal_percent: number | null; targets: GoldTarget[] }
type ResolvedChests = OpenChests & { state: 'resolved'; delta: number; transfer?: GoldTransfer }
type ServerStep =
  | { state: 'question'; attempt_id: string; question_id: string; answered_count: number; prompt: string; options: string[] }
  | { state: 'choose_chest'; offer_id: string; status: 'pending' }
  | ({ state: 'pick_target'; status: 'awaiting_target' } & OpenChests & TargetData)
  | ({ state: 'resolved'; gold_delta: number } & OpenChests)
  | { state: 'finished' }

export type TargetOffer = Extract<ServerStep, { state: 'pick_target' }> & { deadline: number | null }
export type GoldStep = Exclude<ServerStep, { state: 'pick_target' | 'resolved' }> | TargetOffer | ResolvedChests

// Compare server timestamps, then anchor the interval to the device's monotonic clock.
function targetDeadline(offer: TargetTiming, before: number) {
  if (offer.target_expires_at === null) return null
  const midpoint = (before + performance.now()) / 2
  const end = midpoint + (Date.parse(offer.target_expires_at) - Date.parse(offer.server_time))
  if (!Number.isFinite(end)) throw new Error('invalid_clock')
  return end
}

// Never retry mutations here. If a response is lost, recover the active attempt
// or offer by asking the server for the player's current step.
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getClient().rpc(name, args).abortSignal(AbortSignal.timeout(8000))
  if (error) throw error
  return data
}

export function createGoldRoom(quizSetId: string, durationSec: number, allowStealSwap: boolean, shuffle = true, timeout = 15) {
  return rpc<string>('create_gold_room', {
    p_quiz_set_id: quizSetId, p_duration_sec: durationSec, p_allow_steal_swap: allowStealSwap,
    p_shuffle_choices: shuffle, p_steal_swap_timeout_sec: timeout,
  })
}

export function startGoldQuest(roomId: string) {
  return rpc<void>('start_gold_quest', { p_room_id: roomId })
}

export function finishGoldQuest(roomId: string, early = false) {
  return rpc<void>('finish_gold_quest', { p_room_id: roomId, p_early: early })
}

export async function getNextGoldQuestion(roomId: string): Promise<GoldStep> {
  const before = performance.now()
  const step = await rpc<ServerStep>('get_next_gold_question', { p_room_id: roomId })
  if (step.state === 'resolved') return { ...step, delta: step.gold_delta }
  return step.state === 'pick_target' ? { ...step, deadline: targetDeadline(step, before) } : step
}

export function submitGoldAnswer(roomId: string, attemptId: string, index: number) {
  return rpc<{ is_correct: true; offer_id: string } | { is_correct: false; offer_id: null }>(
    'submit_gold_answer', { p_room_id: roomId, p_attempt_id: attemptId, p_selected_index: index },
  )
}

export async function openGoldChest(roomId: string, offerId: string, index: number) {
  const before = performance.now()
  const result = await rpc<OpenChests & (
    | (TargetData & { status: 'awaiting_target' })
    | { status: 'resolved'; gold_delta: number }
  )>(
    'open_gold_chest', { p_room_id: roomId, p_offer_id: offerId, p_chest_index: index },
  )
  return result.status === 'awaiting_target' ? { ...result, deadline: targetDeadline(result, before) } : result
}

export function expireChestTarget(offerId: string) {
  return rpc<{ expired: boolean }>('expire_chest_target', { p_offer_id: offerId })
}

export function resolveChestTarget(roomId: string, offerId: string, targetId: string) {
  return rpc<GoldTransfer | { timed_out: true; message: string }>('resolve_chest_target', {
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
