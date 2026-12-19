import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSound } from '../../contexts/SoundContext'
import { useSoloSettings } from '../../lib/useSoloSettings'
import { type SoloSettings, updateSoloModeSettings } from '../../lib/soloApi'
import { errorText } from '../../lib/supabase'
import { PixelAtom } from '../pixel/PixelIcons'

const limits = [0, 100, 150, 300]

export default function SoloSettingsPanel() {
  const { settings, error, refresh } = useSoloSettings()
  const { play } = useSound()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [saved, setSaved] = useState(false)

  async function save(value: SoloSettings) {
    if (busy) return
    setBusy(true)
    setProblem('')
    setSaved(false)
    try {
      await updateSoloModeSettings(value)
      await refresh()
      play('menuConfirm')
      setSaved(true)
    } catch (err) {
      setProblem(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return <section className="panel grid gap-4 p-5 sm:p-7">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h2 className="flex items-center gap-2 text-xl sm:text-2xl"><PixelAtom size={32} />싱글플레이 모드 설정</h2>
      <Link className="btn secondary" to="/solo">싱글플레이 테스트하기</Link>
    </div>
    {settings && <>
      <div className="arena-controls">
        <button role="switch" aria-checked={settings.solo_mode_enabled} disabled={busy}
          onClick={() => save({ ...settings, solo_mode_enabled: !settings.solo_mode_enabled })}>
          싱글플레이 모드 허용<strong>{settings.solo_mode_enabled ? 'ON' : 'OFF'}</strong>
        </button>
      </div>
      <fieldset disabled={busy}>
        <legend>일일 싱글플레이 XP 상한</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {limits.map(n => <button key={n} className="border-2 border-line bg-well px-1 py-3 text-sm aria-pressed:border-mint aria-pressed:bg-mint/10 aria-pressed:text-mint"
            aria-pressed={settings.solo_daily_xp_cap === n} onClick={() => save({ ...settings, solo_daily_xp_cap: n })}>
            {n === 0 ? '지급 안 함(0)' : n === 150 ? '150 XP (추천)' : n + ' XP'}
          </button>)}
        </div>
      </fieldset>
      <p className="text-sm text-muted">한국 시간 자정에 한도가 초기화됩니다. 교사 테스트와 오답 복습에서는 XP가 지급되지 않습니다.</p>
    </>}
    {(problem || error) ? <p role="alert" className="error">{problem || error} <button onClick={refresh}>다시 확인</button></p>
      : <p role="status" className="text-mint">{!settings || busy ? '설정 확인 중…' : saved ? '싱글플레이 설정을 저장했습니다.' : ''}</p>}
  </section>
}
