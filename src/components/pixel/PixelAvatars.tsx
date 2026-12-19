export const AVATAR_CATALOG = [
  { id: 'alchemist', name: '시약 연금술사', concept: '시약 한 방울로 별빛을 만들어요.', unlockLevel: 1 },
  { id: 'astronaut', name: '우주비행사', concept: '은하를 건너 새 행성을 찾아요.', unlockLevel: 1 },
  { id: 'robot', name: '실험실 로봇', concept: '정밀 센서로 정답을 탐색해요.', unlockLevel: 1 },
  { id: 'slime', name: '에메랄드 슬라임', concept: '빛을 먹고 통통 튀어 올라요.', unlockLevel: 1 },
  { id: 'cat_scientist', name: '고양이 박사', concept: '현미경 너머의 세계를 연구해요.', unlockLevel: 1 },
  { id: 'dino_fossil', name: '공룡 화석', concept: '땅속 깊이 잠든 비밀을 깨워요.', unlockLevel: 1 },
  { id: 'tesla_mage', name: '번개 마법사', concept: '전류를 모아 번개를 부려요.', unlockLevel: 5 },
  { id: 'cosmic_dragon', name: '우주 드래곤', concept: '성운을 날개에 품고 날아요.', unlockLevel: 10 },
] as const

export type AvatarId = typeof AVATAR_CATALOG[number]['id']

const palette: Record<string, string> = {
  k: '#090b27', n: '#272153', v: '#493090', p: '#8951ee', l: '#d09aff',
  w: '#fffdff', i: '#b9f9ff', b: '#8b9bca', a: '#3166ad', c: '#39ddff',
  y: '#ffcf46', z: '#fff1ac', o: '#f48837', u: '#a7473e', r: '#ff7189',
  g: '#0e806f', t: '#0dc89b', m: '#44f9ac', h: '#c1ffbd', s: '#e9b977', d: '#996844',
}

