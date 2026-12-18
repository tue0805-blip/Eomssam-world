import { Play, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { Player, Room } from '../lib/useRoom'
import { PixelAvatar } from './pixel/PixelAvatars'
import { PixelExplorer, PixelFlask } from './pixel/PixelIcons'

type Entrant = Pick<Player, 'nickname' | 'player_id' | 'avatar_id'>

export default function RoomLobby<T extends Entrant>({ room, players, busy, advance, kick }: {
  room: Room
  players: T[]
  busy: boolean
  advance: (action: 'start' | 'finish') => void
  kick: (player: T) => void
}) {
  return (
    <div className="lobby grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section className="panel grid min-w-0 justify-items-center content-center gap-3 p-5 text-center sm:p-7">
        <h2 className="flex items-center gap-2 text-2xl font-black"><PixelFlask size={32} />방 PIN</h2>
        {room.game_mode === 'gold_quest' &&
          <p className="bg-gold/15 px-3 py-2 font-extrabold">
            골드 퀘스트 · {room.duration_sec / 60}분 · 뺏기와 바꾸기 {room.allow_steal_swap ? '허용' : '꺼짐'}
          </p>}
        <p className="host-pin select-all">{room.pin}</p>
        <QRCodeSVG
          value={window.location.origin + '/play/' + room.pin}
          title="학생 입장 QR 코드" role="img" size={256} marginSize={4}
          className="join-qr h-auto w-[min(64vw,34svh,290px)]"
        />
        <p className="text-base font-bold text-muted sm:text-lg">QR 코드를 스캔하거나 방 PIN을 입력하세요.</p>
      </section>
      <section className="panel flex min-w-0 flex-col gap-6 p-5 sm:p-8">
        <h2 className="flex items-center gap-3 text-2xl font-black sm:text-3xl">
          <PixelExplorer size={34} /> 입장한 학생
          <span className="ml-auto text-brand tabular-nums" aria-live="polite">{players.length}명</span>
        </h2>
        {players.length === 0 ? (
          <p className="my-auto border-2 border-dashed border-line px-4 py-12 text-center text-xl font-bold">
            학생들의 입장을 기다리고 있어요.
          </p>
        ) : (
          <ul className="flex max-h-[42svh] flex-wrap content-start gap-3 overflow-y-auto p-1">
            {players.map(player => (
              <li key={player.player_id} className="flex max-w-full items-center gap-2 border-2 bg-well pl-4 text-xl font-bold">
                <PixelAvatar avatarId={player.avatar_id} size={36} />
                <span className="min-w-0 wrap-anywhere">{player.nickname}</span>
                <button type="button" className="p-3 hover:bg-crimson/15 hover:text-alert" disabled={busy}
                  aria-label={player.nickname + ' 강제 퇴장'} title="강제 퇴장" onClick={() => kick(player)}>
                  <X size={20} strokeWidth={2.5} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex flex-wrap gap-3">
          <button className="btn grow" disabled={busy || (room.game_mode === 'battle_royale' && players.length < 2)} onClick={() => advance('start')}><Play size={21} /> 게임 시작</button>
          <button className="btn secondary" disabled={busy} onClick={() => advance('finish')}>방 종료</button>
        </div>
      </section>
    </div>
  )
}
