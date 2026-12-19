import assert from 'node:assert/strict'
import test from 'node:test'
import { chestRewardSfx, clampVolume } from '../src/lib/retroSfx.ts'

// Record the oscillator graph and automation without an audio device.
function parameter() {
  return {
    events: [],
    setValueAtTime(value, time) { this.events.push([value, time]) },
    linearRampToValueAtTime(value, time) { this.events.push([value, time]) },
    exponentialRampToValueAtTime(value, time) { this.events.push([value, time]) },
    setTargetAtTime(value) { this.value = value },
    cancelScheduledValues() {},
  }
}
class Node {
  connect(to) { this.output = to }
  disconnect() {}
}
class Audio {
  currentTime = 1
  state = 'suspended'
  destination = new Node()
  voices = []
  async resume() { this.state = 'running' }
  createDynamicsCompressor() {
    return Object.assign(new Node(), { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} })
  }
  createGain() { return Object.assign(new Node(), { gain: parameter() }) }
  createOscillator() {
    const voice = Object.assign(new Node(), {
      frequency: parameter(),
      start(time) { this.startAt = time },
      stop(time) { this.stopAt = time },
    })
    this.voices.push(voice)
    return voice
  }
}

async function setup(t) {
  const instances = []
  globalThis.window = { webkitAudioContext: class extends Audio {
    constructor() { super(); instances.push(this) }
  } }
  t.after(() => { delete globalThis.window })
  // Isolate the module's per-page AudioContext between tests.
  const engine = await import('../src/lib/retroSfx.ts?' + encodeURIComponent(t.name))
  return { ...engine, instances }
}

test('unlock is lazy, reuses the WebKit context and resumes interrupted audio', async t => {
  const { playSfx, unlockAudio, instances, setSfxOutput } = await setup(t)
  setSfxOutput(false, 0.7)
  playSfx('menuMove')
  assert.equal(instances.length, 0)
  unlockAudio()
  const [ctx] = instances
  assert.equal(ctx.state, 'running')
  ctx.state = 'interrupted'
  unlockAudio()
  assert.equal(ctx.state, 'running')
  assert.equal(instances.length, 1)
  ctx.state = 'suspended'
  playSfx('levelUp')
  await Promise.resolve()
  assert.equal(ctx.state, 'running')
  const bus = ctx.voices[0].output.output
  assert.ok(bus.ratio.value > 1)
  assert.equal(bus.output.output, ctx.destination)
  assert.equal(bus.output.gain.value, 0.22 * 0.7)
  const count = ctx.voices.length
  setSfxOutput(true, 0.7)
  assert.equal(bus.output.gain.value, 0)
  assert.ok(ctx.voices.every(voice => voice.stopAt <= ctx.currentTime + 0.02))
  playSfx('menuConfirm')
  assert.equal(ctx.voices.length, count)
  setSfxOutput(false, 4)
  assert.equal(bus.output.gain.value, 0.22)
  assert.equal(clampVolume(0), 0.1)
  assert.equal(clampVolume(NaN), 0.7)
})

test('stone placement mixes a short falling triangle and a quiet noise transient', async t => {
  const { playSfx, unlockAudio, instances } = await setup(t)
  unlockAudio()
  const [ctx] = instances
  ctx.sampleRate = 48000
  const tap = Object.assign(new Node(), { start(at) { this.startAt = at } })
  ctx.createBufferSource = () => tap
  ctx.createBuffer = (_, size) => {
    const samples = new Float32Array(size)
    return { getChannelData: () => samples }
  }
  playSfx('stonePlace')
  const tone = ctx.voices[0]
  assert.equal(tone.type, 'triangle')
  assert.ok(tone.frequency.events[0][0] > tone.frequency.events[1][0])
  assert.equal(tap.startAt, tone.startAt)
  assert.equal(tap.output, tone.output.output)
  const samples = tap.buffer.getChannelData(0)
  assert.ok(samples.length <= ctx.sampleRate * 0.02)
  assert.ok(samples.every(v => Math.abs(v) <= 0.1))
  assert.ok(samples.some(v => v !== 0))
})

