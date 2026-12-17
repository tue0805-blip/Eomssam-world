import { memo } from 'react'

// Each skyline is a single stair-stepped path. The small deviations make
// the horizon irregular without redrawing hundreds of tiles on each keypress.
function ridge(y: number, phase: number) {
  let d = 'M0 144'
  for (let x = 0; x < 480; x += 2) {
    const v = x * .07 + phase
    const height = Math.sin(v) * 9 + Math.sin(v * 2.1) * 4 + Math.cos(v * 5) * 2 + Math.sin(x * 9)
    d += 'V' + Math.floor(y + height) + 'h2'
  }
  return d + 'V144Z'
}

function Horizon() {
  return <svg className="horizon" viewBox="0 0 480 144" preserveAspectRatio="none" shapeRendering="crispEdges">
    <defs>
      <linearGradient id="water" x2="0" y2="1">
        <stop stopColor="#785deb"/><stop offset=".2" stopColor="#4547b0"/>
        <stop offset=".55" stopColor="#222c73"/><stop offset="1" stopColor="#0a1030"/>
      </linearGradient>
      <g id="cloud">
        <path fill="#ac83fa" d="M0 23h12v-2h6v-2h9v-3h3v-3h9v2h4V9h3V5h5V2h11v2h5v4h4v8h6v-3h9v2h5v3h5v3h11v2z"/>
        <path fill="#695cdb" d="M8 23h13v-2h11v-3h8v2h7v-6h3v-3h7V9h5v2h5v4h5v4h6v-2h6v2h6v3h8v1z"/>
        <path fill="#c88ff9" d="M46 5h5V2h11v2h5v2H55v2h-9zm-16 8h9v1h-9zm64 14h15v1H94zm-83-1h21v1H11z"/>
      </g>
    </defs>
    <g opacity=".45">
      <use href="#cloud" x="-12" y="5"/><use href="#cloud" x="86" y="28"/>
      <use href="#cloud" x="279" y="21"/><use href="#cloud" x="388" y="0"/>
      <use href="#cloud" transform="translate(178 21) scale(-.6 .6)"/>
      <use href="#cloud" transform="translate(404 13) scale(-.5 .5)"/>
    </g>
    <path d={ridge(60, 2)} fill="#5645a8" />
    <path d={ridge(74, 7)} fill="#383385"/>
    <path d={ridge(85, 5)} fill="#222563"/>
    <path d={ridge(94, 3)} fill="#181e52"/>
    <path d="M0 98h480v46H0z" fill="url(#water)"/>
    {[0,1,2].map(k => <path key={k} fill={['#a889ff','#f4adff','#0d1a53'][k]} opacity=".4"
      d={Array.from({ length: 52 }, (_, j) => {
        const i = j * 3 + k
        return 'M' + (i * 137 % 479) + ' ' + (98 + i * 13 % 39 + Math.floor(i/13) % 9) + 'h' + (3 + i * 3 % 17) + 'v1H' + (i * 137 % 479) + 'z'
      }).join('')}/>)}
    <path d="M0 99h128v3h28v3h22v2h-20v2h-10v4h-19v4h-16v6H0zm480 0h-149v3h-21v2h-18v2h15v2h22v3h-14v1h25v4h21v5h119z" fill="#151c51"/>
  </svg>
}

