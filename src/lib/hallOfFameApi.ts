import type { AvatarId } from '../components/pixel/PixelAvatars'
import { getClient } from './supabase'

export type HallScope = 'class' | 'grade' | 'guild'
export type HallOptions = {
  hall_of_fame_enabled: boolean
  show_class_ranking: boolean
  show_grade_ranking: boolean
  show_guild_ranking: boolean
  mask_student_names: boolean
  ranking_top_limit: number
}
export type HallSettings = HallOptions & { id: 1; updated_at: string }
export type HallFilters = { gradePrefix?: string; className?: string }

type Explorer = {
  rank: number
  display_name: string
  avatar_id: AvatarId
  total_xp: number
}
export type HallEntry = Explorer & {
  class_name: string | null
  games_played: number
  is_me: boolean
}
export type MyStanding = Explorer & { total_participants: number; xp_to_next_rank: number }
export type GuildEntry = {
  rank: number
  class_name: string
  member_count: number
  total_xp: number
  avg_xp: number
  top_avatar_id: AvatarId
  is_my_class: boolean
}
export type HallPreview = {
  is_teacher_preview: true
  available_grades: string[]
  available_classes: string[]
  grade_prefix: string | null
  class_name: string | null
}
type HallBoard = { locked: false } & (HallPreview | { is_teacher_preview: false }) & (
  | { scope: 'class' | 'grade'; entries: HallEntry[]; my_standing: MyStanding | null }
  | { scope: 'guild'; entries: GuildEntry[] }
)
export type HallResult = { settings: HallSettings } & ({ locked: true } | HallBoard)

export const hallScopes: HallScope[] = ['class', 'grade', 'guild']
export function enabledScopes(settings: HallOptions) {
  return hallScopes.filter(scope => settings[`show_${scope}_ranking`])
}

export async function fetchHallOfFameSettings(): Promise<HallSettings> {
  const { data, error } = await getClient().from('platform_settings')
    .select('id,hall_of_fame_enabled,show_class_ranking,show_grade_ranking,show_guild_ranking,mask_student_names,ranking_top_limit,updated_at')
    .eq('id', 1).abortSignal(AbortSignal.timeout(10000)).single<HallSettings>()
  if (error) throw error
  return data
}

export async function updateHallOfFameSettings(patch: Partial<HallOptions>): Promise<HallSettings> {
  const args = Object.fromEntries(Object.entries(patch).map(([key, value]) => ['p_' + key, value]))
  const { data, error } = await getClient().rpc('update_hall_of_fame_settings', args)
    .abortSignal(AbortSignal.timeout(10000))
  if (error) throw error
  if (data?.id !== 1) throw new Error('invalid_hall_response')
  return data
}

export async function fetchHallOfFame(scope: HallScope, filters: HallFilters = {}): Promise<HallResult> {
  const { data, error } = await getClient().rpc('get_hall_of_fame', {
    p_scope: scope, p_grade_prefix: filters.gradePrefix ?? null, p_class_name: filters.className ?? null,
  }).abortSignal(AbortSignal.timeout(10000))
  if (error) throw error
  if (typeof data?.locked !== 'boolean' || !data.settings || (!data.locked && data.scope !== scope)) throw new Error('invalid_hall_response')
  return data
}
