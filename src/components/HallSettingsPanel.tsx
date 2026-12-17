import { useEffect, useState } from 'react'
import { ArrowRight, Check, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { enabledScopes, updateHallOfFameSettings, type HallOptions } from '../lib/hallOfFameApi'
import { errorText } from '../lib/supabase'
import { useHallSettings } from '../lib/useHallSettings'
import { PixelAtom, PixelCrown, PixelFlask, PixelPlanet } from './pixel/PixelIcons'
import './HallSettingsPanel.css'

const options = [
  { key: 'show_class_ranking', label: '우리 반 순위 공개', icon: PixelFlask },
  { key: 'show_grade_ranking', label: '전체 학년 상위 랭킹 공개', icon: PixelPlanet },
  { key: 'show_guild_ranking', label: '학급 길드전(반별 평균 XP) 공개', icon: PixelCrown },
  { key: 'mask_student_names', label: '학생 이름 가운데 글자 마스킹 (홍*동)', icon: PixelAtom },
] as const

export default function HallSettingsPanel() {
  const { settings, error, refresh, accept } = useHallSettings()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 2300)
    return () => window.clearTimeout(timer)
  }, [message])

  async function save(patch: Partial<HallOptions>) {
    if (saving) return
    setSaving(true)
    setFailed('')
    setMessage('')
    try {
      const next = await updateHallOfFameSettings(patch)
      accept(next)
      setMessage('명예의 전당 설정을 저장했어요.')
    } catch (err) {
      setFailed(errorText(err))
      refresh()
    } finally {
      setSaving(false)
    }
  }

  if (error) return <div className="panel grid justify-items-start gap-4 p-6">
    <p role="alert" className="error">{error}</p>
    <button className="btn secondary" onClick={refresh}><RefreshCw size={17} />다시 시도</button>
  </div>
  if (!settings) return <p role="status">공개 설정을 불러오는 중…</p>

  const open = settings.hall_of_fame_enabled
  const limits = [...new Set([10, 15, 20, 30, settings.ranking_top_limit])].sort((a, b) => a - b)
  return (
    <section className="panel hall-admin" aria-labelledby="hall-settings-title">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="hall-settings-title" className="flex items-center gap-3 text-xl sm:text-3xl">
          <PixelCrown size={36} />명예의 전당 설정
        </h2>
        <Link to="/hall-of-fame" className="btn secondary">명예의 전당 미리보기 <ArrowRight size={18} /></Link>
      </div>
      <div className="hall-master" data-open={open}>
        <div>
          <h3 className="mb-1 font-pixel text-lg font-bold sm:text-xl">학생 공개 설정</h3>
          <p className="text-muted">모든 학급에 적용됩니다. 비공개로 바꾸면 학생 화면이 즉시 봉인됩니다.</p>
        </div>
        <button role="switch" aria-checked={open} disabled={saving}
          onClick={() => save({ hall_of_fame_enabled: !open })}>
          {open ? '학생 공개 ON' : '비공개 OFF'}<span aria-hidden="true" />
        </button>
      </div>
      {failed && <p className="error" role="alert">{failed}</p>}
      <fieldset disabled={saving} className="grid min-w-0 gap-3 md:grid-cols-2">
        <legend className="mb-3 font-pixel text-lg font-bold text-brand">세부 공개 옵션</legend>
        {options.map(({ key, label, icon: Icon }) => (
          <label key={key} className="hall-option">
            <Icon size={28} />{label}
            <input type="checkbox" checked={settings[key]} onChange={e => save({ [key]: e.target.checked })} />
          </label>
        ))}
      </fieldset>
      {!enabledScopes(settings).length && <p className="text-gold" role="status">공개할 순위가 없어 학생 화면이 봉인됩니다.</p>}
      <fieldset className="min-w-0" disabled={saving}>
        <legend className="mb-3 font-pixel text-lg font-bold text-brand">상위 노출 인원</legend>
        <div className="hall-limits">
          {limits.map(limit => (
            <button key={limit} aria-pressed={settings.ranking_top_limit === limit}
              onClick={() => { if (settings.ranking_top_limit !== limit) void save({ ranking_top_limit: limit }) }}>
              TOP {limit}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">개인 순위에 적용됩니다. 목록 밖의 학생도 본인 순위는 확인할 수 있어요.</p>
      </fieldset>
      {message && <p className="hall-saved" role="status"><Check size={20} />{message}</p>}
    </section>
  )
}
