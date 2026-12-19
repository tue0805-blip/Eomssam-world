import type { ReactNode } from 'react'

type IconProps = { size?: number | string; className?: string }

function Sprite({ size = 24, className = '', children, grid = 24 }: IconProps & {
  children: ReactNode; grid?: 16 | 24
}) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox={'0 0 ' + grid + ' ' + grid}
      className={'pixel-art ' + className} shapeRendering="crispEdges">
      {children}
    </svg>
  )
}

export function PixelFlask(props: IconProps) {
  return <Sprite {...props}>
    <g className="bubbles" fill="#70ffe0">
      <path d="M13 0h2v2h-2zM9 2h1v1H9zM6 0h1v1H6zM17 7h2v2h-2z"/>
    </g>
    <path fill="#08132e" d="M7 3h10v4h-1v3h1v2h2v2h1v2h2v6h-2v1H4v-1H2v-6h2v-2h1v-2h2v-2h1V7H7z"/>
    <path fill="#d9faff" d="M8 4h8v2H8zm1 3h6v4h1v2h2v2h1v2h2v4h-2v1H5v-1H3v-4h2v-2h1v-2h2v-2h1z"/>
    <path fill="#748dda" d="M14 5h2v1h-2zM10 7h4v4h1v2h2v2h1v2h2v3h-2v1H6v-1H4v-3h2v-2h1v-2h2v-2h1z"/>
    <path fill="#2b437d" d="M11 7h2v5h1v1h2v4H8v-3h2v-2h1z"/>
    <path fill="#0e9d9c" d="M8 14h5v-1h3v1h1v1h1v2h2v3h-2v1H6v-1H4v-3h2v-2h2z"/>
    <path fill="#28ed9d" d="M8 14h5v-1h3v2h1v3h-2v1h-2v1H6v-1H4v-2h2v-2h2z"/>
    <path fill="#b7ffcc" d="M6 16h2v2H6zm3-2h3v1H9zm4 3h1v1h-1zm1-4h2v1h-2zM11 10h1v1h-1z"/>
  </Sprite>
}

export function PixelAtom(props: IconProps) {
  return <Sprite {...props}>
    <g className="atom-orbits" fill="#65dcff">
      <path fillRule="evenodd" d="M1 4h7v1h3v2h3v2h2v2h3v2h2v2h1v2h1v3h-1v1h-5v-1h-3v-1h-2v-1h-2v-2H8v-1H6v-2H4v-2H2V9H1zm2 2v3h1v2h2v1h1v1h2v2h2v1h2v1h2v1h3v1h3v-2h-1v-2h-2v-2h-2v-1h-1v-1h-2V9h-2V8H9V7H7V6z"/>
      <path fill="#47a5ff" transform="translate(24 0) scale(-1 1)" fillRule="evenodd" d="M1 4h7v1h3v2h3v2h2v2h3v2h2v2h1v2h1v3h-1v1h-5v-1h-3v-1h-2v-1h-2v-2H8v-1H6v-2H4v-2H2V9H1zm2 2v3h1v2h2v1h1v1h2v2h2v1h2v1h2v1h3v1h3v-2h-1v-2h-2v-2h-2v-1h-1v-1h-2V9h-2V8H9V7H7V6z"/>
      <path fill="#a1ebff" fillRule="evenodd" d="M10 0h4v2h1v3h1v14h-1v3h-1v2h-4v-2H9v-3H8V5h1V2h1zm1 2v3h-1v14h1v3h2v-3h1V5h-1V2z"/>
      <path fill="white" d="M1 7h3v3H1zm18 10h3v3h-3zM12 1h3v3h-3z"/>
    </g>
    <path fill="#ff974d" d="M10 9h4v1h1v4h-1v1h-4v-1H9v-4h1z"/>
    <path fill="#fff69d" d="M10 10h3v3h-3z"/>
  </Sprite>
}

export function PixelPlanet(props: IconProps) {
  return <Sprite {...props}>
    <path fill="#b675ff" d="M9 4h6v1h2v1h1v1h1v2h1v6h-1v2h-1v1h-1v1h-2v1H9v-1H7v-1H6v-1H5v-2H4V9h1V7h1V6h1V5h2z"/>
    <path fill="#7044c0" d="M17 6h1v1h1v2h1v6h-1v2h-1v1h-1v1h-2v1H9v-1H7v-1h5v-2h2v-2h2v-2h2V9h-1z"/>
    <path fill="#f2aeff" d="M9 4h5v1H9v1H7V5h2zM6 7h4v1h4v1H7v1H5V8h1zm-2 5h4v-1h5v1h-2v1H4z"/>
    <path fill="#5243a2" d="M12 19h3v-1h2v-1h1v-2h2v1h-1v1h-1v1h-1v1h-2v1h-3zM6 14h3v1H6z"/>
    <path fill="#ff9b58" d="M20 8h3v1h1v2h-2v1h-2v1h-2v1h-3v1h-3v1H9v1H6v1H1v-1H0v-2h1v-1h2v-1h1v2H3v1h3v-1h4v-1h3v-1h3v-1h3v-1h2v-1h-1z"/>
    <path fill="#fff1b7" d="M20 8h3v1h-3zM1 16h5v-1h4v-1h3v-1h3v-1h3v-1h2v-1h2v1h-2v1h-2v1h-2v1h-3v1h-3v1H7v1H1z"/>
  </Sprite>
}

