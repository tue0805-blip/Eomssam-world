import { drawPixelSprite } from '../pixel/PixelAvatars'

const monsters = [
  {
    name: '플라즈마 슬라임',
    art: drawPixelSprite([
      '.........c......',
      '....m...cc...i..',
      '...mm..cci..i...',
      '...cmkkiikk.....',
      '....kiimmcmkk...',
      '...kiwimmmmtk...',
      '..kiwmmmmmmmtk..',
      '..kimkmmmkmmtk..',
      '.kimkkkmkkkmtgk.',
      '.kmtiwkmkiwmtgk.',
      '.kmtkkkmkkkmtgk.',
      'kmmmcmmmmmcmmttk',
      'kimmmkwkwkmmmtgk',
      '.kttmmmmmmtttgk.',
      '..kggttttttggk..',
      '...kkkkkkkkkk...',
    ]),
  },
  {
    name: '폭주 로봇',
    art: drawPixelSprite([
      '...yy......yy...',
      '..kyok....kyok..',
      '...kkk....kkk...',
      '..kbbbbbbbbbbk..',
      '.kbiiiiiiiiibbk.',
      '.kibbbbbbbbbbak.',
      'okbkkkkkkkkkkako',
      'okbkrwokkorwkako',
      '.kakorryyrrokak.',
      '.kbbkkkkkkkkbak.',
      'kkkaabbbbbbaakkk',
      'kiakbyooooybkaik',
      'kbakakyyyykakabk',
      '.kkkbbkaakbbkkk.',
      '...kbbk..kbbk...',
      '..kkkkk..kkkkk..',
    ]),
  },
  {
    name: '다크 아톰',
    art: drawPixelSprite([
      '................',
      '..cc........yy..',
      '.cwwcc....yywzy.',
      '.c...lckkyl..oy.',
      '.c..kklwwlkk..y.',
      '..cklpppppplky..',
      '..kppvppppvppk..',
      '..kplkkppkklpk..',
      '..kvkiwkkwikvk..',
      '..kvvkkkkkkvvk..',
      '..ykvvvrrvvvkc..',
      '.y..kkvvvvkk..c.',
      '.yo..lykkcl...c.',
      '.yzwyy....ccwwc.',
      '..yy........cc..',
      '................',
    ]),
  },
]

export const waveMonster = (wave: number) => monsters[(wave - 1) % monsters.length]

export function PixelMonster({ wave, size = 64 }: { wave: number; size?: number }) {
  return <svg aria-hidden="true" className="pixel-art solo-monster" width={size} height={size}
    viewBox="0 0 16 16" shapeRendering="crispEdges">
    {waveMonster(wave).art}
  </svg>
}
