import { getClient } from './supabase'
import type { AvatarId } from '../components/pixel/PixelAvatars'

export type OmokRuleMode = 'standard' | 'free'
export type TurnTime = 15 | 30 | 60
export type Color = 1 | 2
export type Cell = 0 | Color
export type Point = { x: number; y: number }
export type OmokReason = 'five_in_a_row' | 'timeout' | 'resign' | 'draw' | 'closed'

export interface OmokPlayer {
  display_name: string
  avatar_id: AvatarId
  is_me: boolean
}

export interface OmokOptions {
  rule_mode: OmokRuleMode
  turn_time_sec: TurnTime
  random_colors: boolean
}

interface RoomKey {
  room_id: string
  pin_code: string
}

export interface OmokCard extends RoomKey, OmokOptions {
  allowed_grade_key: string | null
  status: 'waiting' | 'playing' | 'finished'
  black: OmokPlayer | null
  white: OmokPlayer | null
  move_count: number
}

export interface OmokRoom extends OmokCard {
  locked: false
  board: Cell[]
  current_turn: Color
  last_move_x: number | null
  last_move_y: number | null
  turn_started_at: string | null
  turn_ends_at: string | null
  server_now: string
  paused: boolean
  winner: Color | null
  win_reason: OmokReason | null
  winning_line: Point[] | null
  my_xp: number | null
  settled_cap: number | null
}

export interface OmokStats {
  omok_wins: number
  omok_draws: number
  omok_losses: number
}

export interface OmokLobbyData extends OmokStats {
  omok_enabled: boolean
  omok_daily_xp_cap: number
  grade_key: string | null
  today_omok_xp: number
  rooms: OmokCard[]
}

export const ruleName = (rule: OmokRuleMode) => rule === 'standard' ? '표준 오목' : '자유 오목'
export const gradeName = (grade: string | null) => !grade ? '교사 테스트'
  : /^\d{3}$/.test(grade) ? grade[2] + '학년' : grade
export const recordText = (stats: OmokStats) =>
  stats.omok_wins + '승 ' + stats.omok_draws + '무 ' + stats.omok_losses + '패'
export const myColor = (room: OmokCard): Color | null => room.black?.is_me ? 1 : room.white?.is_me ? 2 : null

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getClient().rpc(name, args).abortSignal(AbortSignal.timeout(9000))
  if (error) throw error
  return data
}

export const getOmokLobby = () => rpc<OmokLobbyData>('get_omok_lobby')

export async function getOmokRoom(pin: string) {
  const start = performance.now()
  const result = await rpc<OmokRoom | { locked: true }>('get_omok_room', { p_pin_code: pin })
  if (result.locked) return result
  // Measure elapsed time on a monotonic clock. Device time and timezone are irrelevant.
  const end = result.turn_ends_at ? Date.parse(result.turn_ends_at) - Date.parse(result.server_now) : 0
  return { ...result, deadline: (start + performance.now()) / 2 + end }
}

export function createOmokRoom(options: OmokOptions) {
  return rpc<RoomKey>('create_omok_room', {
    p_rule_mode: options.rule_mode, p_turn_time_sec: options.turn_time_sec, p_random_colors: options.random_colors,
  })
}

export const joinOmokRoom = (pin: string) => rpc<RoomKey>('join_omok_room', { p_pin_code: pin })

export function placeOmokStone(room: OmokRoom, point: Point) {
  return rpc<void>('place_omok_stone', {
    p_room_id: room.room_id, p_x: point.x, p_y: point.y, p_expected_move: room.move_count,
  })
}

export const claimOmokTimeout = (id: string) => rpc<boolean>('claim_omok_timeout', { p_room_id: id })
export const resignOmokRoom = (id: string, waitingOnly = false) =>
  rpc<void>('resign_omok_room', { p_room_id: id, p_waiting_only: waitingOnly })
export const teacherCloseOmokRoom = (id: string) => rpc<void>('teacher_close_omok_room', { p_room_id: id })

export const updateOmokSettings = (enabled: boolean, cap: number) =>
  rpc<void>('update_omok_settings', { p_enabled: enabled, p_daily_xp_cap: cap })