export function PixelBolt(props: IconProps) {
  return <Sprite {...props} grid={16}>
    <path fill="#f79532" d="M7 0h6v2h-1v2h-1v2h3v2h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H4v-3h1v-3H2V8h1V6h1V4h1V2h2z"/>
    <path fill="#ffdf50" d="M7 0h5v1h-1v2h-1v2H9v2h4v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v1H5v-2h1V9H2V8h1V6h1V4h1V2h2z"/>
    <path fill="#fffcbf" d="M7 0h4v1H8v1H7v2H6v2H5v2H3V6h1V4h1V2h2zM8 7h4v1H8z"/>
  </Sprite>
}

export function PixelLetter(props: IconProps) {
  return <Sprite {...props} grid={16}>
    <path fill="#070c2d" d="M1 2h14v1h1v10h-1v1H1v-1H0V3h1z" />
    <path fill="#5d84d8" d="M1 3h14v10H1z" />
    <path fill="#c6f7ff" d="M1 4h14v8H1z" />
    <path fill="#76acd9" d="M1 4h2v1h2v1h2v1h2V6h2V5h2V4h2v1h-1v1h-2v1h-1v1h1v1h1v1h1v1h1v1h-2v-1h-1v-1h-2V9H6v1H4v1H3v1H1v-1h1v-1h1V9h1V8h1V7H4V6H2V5H1z" />
    <path fill="#fff" d="M1 3h14v1h-2v1h-2v1H9v1H7V6H5V5H3V4H1z" />
    <path fill="#d53165" d="M6 6h2v1h1V6h1v3H9v1H7V9H6z" />
    <path fill="#ff7585" d="M6 6h2v2H6zM9 6h1v2H9z" />
  </Sprite>
}

export function PixelHeart(props: IconProps) {
  return <Sprite {...props} grid={16}>
    <path fill="#c02b62" d="M2 2h4v1h1v1h2V3h1V2h4v1h1v1h1v4h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4v-1H3v-1H2V9H1V8H0V4h1V3h1z"/>
    <path fill="#ff526f" d="M2 2h4v1h1v1h2V3h1V2h3v1h1v4h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H5v-1H3V9H2V8H1V4h1z"/>
    <path fill="#ffcfca" d="M3 3h3v1H4v2H2V4h1z"/>
  </Sprite>
}

export function PixelCoin(props: IconProps) {
  return <Sprite {...props} grid={16}>
    <path fill="#db711d" d="M5 0h6v1h2v1h1v1h1v2h1v6h-1v2h-1v1h-1v1h-2v1H5v-1H3v-1H2v-1H1v-2H0V5h1V3h1V2h1V1h2z"/>
    <path fill="#ffdd45" d="M5 0h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1V4h1V2h1V1h2z"/>
    <path fill="#ed8c27" fillRule="evenodd" d="M5 2h6v1h1v1h1v6h-1v1h-1v1H5v-1H4v-1H3V4h1V3h1zm1 2v1H5v4h1v1h4V9h1V5h-1V4z"/>
    <path fill="#fff6ae" d="M5 0h5v1H5v1H3V1h2zM2 3h1v2h2v1H3v2H2V6H0V5h2zm5 1h2v6H7z"/>
  </Sprite>
}

export function PixelCrown(props: IconProps) {
  return <Sprite {...props} grid={16}>
    <path fill="#ff9e29" d="M0 4h2v1h1v1h2V5h1V3h1V1h2v2h1v2h1v1h2V5h1V4h2v4h-1v4h-1v2H2v-2H1V8H0z"/>
    <path fill="#ffde53" d="M0 4h2v1h1v1h2V5h1V3h1V1h2v2h1v2h1v1h2V5h1V4h2v2h-2v4H2V7H1V6H0zm2 8h12v1H2z"/>
    <path fill="#fffbb6" d="M7 1h2v3H7zM2 7h2v2H2zm10 0h2v2h-2z"/>
    <path fill="#ff526f" d="M7 6h2v1h1v2H9v1H7V9H6V7h1z"/>
  </Sprite>
}

