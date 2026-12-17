import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchHallOfFameSettings, type HallSettings } from './hallOfFameApi'
import { errorText, getClient } from './supabase'

// Realtime and PostgREST can express the same instant with different offsets.
// Keep PostgreSQL's microseconds when comparing rapid visibility changes.
export function settingsVersion(settings: HallSettings) {
  const time = settings.updated_at.replace(/([+-]\d{2})$/, '$1:00')
  const fraction = time.match(/\.(\d+)/)?.[1] ?? ''
  return Math.floor(Date.parse(time) / 1000) * 1e6 + Number(fraction.padEnd(6, '0').slice(0, 6))
}

export function useHallSettings() {
  const [settings, setSettings] = useState<HallSettings>()
  const [error, setError] = useState('')
  const reload = useRef(() => {})
  const accept = useCallback((next: HallSettings) => {
    // An older request may complete after the teacher has sealed the board.
    setSettings(old => old && settingsVersion(old) >= settingsVersion(next) ? old : next)
    setError('')
  }, [])

  useEffect(() => {
    const db = getClient()
    let active = true
    let sequence = 0
    async function refresh() {
      const request = ++sequence
      try {
        const next = await fetchHallOfFameSettings()
        if (active && request === sequence) accept(next)
      } catch (err) {
        if (active && request === sequence) setError(errorText(err))
      }
    }
    function offline() {
      sequence++
      setError('인터넷 연결을 확인해 주세요. 다시 연결되면 공개 상태를 확인합니다.')
    }
    const resume = () => { if (!document.hidden) void refresh() }
    reload.current = refresh
    void refresh()
    const channel = db.channel('hall-settings')
      .on<HallSettings>('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'platform_settings', filter: 'id=eq.1',
      }, ({ new: row }) => {
        if (!active) return
        if (!row.updated_at || !Number.isFinite(settingsVersion(row))) {
          void refresh()
          return
        }
        sequence++
        accept(row)
      })
      .subscribe(status => { if (active && status === 'SUBSCRIBED') void refresh() })
    const poll = window.setInterval(resume, 20000)
    window.addEventListener('offline', offline)
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      active = false
      window.clearInterval(poll)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
      void db.removeChannel(channel)
    }
  }, [accept])

  return { settings, error, accept, refresh: () => reload.current() }
}
