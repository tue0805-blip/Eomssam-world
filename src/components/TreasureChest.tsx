import type { OpenChests, Reward } from '../lib/goldQuestApi'

const colors = [
  ['#a784ff', '#7147d8', '#482991'],
  ['#ff8a80', '#df494d', '#9b283b'],
  ['#44e2cd', '#12aab0', '#146579'],
]

function ChestArt({ index, open }: { index: number; open: boolean }) {
  const [light, base, dark] = colors[index]
  return (
    <svg viewBox="0 0 160 136" className="mx-auto w-full max-w-52" aria-hidden="true"
      fill="none" stroke="#211932" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
      <ellipse cx="80" cy="124" rx="62" ry="7" fill="#211932" opacity=".16" stroke="none" />
      <g className="treasure-lid">
        <path d="M14 73V56Q14 30 40 30H120Q146 30 146 56V73Z" fill={base} />
        <path d="M22 52Q25 36 42 36H118Q132 36 138 52Z" fill={light} stroke="none" />
        <path d="M58 42H92" stroke="#fff" opacity=".75" strokeWidth="5" />
        {[32, 110].map(x => <path key={x} transform={'translate(' + x + ' 0)'}
          d="M0 66V53Q0 36 9 30H24Q16 38 16 55V66Z" fill="#ffca36" />)}
        <path d="M12 61H148V75H12Z" fill="#ffcf36" />
      </g>
      {open && <g>
        <path d="M14 52Q80 26 146 52L141 76H19Z" fill="#5c354d" />
        {[33, 62, 97, 126].map(x => <circle key={x} cx={x} cy="66" r="14" fill="#ffb223" />)}
        <circle cx="80" cy="48" r="23" fill="#ffd344" />
        <circle cx="80" cy="48" r="16" stroke="#ed9424" />
        <path d="M80 36L84 44L92 48L84 52L80 60L76 52L68 48L76 44Z" fill="white" stroke="none" />
        <path d="M44 12L47 23L57 26L47 29L44 40L41 29L31 26L41 23Z" fill="#fff5ab" strokeWidth="2" />
        <path d="M125 24V38M118 31H132" stroke="#fff" strokeWidth="5" />
      </g>}
      <path d="M17 74H143L139 112Q139 121 129 121H31Q21 121 21 112Z" fill={base} />
      <path d="M22 103Q75 114 138 99L137 112Q137 119 129 119H31Q23 119 23 112Z" fill={dark} stroke="none" />
      <path d="M22 94H138" stroke={dark} />
      {[31, 113].map(x => <g key={x} transform={'translate(' + x + ' 0)'}>
        <rect x="0" y="73" width="16" height="49" rx="4" fill="#ffca36" />
        <circle cx="8" cy="108" r="2.3" fill="#633331" stroke="none" />
      </g>)}
      <path d="M13 69H147V81H13Z" fill="#ffdb54" />
      <path d="M63 64H97V86Q97 98 80 103Q63 98 63 86Z" fill="#ffb123" />
      <path d="M69 70H91V82Q91 92 80 96Q69 92 69 82Z" fill="#ffe369" stroke="none" />
      <circle cx="80" cy="79" r="4.5" fill="#211932" />
      <path d="M80 81V88" strokeWidth="6" />
    </svg>
  )
}

export function rewardName(reward: Reward) {
  if (reward.kind === 'gold') return '+' + reward.amount + 'G'
  return { triple: '골드 3배', swap: '바꾸기', steal: '뺏기' }[reward.kind]
}

export function Chests({ opened, disabled, select }: {
  opened?: OpenChests; disabled: boolean; select: (index: number) => void
}) {
  return (
    <div className="grid grid-cols-3 items-stretch gap-2 sm:gap-5">
      {colors.map((_, i) => {
        const selected = opened?.selected_index === i
        const content = <>
          <span className="text-sm font-bold sm:text-lg">{selected ? '내 선택' : (i + 1) + '번'}</span>
          <ChestArt index={i} open={!!opened} />
          <strong className="text-[clamp(.88rem,3.4vw,1.65rem)] leading-tight font-black">
            {opened ? rewardName(opened.chests[i]) : '열기'}
          </strong>
        </>
        return opened
          ? <div key={i} className={'treasure-card is-open ' + (selected ? 'is-chosen' : 'opacity-55')}>{content}</div>
          : <button key={i} className="treasure-card" type="button" disabled={disabled}
              aria-label={(i + 1) + '번 상자 열기'} onClick={() => select(i)}>{content}</button>
      })}
    </div>
  )
}
