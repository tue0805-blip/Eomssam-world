import type { AvatarId } from '../components/pixel/PixelAvatars'
import { startBattleRoyaleRoom } from './battleRoyaleApi'
import { startGoldQuest } from './goldQuestApi'
import { getClient } from './supabase'
import type { Room, Player } from './useRoom'

export interface StudentPlayableQuiz {
  id: string
  title: string
  description: string | null
  question_count: number
}

export interface StudentRoomMember {
  player_id: string
  display_name: string
  avatar_id: AvatarId
  is_me: boolean
  is_host: boolean
  class_name?: string | null // Teacher-only projection
}

export interface StudentRoomCard {
  room_id: string
  pin_code: string
  game_mode: Room['game_mode']
  quiz_title: string
  question_count: number
  status: 'waiting' | 'playing'
  max_players: number
  allowed_grade_key: string
  duration_sec: number
  starting_energy: number
  shuffle_choices: boolean
  is_host: boolean
  is_joined: boolean
  created_at: string
  participants: StudentRoomMember[]
}

export interface CreateStudentRoomInput {
  quizSetId: string
  gameMode: Room['game_mode']
  maxPlayers: number
  durationSec: number
  allowStealSwap: boolean
  stealSwapTimeoutSec: number
  startingEnergy: number
  shuffleChoices: boolean
}

export interface StudentRoomSettings {
  student_room_creation_enabled: boolean
  student_room_awards_xp: boolean
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  const { data, error } = await getClient().rpc(name, args).abortSignal(signal ?? AbortSignal.timeout(10000))
  if (error) throw error
  return data
}

export async function getStudentRoomSettings(signal: AbortSignal) {
  const { data, error } = await getClient().from('platform_settings')
    .select('student_room_creation_enabled,student_room_awards_xp').eq('id', 1)
    .abortSignal(signal).single<StudentRoomSettings>()
  if (error) throw error
  return data
}

export const getStudentPlayableQuizzes = () => rpc<StudentPlayableQuiz[]>('get_student_playable_quizzes')
export const getGradeStudentRooms = (signal: AbortSignal) =>
  rpc<StudentRoomCard[]>('get_grade_student_rooms', {}, signal)

export function createStudentRoom(input: CreateStudentRoomInput) {
  return rpc<{ room_id: string; pin_code: string; allowed_grade_key: string }>('create_student_room', {
    p_quiz_set_id: input.quizSetId, p_game_mode: input.gameMode, p_max_players: input.maxPlayers,
    p_duration_sec: input.durationSec, p_allow_steal_swap: input.allowStealSwap,
    p_steal_swap_timeout_sec: input.stealSwapTimeoutSec, p_starting_energy: input.startingEnergy,
    p_shuffle_choices: input.shuffleChoices,
  })
}

export const joinGameRoom = (pin: string, nickname: string | null = null) =>
  rpc<string>('join_game_room', { p_pin_code: pin, p_nickname: nickname })
export const closeStudentRoom = (roomId: string) =>
  rpc<void>('close_student_room', { p_room_id: roomId })
export const kickStudentRoomPlayer = (roomId: string, playerId: string) =>
  rpc<void>('kick_student_room_player', { p_room_id: roomId, p_player_id: playerId })
export const updateStudentRoomSettings = (settings: StudentRoomSettings) =>
  rpc<void>('update_student_room_settings', {
    p_enabled: settings.student_room_creation_enabled, p_awards_xp: settings.student_room_awards_xp,
  })
export const toggleQuizStudentPlayable = (id: string, playable: boolean) =>
  rpc<void>('toggle_quiz_student_playable', { p_quiz_set_id: id, p_playable: playable })
export const getStudentRoomRoster = (roomId: string) =>
  rpc<{ quiz_title: string; players: Player[] }>('get_student_room_roster', { p_room_id: roomId })

export function startStudentRoom(room: Room) {
  if (room.game_mode === 'gold_quest') return startGoldQuest(room.id)
  if (room.game_mode === 'battle_royale') return startBattleRoyaleRoom(room.id)
  return rpc<void>('advance_room_state', {
    p_room_id: room.id, p_action: 'start', p_expected_index: room.current_question_index,
  })
}

export const tickStudentRoom = (roomId: string) => rpc<boolean>('tick_student_room', { p_room_id: roomId })
