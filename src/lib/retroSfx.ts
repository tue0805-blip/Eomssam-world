export type SfxName = 'menuMove' | 'menuConfirm' | 'correct' | 'wrong' | 'stonePlace' |
  'chestOpen' | 'chestGood' | 'chestJackpot' | 'chestTrap' | 'stealAlert' | 'countdownTick' | 'levelUp'

export type SfxOptions = { streak?: number; seconds?: number }

export function chestRewardSfx(kind: string, delta?: number): SfxName {
  if (kind === 'triple' || kind === 'double' || kind === 'steal_30') return 'chestJackpot'
  if (kind === 'steal' || kind.startsWith('steal_') || kind === 'swap') return 'chestGood'
  return kind === 'gold' && (delta ?? 0) > 0 ? 'chestGood' : 'chestTrap'
}

const masterGain = 0.22
const C4 = 261.63, Eb4 = 311.13, G4 = 392
const C5 = 523.25, D5 = 587.33, E5 = 659.26, G5 = 783.99, A5 = 880, B5 = 987.77
const C6 = 1046.5, E6 = 1318.51, G6 = 1567.98

type Synth = {
  ctx: AudioContext
  bus: DynamicsCompressorNode
  master: GainNode
  voices: Set<AudioScheduledSourceNode>
}

let synth: Synth | undefined
let volume = 0.7
let muted = false
let muteRevision = 0
let lastMove = -Infinity

export function clampVolume(value: number) {
  return Number.isFinite(value) ? Math.max(0.1, Math.min(1, value)) : 0.7
}

export function setSfxOutput(isMuted: boolean, value: number) {
  if (isMuted && !muted) muteRevision++
  muted = isMuted
  volume = clampVolume(value)
  if (!synth) return
  try {
    const { ctx, master, voices } = synth
    const now = ctx.currentTime
    master.gain.cancelScheduledValues(now)
    master.gain.setTargetAtTime(muted ? 0 : masterGain * volume, now, 0.004)
    // Also discard the scheduled tail of a fanfare on mute.
    if (muted) for (const voice of voices) voice.stop(now + 0.02)
  } catch { /* Output may have been disconnected by the OS. */ }
}

// Only call this from a user gesture. Playback never creates a context.
export function unlockAudio() {
  try {
    if (!synth || synth.ctx.state === 'closed') {
      const Audio = window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Audio) return
      const ctx = new Audio()
      const bus = ctx.createDynamicsCompressor()
      bus.threshold.value = -14
      bus.knee.value = 8
      bus.ratio.value = 12
      bus.attack.value = 0.003
      bus.release.value = 0.15
      const master = ctx.createGain()
      master.gain.value = muted ? 0 : masterGain * volume
      bus.connect(master)
      master.connect(ctx.destination)
      synth = { ctx, bus, master, voices: new Set() }
    }
    // Safari can also enter "interrupted" after a phone call or tab change.
    if (synth.ctx.state !== 'running') void synth.ctx.resume().catch(() => {})
  } catch { /* Web Audio is optional. */ }
}

export function audioRunning() {
  return synth?.ctx.state === 'running'
}

