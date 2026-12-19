import { getClient } from './supabase'

export type SoloMode = 'study' | 'survival' | 'review_wrong'
export const soloNames: Record<SoloMode, string> = {
  study: '단원 정복', survival: '실험실 서바이벌', review_wrong: '오답 복습',
}

export interface SoloSettings {
  solo_mode_enabled: boolean
  solo_daily_xp_cap: number
}

export interface SoloQuiz {
  id: string
  title: string
  question_count: number
  play_count: number
  best_study_accuracy: number | null
  best_survival_score: number | null
  best_survival_streak: number | null
}

interface Run {
  session_id: string
  quiz_title: string
  solo_mode: SoloMode
}

interface Stats {
  score: number
  correct_count: number
  wrong_count: number
  max_streak: number
}

export interface SoloRecentRun extends Run, Stats {
  finished_at: string
  ended_early: boolean
  xp_awarded: number
}

export interface SoloCatalog extends SoloSettings {
  today_solo_xp: number
  remaining_daily_xp: number
  total_xp: number
  quizzes: SoloQuiz[]
  recent_runs: SoloRecentRun[]
  active_run: (Run & { current_index: number }) | null
}

export interface SoloSessionState extends Run, Stats {
  quiz_set_id: string
  status: 'playing' | 'finished'
  current_index: number
  total_questions: number
  current_streak: number
  hp: number
  max_hp: number
  wave: number
  shuffle_choices: boolean
}

export interface SoloQuestion {
  id: string
  prompt: string
  options: string[]
}

export interface WrongItem {
  step_index: number
  question_id: string
  prompt: string
  selected_text: string
  correct_text: string
}

export interface SoloSummary extends Stats {
  accuracy: number
  xp_awarded: number
  daily_cap_reached: boolean
  is_record: boolean
  ended_early: boolean
  finished_at: string
  can_replay: boolean
  wrong_question_count: number
  wrong_items: WrongItem[]
}

export interface PlayingSolo {
  session_state: SoloSessionState
  question: SoloQuestion
  summary: null
}
export interface FinishedSolo {
  session_state: SoloSessionState
  question: null
  summary: SoloSummary
}
export type SoloSnapshot = PlayingSolo | FinishedSolo

export interface SoloFeedback {
  is_correct: boolean
  correct_index: number
  earned_points: number
  next: SoloSnapshot
}

type AnswerResponse = Omit<SoloFeedback, 'next'> & { session_state: SoloSessionState } & (
  { next_question: SoloQuestion; summary: null } | { next_question: null; summary: SoloSummary }
)

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getClient().rpc(name, args).abortSignal(AbortSignal.timeout(12000))
  if (error) throw error
  return data
}

export const getSoloCatalog = () => rpc<SoloCatalog>('get_solo_catalog')

export function startSoloSession(quizId: string, mode: SoloMode, shuffle = true, sourceId?: string) {
  return rpc<PlayingSolo>('start_solo_session', {
    p_quiz_set_id: quizId, p_solo_mode: mode, p_shuffle_choices: shuffle, p_source_session_id: sourceId ?? null,
  })
}

export const getSoloSessionState = (id: string) =>
  rpc<SoloSnapshot>('get_solo_session_state', { p_session_id: id })

export async function submitSoloAnswer(id: string, selected: number, step: number): Promise<SoloFeedback> {
  const res = await rpc<AnswerResponse>('submit_solo_answer', {
    p_session_id: id, p_selected_index: selected, p_expected_index: step,
  })
  const { is_correct, correct_index, earned_points, session_state } = res
  const next: SoloSnapshot = res.summary
    ? { session_state, summary: res.summary, question: null }
    : { session_state, summary: null, question: res.next_question }
  return { is_correct, correct_index, earned_points, next }
}

export const finishSoloSessionEarly = (id: string) =>
  rpc<FinishedSolo>('finish_solo_session_early', { p_session_id: id })

export function updateSoloModeSettings(settings: SoloSettings) {
  return rpc<void>('update_solo_mode_settings', {
    p_enabled: settings.solo_mode_enabled, p_daily_xp_cap: settings.solo_daily_xp_cap,
  })
}

export async function getSoloSettings(): Promise<SoloSettings> {
  const { data, error } = await getClient().from('platform_settings')
    .select('solo_mode_enabled,solo_daily_xp_cap').eq('id', 1)
    .abortSignal(AbortSignal.timeout(10000)).single<SoloSettings>()
  if (error) throw error
  return data
}