// Each character is one pixel. Dots are transparent.
const sprites: Record<AvatarId, string[]> = {
  alchemist: [
    '......kkk.......',
    '.....kllpkk.....',
    '....klppppvkk...',
    '....kpppyvkk....',
    '...kpppzyvk..m..',
    '..kllpppppvk...h',
    '.kyyyzyyyyyyk.m.',
    'kkvvvvvvvvvvkk..',
    '..knncinncinkwk.',
    '..kvnccnnccnkwk.',
    '...kvnnnnnnkgmgk',
    '..klpyyzyypkmhmk',
    '..kpvvvyvvpkgtgk',
    '..kppvvvvpvvkkk.',
    '.kppvknnkvvppk..',
    '.kkkkkkkkkkkkk..',
  ],
  astronaut: [
    '.....kkkkkk.....',
    '...kkwwwwwbkk...',
    '..kwiiwwwwwwbk..',
    '.kwibbbbbbbbwbk.',
    '.kwbkkooyyokkik.',
    '.kwkoyzzzyookbk.',
    '.kwkoyyzzonukbk.',
    '.kwkuoonnnnukbk.',
    '.kiwknnnnnnkwbk.',
    '..kbwkkkkkkwbk..',
    '.kkkbbwwwwbbkkk.',
    '.kbwikcccckiwbk.',
    '.kbwbkwrrwkbwbk.',
    '..kkkwbbbbwkkk..',
    '....kwiikkiwk...',
    '....kkkkkkkkk...',
  ],
  robot: [
    '.......kk.......',
    '......kryk......',
    '.......kk.......',
    '...kkkkbbkkkk...',
    '..kiwwwwwwwwik..',
    '.kckbbbbbbbbkck.',
    '.kaknnnnnnnnkak.',
    '.kaknicnncinkak.',
    '.kaknicnncinkak.',
    '.kbknnccccnnkbk.',
    '..kiwbbbbbbwik..',
    '...kkkbbbbkkk...',
    '..kcbkwiirwkbck.',
    '..kibkbaaabkbik.',
    '...kkkbbkbbkkk..',
    '.....kkk.kkk....',
  ],
  slime: [
    '................',
    '.........kk.....',
    '...m....khmk....',
    '..mwm....kk.....',
    '...m..kkkkk.....',
    '....kkhmmmmtk...',
    '...khwimmmmmtk..',
    '..khwmmmmmmmmtk.',
    '..khmkkmmmmkkmk.',
    '.kmmmnkmmmnkmmgk',
    '.khmmkkmmmmkkmtk',
    '.kmrrmmkkkmmrrgk',
    '.kmtmmmmmmmmmttk',
    '.kgttttttttttggk',
    '..kkgggggggggkk.',
    '....kkkkkkkkk...',
  ],
  cat_scientist: [
    '..kk........kk..',
    '..kykk....kkyk..',
    '..korykkkkyrok..',
    '..korrwywwrrok..',
    '..koyyyyyyyyok..',
    '.kyyyowyywoyyyk.',
    '.kywwwwwwwwwwyk.',
    '.kkkkkkwwkkkkkk.',
    '.kkiinkwwkniikk.',
    '.kkiinkkkkniikk.',
    '.kykkkwwrwkkkyk.',
    '..kwwwnwnnwwwk..',
    '...kkwwwwwwkk...',
    '..kiwkcrrckwik..',
    '..kbwwkrrkwwbk..',
    '..kkkkkkkkkkkk..',
  ],
  dino_fossil: [
    '................',
    '.....kkkkkkkk...',
    '...kkzzzzzsssk..',
    '..kzwwzzzzzzssk.',
    '.kzwwwzzzzzzzzk.',
    '.kzwkkkkzzzznzk.',
    '.kzknnnnkzzzzsk.',
    '.ksknccnkzssssk.',
    '.kdsknnkzdkzkzk.',
    '..kdszzssk.k.k..',
    '..kzskkknnnnnk..',
    '..kszkzkzkzkzk..',
    '.kzzksssssssdk..',
    '.ksdkkkkkkkkk...',
    '.kzssdk.........',
    '.kkkkkk.........',
  ],
  tesla_mage: [
    '....c....y......',
    '...ci...yz...c..',
    '..ci...yzy..ci..',
    '..iclkkzykklic..',
    '...kllkzyllpk...',
    '..klppyzppppvk..',
    '.kpppcyyycpppvk.',
    '.kpppiczcipppvk.',
    '..kvnncycnnnvk..',
    'ykknnicnncinnkky',
    '.yknnncnncnnnky.',
    '.zykvnnnnnnvkyz.',
    '..yklpccicplky..',
    '..kppvkyykvppk..',
    '.kpvkpczzcpkvpk.',
    '.kkkkkkkkkkkkkk.',
  ],
  cosmic_dragon: [
    '.k............k.',
    '.kyk..l..l..kyk.',
    '.kzykkpllpkkyzk.',
    '..kypplllpppyk..',
    '.kkppppwpppppkk.',
    'klpvpllwlplppplk',
    'kpvvknpllpknvvpk',
    'klpvkicppcikvplk',
    '.kvvkncppcnkvvk.',
    '..kplvppppvlpk..',
    '.klkppknnkppklk.',
    '.kpkvccvvccvkpk.',
    '.kvkkpcwwcpkkvk.',
    '.kk.kpbiibpk.kk.',
    '...kpvbiibvpk...',
    '...kkkkkkkkkk...',
  ],
}

// Build one compound path per color once, even when a large roster reorders.
export function drawPixelSprite(rows: string[]) {
  const paths = new Map<string, string>()
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const key = row[x]
      if (key === '.') continue
      paths.set(key, (paths.get(key) ?? '') + 'M' + x + ' ' + y + 'h1v1h-1z')
    }
  })
  return [...paths].map(([key, d]) => <path key={key} d={d} fill={palette[key]} />)
}

const artwork = new Map(AVATAR_CATALOG.map(({ id }) => [id, drawPixelSprite(sprites[id])]))

export function PixelAvatar({ avatarId = 'alchemist', size = 32, className = '' }: {
  avatarId?: AvatarId; size?: number | string; className?: string
}) {
  return (
    <svg aria-hidden="true" className={'pixel-art ' + className} data-avatar={avatarId}
      width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" style={{ imageRendering: 'pixelated' }}>
      {artwork.get(avatarId) ?? artwork.get('alchemist')}
    </svg>
  )
}
