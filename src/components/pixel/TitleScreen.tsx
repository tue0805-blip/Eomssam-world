import { PixelAtom, PixelFlask, PixelHeart, PixelPlanet } from './PixelIcons'
import { PixelLandscape } from './PixelLandscape'
import './TitleScreen.css'

// Nine-pixel capitals with a shared baseline. Stacking the same outlines keeps
// the lettering and its deep arcade shadow aligned at every viewport size.
const letters = {
  E: 'M0 0H7V2H2V3H6V5H2V7H7V9H0Z',
  O: 'M1 0H6V1H7V8H6V9H1V8H0V1H1ZM2 2V7H5V2Z',
  M: 'M0 0H3V1H4V3H5V1H6V0H9V9H7V3H6V5H5V6H4V5H3V3H2V9H0Z',
  S: 'M1 0H7V2H2V3H6V4H7V8H6V9H0V7H5V5H1V4H0V1H1Z',
  A: 'M2 0H5V1H6V2H7V9H5V6H2V9H0V2H1V1H2ZM2 3V4H5V3H4V2H3V3Z',
  '-': 'M0 4H5V6H0Z',
  W: 'M0 0H2V6H3V4H4V3H5V4H6V6H7V0H9V8H8V9H6V8H5V7H4V8H3V9H1V8H0Z',
  R: 'M0 0H6V1H7V5H5V6H6V7H7V9H5V8H4V7H3V6H2V9H0ZM2 2V4H5V2Z',
  L: 'M0 0H2V7H7V9H0Z',
  D: 'M0 0H5V1H6V2H7V7H6V8H5V9H0ZM2 2V7H4V6H5V3H4V2Z',
}

function Word({ word, start }: { word: string; start: number }) {
  let x = start
  return [...word].map((char, i) => {
    const offset = x
    x += char === 'W' || char === 'M' ? 10 : char === '-' ? 6 : 8
    return <path key={i} transform={'translate(' + offset + ' 1)'} d={letters[char as keyof typeof letters]} />
  })
}

function Logo() {
  return <svg className="title-logo pixel-art" viewBox="0 0 111 14" aria-hidden="true" shapeRendering="crispEdges">
    <defs>
      <linearGradient id="ice" x2="0" y2="1">
        <stop stopColor="#fff"/><stop offset=".43" stopColor="#fff"/>
        <stop offset=".44" stopColor="#d3fcff"/><stop offset=".77" stopColor="#b7eaff"/>
        <stop offset=".78" stopColor="#85d2ff"/>
      </linearGradient>
      <linearGradient id="honey" x2="0" y2="1">
        <stop stopColor="#fff9ae"/><stop offset=".12" stopColor="#ffe770"/>
        <stop offset=".44" stopColor="#ffdf65"/><stop offset=".45" stopColor="#ffcb43"/>
        <stop offset=".78" stopColor="#ffbf39"/><stop offset=".79" stopColor="#ff993d"/>
      </linearGradient>
      <g id="eomssam"><Word word="EOMSSAM" start={2}/></g>
      <g id="world"><Word word="-WORLD" start={62}/></g>
      <g id="both"><use href="#eomssam"/><use href="#world"/></g>
    </defs>
    <g fillRule="evenodd">
      <use href="#both" y="2.5" fill="#060a21" stroke="#060a21" strokeWidth="2"/>
      <use href="#both" y="1.75" fill="#44268c" stroke="#0a1035" strokeWidth="1.6" paintOrder="stroke"/>
      <use href="#both" y="1" fill="#5275de"/>
      <use href="#world" y="1" fill="#ca4a59"/>
      <use href="#eomssam" fill="url(#ice)"/>
      <use href="#world" fill="url(#honey)"/>
    </g>
  </svg>
}

export function TitleScreen() {
  return <>
    <div aria-hidden="true" className="title-scene">
      <div className="starlight" />
      <div className="meteor" /><div className="meteor distant" />
      <PixelPlanet className="sky-planet" />
      <PixelAtom className="sky-atom" />
      <PixelFlask className="sky-flask" />
      <PixelLandscape />
    </div>
    <div className="title-lockup">
      <p className="title-kicker">SCIENCE PIXEL ARENA</p>
      <h1><span className="sr-only">EOMSSAM-WORLD</span><Logo /></h1>
      <p className="press-start">PRESS START TO EXPLORE</p>
    </div>
  </>
}

export function Credits() {
  return <footer className="credits">
    <PixelHeart size={14} />© EOMSSAM-WORLD · SCIENCE RPG PLATFORM<PixelHeart size={14} />
  </footer>
}
