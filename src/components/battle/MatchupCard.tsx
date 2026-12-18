import { memo } from 'react'
import { PixelAvatar } from '../pixel/PixelAvatars'
import { PixelBolt, PixelCrown } from '../pixel/PixelIcons'
import { displayMs, maskNameWithO, matchVerdict } from '../../lib/battle'
import type { BattlePhase, BattlePlayer, SpectatorMatch } from '../../lib/battleRoyaleApi'
import EnergyBar from './EnergyBar'

type Props = {
  duel: SpectatorMatch
  phase: BattlePhase
  max: number
  masked?: boolean
  personal?: boolean
  large?: boolean
}

const labels = { win: 'WIN', loss: '−1 ENERGY', bye: 'BYE', draw: 'DRAW', sudden_death: '서든데스' }

function Fighter({ player, max, side, duel, phase, masked }: Pick<Props, 'max' | 'duel' | 'phase' | 'masked'> & {
  player: BattlePlayer; side: 'p1' | 'p2'
}) {
  const ready = side === 'p1' ? duel.p1_submitted : duel.p2_submitted
  const ms = side === 'p1' ? duel.p1_elapsed_ms : duel.p2_elapsed_ms
  const verdict = matchVerdict(duel, side)
  return <div className="duelist" data-result={verdict}>
    <div className="duelist-sprite">
      <PixelAvatar avatarId={player.avatar_id} size={80} />
      {verdict === 'win' && <PixelCrown className="duelist-crown" size={24} />}
    </div>
    <strong className="duelist-name">{masked ? maskNameWithO(player.nickname) : player.nickname}</strong>
    <EnergyBar value={player.energy} max={max} hit={verdict === 'loss'} />
    {phase === 'question' && <span className="duel-lamp" data-ready={ready}>
      <i />{ready ? '응답 완료' : '대결 중'}
    </span>}
    {verdict && <div className="duel-result">
      <b>{labels[verdict]}</b><span>{displayMs(ms)}</span>
    </div>}
  </div>
}

export const MatchupCard = memo(function MatchupCard({ duel, phase, max, masked = true, personal, large }: Props) {
  return <article className="duel-card" data-large={large} data-stage={phase} aria-label={duel.is_bye ? '부전승' : '1대1 대진'}>
    <Fighter side="p1" player={duel.player1} duel={duel} phase={phase} masked={masked && !personal} max={max} />
    <div className="duel-center" aria-hidden="true">
      <svg className="duel-flash" viewBox="0 0 24 64" preserveAspectRatio="none" shapeRendering="crispEdges">
        <path fill="currentColor" d="M16 0h5v6h-3v7h-3v7h-3v6h9v5h-3v6h-3v7h-3v6H9v7H6v7H2v-9h3v-8h3v-8h3v-5H3v-6h3v-7h3v-7h3V7h4z" />
        <path fill="#fff" d="M17 0h2v6h-2v7h-3v7h-3v8h8v2h-4v6h-2v7h-2v6H8v7H5v8H4v-8h1v-7h2v-7h3v-8h3v-2H5v-3h3v-7h2v-7h3V8h4z" />
      </svg>
      <span>{duel.is_bye ? '★' : 'VS'}</span>
    </div>
    {duel.player2
      ? <Fighter side="p2" player={duel.player2} duel={duel} phase={phase} masked={masked} max={max} />
      : <div className="duelist duel-safe"><PixelBolt size={52} /><b>BYE</b><strong>안전 라운드</strong><small>정답 보너스 +50점</small></div>}
  </article>
})

export function MatchGrid({ duels, phase, max, masked = true, roundSize = duels.length }: {
  duels: SpectatorMatch[]; phase: BattlePhase; max: number; masked?: boolean; roundSize?: number
}) {
  if (!duels.length) return null
  const final = roundSize === 1 && !duels[0].is_bye
  return <section className="duel-board" aria-label="실시간 대진표">
    {final && <h2 className="showdown"><PixelBolt size={36} /> FINAL SHOWDOWN <PixelBolt size={36} /></h2>}
    <div className="duel-grid" data-final={final} data-size={duels.length > 6 ? 'crowd' : duels.length <= 3 ? 'few' : 'normal'}>
      {duels.map(duel => <MatchupCard key={duel.id} duel={duel} phase={phase} masked={masked} max={max} large={final} />)}
    </div>
  </section>
}
