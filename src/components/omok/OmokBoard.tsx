import { memo, useState, type KeyboardEvent } from 'react'
import type { Color, OmokRoom, Point } from '../../lib/omokApi'

const letters = 'ABCDEFGHIJKLMNO'
const ticks = Array.from(letters)
const stars = [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]]
export const coordinate = ({ x, y }: Point) => letters[x] + (y + 1)
const position = (n: number) => 48 + n * 32

export function Stone({ color, last = false }: { color: Color; last?: boolean }) {
  const black = color === 1
  return <svg aria-hidden="true" className="pixel-art omok-stone" viewBox="0 0 16 16" shapeRendering="crispEdges">
    <path fill="#512d32" opacity=".55" d="M4 3h8v1h2v2h1v6h-1v2h-2v1h-2v1H6v-1H4v-1H2v-2H1V6h1V4h2z" />
    <path fill={black ? '#060a20' : '#aa621e'} d="M5 0h6v1h2v1h1v1h1v2h1v6h-1v2h-1v1h-1v1h-2v1H5v-1H3v-1H2v-1H1v-2H0V5h1V3h1V2h1V1h2z" />
    <path fill={black ? '#1c2345' : '#fff8d7'} d="M5 1h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2H1V5h1V3h1V2h2z" />
    <path fill={black ? '#090f28' : '#c7c9dc'} d="M12 3h1v1h1v2h1v5h-1v2h-1v1h-2v1H5v-1H3v-1H2v-2h2v1h5v-1h2V9h1z" />
    <path fill={black ? '#275581' : '#ffffff'} d="M5 2h5v1h1v2H8v2H6v2H3V8H2V5h1V4h1V3h1z" />
    <path fill={black ? '#87deff' : '#ffffff'} d="M5 3h3v1H6v1H5v1H3V5h1V4h1z" />
    {last && <path fill={black ? '#61fff1' : '#d82a47'} d="M7 5h2v2h2v2H9v2H7V9H5V7h2z" />}
  </svg>
}

// The board is 17 pitches wide, including a one-pitch coordinate gutter
// on each side. The HTML buttons are centred at the same 15 intersections.
const Lines = memo(function Lines() {
  return <svg className="omok-lines" viewBox="0 0 544 544" aria-hidden="true">
    {ticks.map((letter, n) => {
      const v = position(n)
      return <g key={letter}>
        <path d={'M48 ' + v + 'h448M' + v + ' 48v448'} stroke="#633c26"
          strokeWidth={n === 0 || n === 14 ? 2.5 : 1.2} />
        <text x={v} y={22}>{letter}</text>
        <text x={v} y={526}>{letter}</text>
        <text x={18} y={v + 1}>{n + 1}</text>
        <text x={526} y={v + 1}>{n + 1}</text>
      </g>
    })}
    {stars.map(([x, y]) => <rect key={x + '-' + y} x={position(x) - 4} y={position(y) - 4}
      width={8} height={8} fill="#512e20" />)}
  </svg>
})

type Props = {
  room: OmokRoom
  interactive: boolean
  preview: Point | null
  select: (point: Point) => void
}

export default function OmokBoard({ room, interactive, preview, select }: Props) {
  const [focus, setFocus] = useState(112)
  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const { key, target } = event
    if (!(target instanceof HTMLButtonElement)) return
    const i = Number(target.dataset.index)
    const next = key === 'ArrowUp' ? i - 15 : key === 'ArrowDown' ? i + 15
      : key === 'ArrowLeft' && i % 15 ? i - 1 : key === 'ArrowRight' && i % 15 < 14 ? i + 1 : i
    if (!key.startsWith('Arrow')) return
    event.preventDefault()
    const button = event.currentTarget.children[next]
    if (button instanceof HTMLButtonElement) button.focus()
  }
  return <div className="omok-frame">
    <div className="omok-surface">
      <Lines />
      <div role="group" className="omok-points" onKeyDown={moveFocus} aria-label="15×15 오목판. 방향키로 위치를 이동하고 Enter로 선택합니다.">
        {room.board.map((cell, index) => {
          const x = index % 15, y = Math.floor(index / 15)
          const label = coordinate({ x, y })
          const selected = preview?.x === x && preview.y === y
          const last = x === room.last_move_x && y === room.last_move_y
          const winner = room.winning_line?.some(point => point.x === x && point.y === y)
          const disabled = !interactive || cell !== 0
          return <button type="button" key={index} data-index={index} data-point={label}
            tabIndex={focus === index ? 0 : -1} onFocus={() => setFocus(index)}
            aria-label={label + (cell === 1 ? ' 흑돌' : cell === 2 ? ' 백돌' : selected ? ' 선택됨' : ' 빈칸') +
              (last ? ' 마지막 수' : '') + (winner ? ' 승리' : '')}
            aria-disabled={disabled} className={'omok-point' + (winner ? ' winning' : '') + (selected ? ' preview' : '')}
            onClick={() => { if (!disabled) select({ x, y }) }}>
            {cell !== 0 ? <Stone color={cell} last={last} /> : selected && <Stone color={room.current_turn} />}
          </button>
        })}
      </div>
    </div>
  </div>
}
