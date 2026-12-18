import type { AvatarId } from '../components/pixel/PixelAvatars'
import { getClient } from './supabase'

export type QuestRecord = {
  room_id: string
  quiz_title: string
  game_mode: 'classic' | 'gold_quest' | 'battle_royale'
  finished_at: string | null
  joined_at: string
  score: number
  final_rank: number | null
  total_players: number
  correct_count: number
  wrong_count: number
  xp_awarded: number | null
}

export type ExplorerProfile = {
  student_code: string | null
  display_name: string | null
  class_name: string | null
  avatar_id: AvatarId
  total_xp: number
  games_played: number
  total_correct: number
  total_answered: number
  recent_history: QuestRecord[]
}

export async function readExplorer(signal: AbortSignal): Promise<ExplorerProfile> {
  const { data, error } = await getClient().rpc('get_my_explorer_profile').abortSignal(signal)
  if (error || !data) throw error ?? new Error('student_required')
  return data
}

export async function equipAvatar(avatarId: AvatarId) {
  const { error } = await getClient().rpc('update_my_avatar', { p_avatar_id: avatarId })
    .abortSignal(AbortSignal.timeout(10000))
  if (error) throw error
}
