import { useEffect, useId, useRef, useState } from 'react'
import { useSound } from '../../contexts/SoundContext'
import './SoundToggleButton.css'

function SpeakerBody() {
  return <>
    <path fill="currentColor" d="M0 6h3V5h1V4h1V3h1V2h2v12H6v-1H5v-1H4v-1H3v-1H0z"/>
    <path fill="#111833" d="M2 7h1v2H2zM6 5h1v6H6z"/>
  </>
}

export function PixelSpeakerOn() {
  return <svg aria-hidden="true" className="pixel-art" width="24" height="24" viewBox="0 0 16 16" shapeRendering="crispEdges">
    <SpeakerBody />
    <path fill="currentColor" d="M9 5h2v1H9zM10 6h2v4h-2zM9 10h2v1H9zM12 3h2v1h-2zM13 4h2v2h-2zM14 6h2v4h-2zM13 10h2v2h-2zM12 12h2v1h-2z"/>
  </svg>
}

export function PixelSpeakerMuted() {
  return <svg aria-hidden="true" className="pixel-art" width="24" height="24" viewBox="0 0 16 16" shapeRendering="crispEdges">
    <SpeakerBody />
    <path fill="#ff94aa" d="M10 5h2v2h-2zM14 5h2v2h-2zM12 7h2v2h-2zM10 9h2v2h-2zM14 9h2v2h-2z"/>
  </svg>
}

export default function SoundToggleButton() {
  const { muted, volume, toggleMute, setVolume, play } = useSound()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const settings = useRef<HTMLButtonElement>(null)
  const id = useId()
  const percent = Math.round(volume * 100)

  useEffect(() => {
    if (!open) return
    function outside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        settings.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div ref={root} className="sound-control" data-muted={muted}>
      <div className="sound-switch" onContextMenu={event => { event.preventDefault(); setOpen(true) }}>
        <button type="button" className="sound-power" onClick={toggleMute}
          aria-label="효과음" aria-pressed={!muted} title={muted ? '효과음 켜기' : '효과음 끄기'}>
          {muted ? <PixelSpeakerMuted /> : <PixelSpeakerOn />}
          <span>{muted ? 'MUTE' : 'SFX ON'}</span>
        </button>
        <button type="button" className="sound-setup" ref={settings} aria-label="효과음 설정" title="효과음 설정"
          aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
          <svg aria-hidden="true" className="pixel-art" width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges">
            <path fill="currentColor" fillRule="evenodd" d="M6 0h4v2h2V1h2v1h1v2h-1v2h2v4h-2v2h1v2h-1v1h-2v-1h-2v2H6v-2H4v1H2v-1H1v-2h1v-2H0V6h2V4H1V2h1V1h2v1h2zM6 5v1H5v4h1v1h4v-1h1V6h-1V5z"/>
          </svg>
        </button>
      </div>
      {open && <section id={id} className="panel sound-options" aria-label="효과음 설정">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={id + '-volume'}>효과음 볼륨</label>
          <output className="font-pixel text-brand" htmlFor={id + '-volume'}>{percent}%</output>
        </div>
        <input type="range" id={id + '-volume'} min="10" max="100" step="1" value={percent}
          aria-valuetext={percent + '%'} onChange={event => setVolume(event.target.valueAsNumber / 100)} />
        <button type="button" className="btn" disabled={muted} onClick={() => play('correct')}>
          <PixelSpeakerOn /> 테스트 사운드
        </button>
        {muted && <p className="mt-2 text-center text-sm text-muted">스피커를 눌러 음소거를 해제하세요.</p>}
      </section>}
    </div>
  )
}