export function PixelExplorer(props: IconProps) {
  return <Sprite {...props}>
    <path fill="#728ada" d="M8 1h8v1h3v2h2v4h2v6h-2v2h-2v3h2v4H3v-4h2v-3H3v-2H1V8h2V4h2V2h3z"/>
    <path fill="#e8f7ff" d="M8 1h8v1h2v2h2v10h-2v2H6v-1H4V5h1V3h3zm-3 17h3v2h8v-2h3v2h1v3H4v-3h1z"/>
    <path fill="#151f50" d="M7 5h10v1h2v7h-2v2H7v-1H5V7h2zM8 20h8v3H8z"/>
    <path fill="#257ccb" d="M7 6h10v1h1v4h-2v1H6V8h1z"/>
    <path fill="#60eaff" d="M7 6h9v1h-5v1H9v2H6V8h1zM9 21h3v1H9z"/>
    <path fill="#fff" d="M8 6h3v1H9v2H7V7h1zM8 2h5v1H8z"/>
    <path fill="#ffbc55" d="M1 9h2v4H1zm20 0h2v4h-2zM13 21h2v1h-2z"/>
  </Sprite>
}

export function PixelCap(props: IconProps) {
  return <Sprite {...props}>
    <path fill="#8356d8" d="M4 10h16v9h-3v1h-3v1h-4v-1H7v-1H4z"/>
    <path fill="#b98bff" d="M5 14h3v1h3v4H8v-1H5z"/>
    <path fill="#54379c" d="M0 7h4v-2h5V3h6v2h5v2h4v4h-4v2h-5v2H9v-2H4v-2H0z"/>
    <path fill="#bc94ff" d="M0 7h4v-2h5V3h6v2h5v2h4v2h-4v2h-5v2H9v-2H4V9H0z"/>
    <path fill="#e6d3ff" d="M0 7h4v-2h5V3h6v2h-5v1H6v2H2v1H0z"/>
    <path fill="#ffca48" d="M11 7h3v1h4v1h4v7h1v3h-4v-3h1v-6h-3V9h-6z"/>
  </Sprite>
}

function Chest({ open, ...props }: IconProps & { open: boolean }) {
  return <Sprite {...props}>
    <path fill="#0b0d21" d="M4 5h16v1h2v2h1v13h-1v1H2v-1H1V8h1V6h2z"/>
    <path fill="#ad502f" d="M3 12h18v8H3z"/>
    <path fill="#743051" d="M3 16h18v1H3zm0 3h18v1H3z"/>
    <path fill="#f68135" d="M3 14h18v1H3zm0 3h18v1H3z"/>
    {open ? <g className="chest-loot">
      <path fill="#ffaf31" d="M4 3h16v1h2v8H2V4h2z"/>
      <path fill="#81254b" d="M5 5h14v6H5z"/>
      <path fill="#ffdc38" d="M2 11h2v-1h3V8h3V6h4v2h3v2h3v1h2v2H2z"/>
      <path fill="#fffcb0" d="M3 1h1v1h1v1H4v1H3V3H2V2h1zm14-1h1v2h2v1h-2v2h-1V3h-2V2h2zM6 10h2v1H6zm5-4h2v4h-2zm4 3h2v2h-2z"/>
    </g> : <g>
      <path fill="#cf5530" d="M4 6h16v1h1v1h1v4H2V8h1V7h1z"/>
      <path fill="#fe8d42" d="M4 6h16v2H4zM3 8h18v1H3z"/>
      <path fill="#ffcb4a" d="M5 6h2v5H5zm12 0h2v5h-2z"/>
    </g>}
    <path fill="#ffb329" d="M2 11h20v2H2zm2 2h3v7H4zm13 0h3v7h-3zM2 20h20v1H2z"/>
    <path fill="#fff387" d="M2 11h20v1H2zm2 3h1v5H4zm13 0h1v5h-1z"/>
    <path fill="#53204b" d="M8 10h8v6h-1v1H9v-1H8z"/>
    <path fill="#ffe355" d="M9 11h6v4h-1v1h-4v-1H9z"/>
    <path fill="#452447" d="M11 12h2v3h-2zM5 18h1v1H5zm13 0h1v1h-1z"/>
  </Sprite>
}

export function PixelChestClosed(props: IconProps) { return <Chest {...props} open={false} /> }
export function PixelChestOpen(props: IconProps) { return <Chest {...props} open /> }
export function PixelOmok(props: IconProps) {
  return <Sprite {...props}>
    <path fill="#8b492c" d="M1 2h22v22H1z" />
    <path fill="#ffce82" d="M1 0h22v22H1z" />
    <path fill="#b47444" d="M5 1h1v20H5zM11 1h1v20h-1zM17 1h1v20h-1zM2 5h20v1H2zM2 11h20v1H2zM2 17h20v1H2z" />
    <path fill="#0c1130" d="M4 2h4v1h2v2h1v4h-1v2H8v1H4v-1H2V9H1V5h1V3h2z" />
    <path fill="#72e8ff" d="M4 4h3v1H5v2H3V5h1z" />
    <path fill="#65351a" d="M15 10h4v1h2v2h1v4h-1v2h-2v1h-4v-1h-2v-2h-1v-4h1v-2h2z" />
    <path fill="#fffdf1" d="M15 11h4v1h1v1h1v4h-1v1h-1v1h-4v-1h-1v-1h-1v-4h1v-1h1z" />
    <path fill="#b4c0ed" d="M19 15h2v2h-1v1h-1v1h-4v-1h2v-1h2z" />
  </Sprite>
}