export function playSfx(name: SfxName, options: SfxOptions = {}) {
  if (muted || !synth) return
  try {
    const { ctx, bus, voices } = synth
    if (ctx.state === 'closed') return
    const now = performance.now()
    if (ctx.state !== 'running') {
      // A mobile browser can defer resume() until a later gesture. Never stack
      // up old ticks/alerts on a frozen audio clock or replay them after mute.
      const revision = muteRevision
      void ctx.resume().then(() => {
        if (ctx.state === 'running' && muteRevision === revision && performance.now() - now < 250) {
          playSfx(name, options)
        }
      }).catch(() => {})
      return
    }
    if (name === 'menuMove') {
      if (now - lastMove < 60) return
      lastMove = now
    }
    // All offsets use the same audio clock, independent of UI timers.
    const start = ctx.currentTime + 0.006
    function tone(hz: number, offset: number, duration: number, wave: OscillatorType = 'square',
      peak = 0.23, glideTo?: number) {
      const at = start + offset
      const end = at + duration
      const voice = ctx.createOscillator()
      const envelope = ctx.createGain()
      voice.type = wave
      voice.frequency.setValueAtTime(hz, at)
      if (glideTo) voice.frequency.exponentialRampToValueAtTime(glideTo, end)
      const gain = envelope.gain
      gain.setValueAtTime(0, at)
      gain.linearRampToValueAtTime(peak, at + 0.004)
      gain.linearRampToValueAtTime(peak * 0.72, end - Math.min(0.04, duration * 0.38))
      gain.linearRampToValueAtTime(0, end)
      voice.connect(envelope)
      envelope.connect(bus)
      voice.onended = () => {
        voices.delete(voice)
        voice.disconnect()
        envelope.disconnect()
      }
      voice.start(at)
      voice.stop(end + 0.004)
      voices.add(voice)
    }
    function melody(notes: number[], beat: number, last: number, offset = 0) {
      notes.forEach((hz, i) => tone(hz, offset + i * beat, i === notes.length - 1 ? last : beat * 0.95))
    }

    switch (name) {
      case 'stonePlace': {
        tone(930, 0, 0.063, 'triangle', 0.36, 195)
        const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.016), ctx.sampleRate)
        const samples = noise.getChannelData(0)
        for (let i = 0; i < samples.length; i++) {
          const t = i / samples.length
          samples[i] = (Math.random() * 2 - 1) * Math.min(1, t * 12) * (1 - t) ** 2 * 0.1
        }
        const tap = ctx.createBufferSource()
        tap.buffer = noise
        tap.connect(bus)
        tap.onended = () => { voices.delete(tap); tap.disconnect() }
        voices.add(tap)
        tap.start(start)
        break
      }
      case 'menuMove':
        tone(660, 0, 0.035, 'square', 0.15)
        break
      case 'menuConfirm':
        melody([C5, G5], 0.075, 0.12)
        break
      case 'correct': {
        const semitones = Math.min(5, Math.max(0, Math.floor(options.streak || 1) - 1))
        melody([C5, E5, G5, C6].map(hz => hz * 2 ** (semitones / 12)), 0.064, 0.15)
        break
      }
      case 'wrong':
        for (const wave of ['sawtooth', 'triangle'] as const) {
          const gain = wave === 'triangle' ? 0.28 : 0.10
          tone(Eb4, 0, 0.112, wave, gain)
          tone(C4, 0.12, 0.175, wave, gain)
        }
        break
      case 'chestOpen':
        melody([C5, E5, D5, G5], 0.032, 0.055)
        break
      case 'chestGood':
        melody([G5, C6, E6], 0.076, 0.16, 0.07)
        tone(G6, 0.3, 0.13, 'triangle', 0.22)
        break
      case 'chestJackpot':
        melody([G5, C6, E6, G6, E6, G6], 0.083, 0.26, 0.06)
        tone(C4, 0.06, 0.22, 'triangle', 0.33)
        tone(G4, 0.30, 0.14, 'triangle', 0.33)
        tone(C5, 0.46, 0.3, 'triangle', 0.33)
        break
      case 'chestTrap':
        tone(G4, 0.05, 0.13, 'square', 0.18, Eb4)
        tone(Eb4, 0.19, 0.24, 'sawtooth', 0.19, 130.81)
        tone(C4, 0.19, 0.24, 'triangle', 0.26, 98)
        break
      case 'stealAlert':
        melody([A5, E5, A5, E5], 0.095, 0.13)
        break
      case 'countdownTick':
        tone(B5 * (options.seconds === 1 ? 2 ** (1 / 12) : 1), 0, 0.065, 'square', 0.16)
        break
      case 'levelUp':
        melody([C5, E5, G5, C6], 0.1, 0.18)
        tone(G5, 0.52, 0.22)
        tone(C6, 0.76, 0.43)
        tone(C4, 0, 0.46, 'triangle', 0.34)
        tone(G4, 0.52, 0.22, 'triangle', 0.34)
        tone(C4, 0.76, 0.43, 'triangle', 0.3)
        tone(E5, 0.76, 0.43, 'triangle', 0.19)
    }
  } catch { /* Audio failures must not interfere with a question or a submission. */ }
}