function Pine({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return <g transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'}>
    <path fill="#0c1336" d="M0 0h2v4h2v4h2v3H4v2h2v2h2v3H6v2h2v2h2v3H3v5h-4v-5h-7v-3h2v-2h2v-2h-2v-3h2v-2h2v-2h-2V8h2V4h2z"/>
    <path fill="#194671" d="M0 2h1v6h2v2h-2v2h2v3h2v2h-4v2h2v2h3v2H-6v-1h2v-2h2v-3h-2v-2h2v-2h2V9h-2V7h2z"/>
    <path fill="#177883" d="M0 5h1v3h-1V7h-1V6h1zm-2 9h2v1h-2v2h-2v-1h1v-1h1zm-2 7h2v-1h1v2h-2v1h-3v-1h2z"/>
  </g>
}

function Crystal({ x, y, violet = false }: { x: number; y: number; violet?: boolean }) {
  const [light, face, shade] = violet ? ['#f7b5ff','#b862fc','#6233bb'] : ['#aaffff','#21f0e3','#007999']
  return <g transform={'translate(' + x + ' ' + y + ')'}>
    <path fill={shade} d="M0 0h2v2h2v2h1v11h2V9h2V7h3v8h-2v2H8v2H-3v-2h-2v-2h-2V8h3v2h2V4h1V2h1z"/>
    <path fill={face} d="M0 2h1V1h1v3h1v12H0zM-6 9h2v3h2v4h-2v-2h-2zm14 2h2V9h1v4H9v2H7z"/>
    <path fill={light} d="M0 2h1V0h1v3H1v9h-2V4h1zm-7 6h2v3h-2zm16 0h2v2H9z"/>
  </g>
}

function Ledge() {
  return <>
    <path fill="#0a0e29" d="M0 66h71v-2h17v1h13v2h6v2h6v7h-3v4h-4v6h-5v8h-4v5h-7v8h-6v4h-6v9h-5v6h-6v4H0z"/>
    <path fill="#272453" d="M0 71h108v6h-5v7h-5v7h-4v3h-4V81h-3v15h-3v6h-3v4h-5V91h-3v23h-4v3h-3v-10h-5v16h-4V98h-4v4h-6v16h-5V90h-6v18h-4v5h-4V96h-4v15h-3v8h-7V98H9v12H0z"/>
    <path fill="#413476" d="M0 72h9v11H4v3H0zm16 1h5v9h-3v10h-2zm13 2h6v10h-3v-4h-3zm11-2h8v8h-3v10h-3v-9h-2zm13 1h6v11h-4v6h-2zm16 1h8v6h-4v8h-2v-9h-2zm18-2h9v5h-5v2h-4zm11-1h10v5h-5v5h-2v4h-2z"/>
    <path fill="#0b1331" d="M0 65h9v-2h14v1h23v-2h10v2h18v-1h17v2h14v2h6v4H99v3H85v-2h-6v5H66v-2h-5v-2H51v3H40v-3H25v2H11v-2H0z"/>
    <path fill="#126073" d="M0 65h23v1h14v-1h25v1h14v-1h15v2h14v1h6v3h-6v-1h-7v3h-7v2h-4v-3h-7v3h-5v4h-3v-4h-4v-2h-7v-1h-7v2h-9v4h-2v-4h-4v-3H29v3H17v-3h-7v2H0z"/>
    <path fill="#13ab87" d="M0 65h24v1h13v-1h25v1h14v-1h15v2h14v1h5v2h-8v-1h-7v2h-7v-2h-8v2h-5v2h-3v-3h-8v-2h-9v2H44v2h-4v-3H29v1H18v-2H9v2H0z"/>
    <path fill="#58e5a6" d="M0 65h24v1h13v-1h25v1h14v-1h15v2h14v1H87v-1H70v1h-8v-1H43v1H32v-1H12v-1H0z"/>
    <path fill="#2cd79a" d="M107 69v7h-2v8h-1v-8h1v-7zM80 70v12h-2v-8h1v-4zm-54 2v9h-1v-6h-1v-3zM95 72v8h-1v-6h-1v-2z"/>
    <path fill="#147279" d="M107 77h2v2h-2zm-4 6h2v2h-2zm-26-4h2v2h-2zM24 82h2v3h-2zM71 78h3v2h-3v4h-1v-3h-2v-2h3z"/>
    <path fill="#ffe598" d="M25 62h1v2h-1zm30 2h2v1h-2zm21-3h2v2h-2zm8 2h1v1h-1zm14 1h2v2h-2zM14 66h3v1h-3z"/>
    <path fill="#70dccc" d="M10 63h1v3h-1zm18 1h2v1h-2zm44-1h1v2h-1zm29-2h1v3h-1zm-4 4h1v1h-1z"/>
  </>
}

function Observatory() {
  return <svg className="outcrop west" viewBox="0 0 120 130" shapeRendering="crispEdges">
    <Pine x={3} y={12} scale={2}/><Pine x={20} y={23} scale={1.5}/><Pine x={76} y={41}/>
    <g stroke="#0c1334" strokeWidth="2" paintOrder="stroke">
      <path fill="#5e63b2" d="M18 41h58v20h4v4H14v-4h4z"/>
      <path fill="#6e82ce" d="M21 40v-9h2v-6h3v-4h4v-4h6v-2h6v-1h10v1h6v2h6v4h4v4h3v6h2v9z"/>
      <path fill="#6172bb" d="M14 35h66v5H14z"/>
    </g>
    <path fill="#d1ebff" d="M25 35v-8h2v-5h4v-3h5v-2h6v-2h9v2h-5v2h-5v4h-3v4h-2v8z"/>
    <path fill="#9ebaff" d="M36 35v-8h2v-4h3v-4h5v-2h6v2h3v4h3v4h2v8z"/>
    <path fill="#677ed0" d="M40 34v-7h2v-5h3v-3h2v4h-2v4h-2v7z"/>
    <path fill="#383974" d="M54 17h4v3h4v4h4v6h5v5H58v-8h-2v-4h-2zM20 42h55v4H20z"/>
    <path fill="#192750" d="M45 33V23h2v-4h3v-3h4v2h4v4h3v5h3v7z"/>
    <path fill="#dbeaff" d="M15 35h52v1H15zm7 10h4v15h-4zm17 0h3v15h-3zm17 0h3v15h-3z"/>
    <path fill="#262b63" d="M15 38h64v2H15zm4 21h56v3H19zm8-13h11v10H27zm17 1h11v18H44zm16-1h11v10H60z"/>
    <path fill="#ffd061" d="M28 47h4v7h-4zm5 0h3v7h-3zm28 0h4v7h-4zm5 0h3v7h-3z"/>
    <path fill="#fffabe" d="M28 47h4v4h-4zm5 0h3v4h-3zm28 0h4v4h-4zm5 0h3v4h-3z"/>
    <path fill="#40eaff" d="M46 49h7v3h-7zm0 5h2v7h-2zm5 0h2v7h-2zM17 37h4v1h-4zm8 0h2v1h-2zm39 0h10v1H64z"/>
    <path fill="#0a1435" d="M48 24h4v-3h5v-3h5v-3h4v-3h5V9h4V6h6v2h3v5h3v6h-3v3h-4v3h-6v2h-5v2h-5v3h-6v2h-6v-3h-4z"/>
    <path fill="#6b74ce" d="M50 25h4v-3h4v-2h5v-3h5v-3h4v-3h5v5h2v4h-4v3h-5v3h-6v2h-5v3h-5v-3h-4z"/>
    <path fill="#e4f5ff" d="M49 25h4v-3h5v-3h5v-2h4v-3h4v-3h5v4h-4v3h-5v2h-4v3h-5v3h-5v2h-4z"/>
    <path fill="#222756" d="M60 18h3v3h2v3h2v5h-3v-4h-2v-3h-2zm11-7h4v4h2v4h2v5h-4v-5h-2v-4h-2z"/>
    <path fill="#37cdec" d="M76 8h4v2h3v4h2v4h-5v-3h-2v-3h-2z"/>
    <path fill="#e2ffff" d="M76 8h4v3h-4zm4 3h2v3h-2z"/>
    <Pine x={13} y={36}/><Crystal x={9} y={48} violet/>
    <Crystal x={88} y={48}/><Ledge/>
  </svg>
}

function LaunchPad() {
  return <svg className="outcrop east" viewBox="0 0 120 130" shapeRendering="crispEdges">
    <Pine x={115} y={6} scale={2.2}/><Pine x={100} y={24} scale={1.5}/>
    <Pine x={81} y={30} scale={1.3}/><Pine x={39} y={43} scale={.8}/>
    <path fill="#0d1432" d="M37 62h47v4H37zm11-20h4V23h2v-6h2v-5h2V8h2V5h3v3h2v4h2v5h2v6h2v19h3v3h3v4h2v12h-5v-4h-8v5h-9v-5h-8v4h-5V48h2v-4h2z"/>
    <path fill="#c0cbff" d="M53 22h16v29H53z"/>
    <path fill="#effaff" d="M55 22h8v27h-8z"/>
    <path fill="#818bcd" d="M66 22h4v28h-4zm-13 25h15v3H53z"/>
    <path fill="#f55265" d="M53 24h17v-2h-2v-5h-2v-4h-2V9h-2V7h-1v2h-2v4h-2v4h-2v5h-2zM49 43h3v12h-3v2h-2v3h-2V49h2v-3h2zm22 0h2v3h3v4h2v10h-3v-4h-4zM53 50h17v3H53z"/>
    <path fill="#ff9f8b" d="M58 16h2v-4h2v5h-2v4h-3v-3h1zM46 50h2v-3h2v5h-2v3h-2z"/>
    <path fill="#162650" d="M58 28h7v2h2v6h-2v2h-7v-2h-2v-6h2zM54 54h15v2H54z"/>
    <path fill="#28c4f3" d="M59 30h5v1h1v4h-2v1h-4v-1h-1v-4h1z"/>
    <path fill="#b5ffff" d="M59 30h4v2h-3v2h-2v-3h1z"/>
    <path fill="#5a659d" d="M56 56h11v2H56zm-17 7h43v2H39z"/>
    <path fill="#ffca6e" d="M59 58h5v3h-5zm-17 5h4v1h-4zm36 0h2v1h-2z"/>
    <Pine x={93} y={31} scale={1.2}/><Crystal x={110} y={48}/><Crystal x={27} y={48} violet />
    <g transform="translate(120 0) scale(-1 1)"><Ledge/></g>
  </svg>
}

export const PixelLandscape = memo(function PixelLandscape() {
  return <><Horizon /><Observatory /><LaunchPad /></>
})
