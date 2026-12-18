import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { audioRunning, clampVolume, playSfx, setSfxOutput, unlockAudio } from '../lib/retroSfx'

const muteKey = 'eomssam_sfx_muted'
const volumeKey = 'eomssam_sfx_volume'

type Settings = { muted: boolean; volume: number }
type Sound = Settings & {
  toggleMute: () => void
  setVolume: (value: number) => void
  play: typeof playSfx
}

const SoundContext = createContext<Sound | null>(null)

function readSettings(): Settings {
  try {
    return {
      muted: localStorage.getItem(muteKey) === 'true',
      volume: clampVolume(Number(localStorage.getItem(volumeKey) || 0.7)),
    }
  } catch {
    return { muted: false, volume: 0.7 }
  }
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(readSettings)
  const current = useRef(settings)

  useEffect(() => {
    setSfxOutput(current.current.muted, current.current.volume)
    // Touch devices may only accept activation at touchend or click. After
    // activation only retry if the browser suspended/interrupted the context.
    const activate = () => { if (!audioRunning()) unlockAudio() }
    const gestures = ['pointerdown', 'keydown', 'touchend', 'click']
    gestures.forEach(event => window.addEventListener(event, activate, { capture: true, passive: true }))
    return () => gestures.forEach(event => window.removeEventListener(event, activate, true))
  }, [])

  const apply = useCallback((next: Settings) => {
    current.current = next
    setSfxOutput(next.muted, next.volume)
    setSettings(next)
    try {
      localStorage.setItem(muteKey, String(next.muted))
      localStorage.setItem(volumeKey, String(next.volume))
    } catch { /* Private browsing may block storage. */ }
  }, [])

  const play = useCallback<typeof playSfx>((name, options) => {
    if (!current.current.muted) playSfx(name, options)
  }, [])

  const toggleMute = useCallback(() => {
    const muted = !current.current.muted
    apply({ ...current.current, muted })
    if (!muted) play('menuConfirm')
  }, [apply, play])

  const setVolume = useCallback((volume: number) => {
    apply({ ...current.current, volume: clampVolume(volume) })
  }, [apply])
  const value = useMemo(() => ({ ...settings, toggleMute, setVolume, play }), [settings, toggleMute, setVolume, play])

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>
}

export function useSound() {
  const context = useContext(SoundContext)
  if (!context) throw new Error('SoundProvider is missing')
  return context
}

// One instance per visible round. Server clock resyncs can move a second backwards.
export function useCountdownSound(seconds: number | null) {
  const { play } = useSound()
  const next = useRef(5)
  useEffect(() => {
    if (seconds === null || seconds <= 0 || seconds > next.current) return
    next.current = seconds - 1
    play('countdownTick', { seconds })
  }, [seconds, play])
}
