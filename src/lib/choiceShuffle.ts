export type DisplayChoice = { text: string; originalIndex: number; displayIndex: number }

// FNV-1a over UTF-16 code units, followed by a local Mulberry32 generator.
// Rebuilding an attempt never depends on browser state or the device clock.
function seededRandom(seed: string) {
  let state = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193)
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let n = Math.imul(state ^ (state >>> 15), state | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

export function buildShuffledChoices(choices: readonly string[], seed: string, enabled: boolean): DisplayChoice[] {
  const items = choices.map((text, originalIndex) => ({ text, originalIndex }))
  if (enabled) {
    const random = seededRandom(seed)
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      const current = items[i]
      items[i] = items[j]
      items[j] = current
    }
  }
  return items.map((item, displayIndex) => ({ ...item, displayIndex }))
}
