import { useCallback, useEffect, useRef, useState } from 'react'
import { getSoloSettings, type SoloSettings } from './soloApi'
import { getClient, errorText } from './supabase'

export function useSoloSettings() {
  const [settings, setSettings] = useState<SoloSettings>()
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const refresh = useCallback(async () => {
    const revision = ++sequence.current
    try {
      const fresh = await getSoloSettings()
      if (revision !== sequence.current) return
      setSettings(fresh)
      setError('')
    } catch (err) {
      if (revision === sequence.current) setError(errorText(err))
    }
  }, [])

  useEffect(() => {
    const db = getClient()
    const resume = () => { if (!document.hidden) void refresh() }
    void refresh()
    const channel = db.channel('solo-settings')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'platform_settings', filter: 'id=eq.1' }, resume)
      .subscribe(status => { if (status === 'SUBSCRIBED') resume() })
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    const timer = window.setInterval(resume, 30000)
    return () => {
      sequence.current++
      window.clearInterval(timer)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
      void db.removeChannel(channel)
    }
  }, [refresh])
  return { settings, refresh, error }
}
