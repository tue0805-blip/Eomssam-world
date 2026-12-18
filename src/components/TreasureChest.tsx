import type { OpenChests, Reward } from '../lib/goldQuestApi'
import { PixelChestClosed, PixelChestOpen } from './pixel/PixelIcons'

export function rewardName(reward: Reward) {
  if (reward.kind === 'gold') return '+' + reward.amount + 'G'
  return { triple: '골드 3배', swap: '바꾸기', steal: '뺏기', steal_10: '10% 뺏기', steal_25: '25% 뺏기' }[reward.kind]
}

export function Chests({ opened, disabled, select }: {
  opened?: OpenChests; disabled: boolean; select: (index: number) => void
}) {
  return (
    <div className="grid grid-cols-3 items-stretch gap-2 sm:gap-5">
      {[0, 1, 2].map(i => {
        const selected = opened?.selected_index === i
        const content = <>
          <span className="text-sm font-bold sm:text-lg">{selected ? '내 선택' : (i + 1) + '번'}</span>
          {opened ? <PixelChestOpen /> : <PixelChestClosed />}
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