test('melodic presets ramp from and back to silence and schedule a finite stop', async t => {
  const { playSfx, unlockAudio, instances } = await setup(t)
  unlockAudio()
  const [ctx] = instances
  for (const name of ['menuMove', 'menuConfirm', 'correct', 'wrong', 'chestOpen', 'chestGood',
    'chestJackpot', 'chestTrap', 'stealAlert', 'countdownTick', 'levelUp']) {
    const start = ctx.voices.length
    playSfx(name)
    const notes = ctx.voices.slice(start)
    assert.ok(notes.length > 0, name)
    for (const voice of notes) {
      const envelope = voice.output.gain.events
      assert.deepEqual(envelope[0], [0, voice.startAt])
      assert.equal(envelope.at(-1)[0], 0)
      assert.ok(envelope[1][0] > 0)
      assert.ok(envelope.every(([, time], i) => !i || time > envelope[i - 1][1]))
      assert.ok(voice.stopAt >= envelope.at(-1)[1] && voice.stopAt <= ctx.currentTime + 1.3)
    }
    if (name === 'wrong') assert.deepEqual(new Set(notes.map(v => v.type)), new Set(['triangle', 'sawtooth']))
    if (name === 'levelUp') assert.ok(notes.some(v => v.type === 'triangle'))
  }
})

test('60 ms menu throttle, streak cap and higher final countdown tick', async t => {
  const { playSfx, unlockAudio, instances } = await setup(t)
  unlockAudio()
  const [ctx] = instances
  let now = 100
  t.mock.method(performance, 'now', () => now)
  playSfx('menuMove')
  now += 59
  playSfx('menuMove')
  assert.equal(ctx.voices.length, 1)
  now++
  playSfx('menuMove')
  assert.equal(ctx.voices.length, 2)
  function pitch(name, options) {
    const index = ctx.voices.length
    playSfx(name, options)
    return ctx.voices[index].frequency.events[0][0]
  }
  const first = pitch('correct', { streak: 1 })
  assert.equal(pitch('correct', { streak: 2 }), first * 2 ** (1 / 12))
  assert.equal(pitch('correct', { streak: 99 }), first * 2 ** (5 / 12))
  assert.equal(pitch('countdownTick', { seconds: 1 }), pitch('countdownTick', { seconds: 2 }) * 2 ** (1 / 12))
})

test('a late resume or an intervening mute never releases a backlog of sounds', async t => {
  const { unlockAudio, playSfx, instances, setSfxOutput } = await setup(t)
  unlockAudio()
  const [ctx] = instances
  let now = 0
  t.mock.method(performance, 'now', () => now)
  ctx.state = 'suspended'
  playSfx('countdownTick')
  now += 500
  await Promise.resolve()
  ctx.state = 'suspended'
  playSfx('correct')
  setSfxOutput(true, 1)
  setSfxOutput(false, 1)
  await Promise.resolve()
  assert.equal(ctx.voices.length, 0)
})

test('unsupported browsers, blocked audio and failed oscillators do not throw', async t => {
  const { unlockAudio, playSfx, instances } = await setup(t)
  const ctor = window.webkitAudioContext
  delete window.webkitAudioContext
  unlockAudio()
  window.AudioContext = class { constructor() { throw new Error('unavailable') } }
  unlockAudio()
  assert.equal(instances.length, 0)
  window.AudioContext = ctor
  unlockAudio()
  instances[0].createOscillator = () => { throw new Error('device removed') }
  playSfx('correct')
  instances[0].state = 'suspended'
  instances[0].resume = async () => { throw new Error('not allowed') }
  unlockAudio()
  playSfx('wrong')
})

test('chest sounds use the chosen reward and actual award', () => {
  assert.equal(chestRewardSfx('steal_30', 0), 'chestJackpot')
  for (const kind of ['steal', 'steal_10', 'steal_20', 'steal_25', 'swap']) assert.equal(chestRewardSfx(kind, 0), 'chestGood')
  for (const kind of ['double', 'triple']) assert.equal(chestRewardSfx(kind), 'chestJackpot')
  for (const kind of ['nothing', 'lose_25', 'trap']) assert.equal(chestRewardSfx(kind), 'chestTrap')
  assert.equal(chestRewardSfx('gold', 150), 'chestGood')
  assert.equal(chestRewardSfx('gold', 0), 'chestTrap')
  assert.equal(chestRewardSfx('gold', -25), 'chestTrap')
})
