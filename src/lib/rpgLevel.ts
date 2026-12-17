const thresholds = [0, 100, 240, 400, 600, 850, 1150, 1500, 1920, 2400] as const

export function levelStart(level: number): number {
  if (level <= thresholds.length) return thresholds[level - 1]
  // Each level past 10 costs 500, 550, 600, ... more XP.
  const n = level - thresholds.length
  return 2400 + n * (475 + 25 * n)
}

export function getRpgLevel(totalXp: number) {
  const currentXp = Number.isFinite(totalXp) ? Math.max(0, Math.floor(totalXp)) : 0
  let level = 1
  while (level < thresholds.length && currentXp >= levelStart(level + 1)) level++
  if (level === 10) {
    level += Math.floor((Math.sqrt(475 ** 2 + 100 * (currentXp - 2400)) - 475) / 50)
  }
  const levelStartXp = levelStart(level)
  const nextLevelXp = levelStart(level + 1)
  const rankTitle = level < 3 ? '견습 연구원' : level < 5 ? '시약 연금술사' : level < 8
    ? '플라즈마 탐험가' : level < 10 ? '양자 수호자' : '우주 대현자'
  return {
    level, rankTitle, currentXp, levelStartXp, nextLevelXp,
    progressPercent: 100 * (currentXp - levelStartXp) / (nextLevelXp - levelStartXp),
    remainingXp: nextLevelXp - currentXp,
  }
}
