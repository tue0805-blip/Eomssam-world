import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, LockKeyhole, RefreshCw } from 'lucide-react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import RoomPin from '../components/RoomPin'
import LevelUpBanner from '../components/LevelUpBanner'
import { useSound } from '../contexts/SoundContext'
import { AVATAR_CATALOG, PixelAvatar, type AvatarId } from '../components/pixel/PixelAvatars'
import { PixelAtom, PixelBolt, PixelChestOpen, PixelCrown, PixelFlask, PixelOmok, PixelPlanet } from '../components/pixel/PixelIcons'
import { joinRoom, useProfile, useUser } from '../lib/auth'
import { equipAvatar, readExplorer, type ExplorerProfile, type QuestRecord } from '../lib/explorer'
import { getRpgLevel } from '../lib/rpgLevel'
import { errorText, getClient } from '../lib/supabase'
import { recordText, type OmokStats } from '../lib/omokApi'
import './Profile.css'

const number = new Intl.NumberFormat('ko-KR')
const when = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit',
  minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul' })
function percent(correct: number, answered: number) {
  return answered ? Math.round(1000 * correct / answered) / 10 + '%' : '—'
}

function OmokBadge() {
  const { profile } = useProfile()
  const [stats, setStats] = useState<OmokStats>()
  useEffect(() => {
    if (!profile) return
    let alive = true
    void getClient().from('profiles').select('omok_wins,omok_draws,omok_losses')
      .eq('id', profile.id).single<OmokStats>().then(({ data }) => {
        if (data && alive) setStats(data)
      })
    return () => { alive = false }
  }, [profile])
  return <Link to="/omok" className="col-span-full flex items-center justify-center gap-2 border-2 bg-well p-2 font-pixel text-sm font-bold text-gold">
    <PixelOmok />{stats ? '오목 전적 · ' + recordText(stats) : '오목 대전 (2인)'} 〉
  </Link>
}

function Hero({ data }: { data: ExplorerProfile }) {
  const level = getRpgLevel(data.total_xp)
  return (
    <section className="panel explorer-hero" aria-label="탐험가 정보">
      <div className="explorer-portrait">
        <PixelAvatar avatarId={data.avatar_id} size="100%" />
      </div>
      <div className="explorer-identity">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="level-tag">LV.{level.level}</span>
          <span className="font-pixel text-sm font-bold text-gold sm:text-lg">{level.rankTitle}</span>
        </div>
        <h1 className="mt-2 text-2xl leading-snug wrap-anywhere sm:text-4xl">{data.display_name || '탐험가'}</h1>
        <p className="mt-1 font-bold text-muted">{[data.class_name, data.student_code].filter(Boolean).join(' · ') || '학생 계정'}</p>
      </div>
      <div className="explorer-progress">
        <div className="flex flex-wrap items-end justify-between gap-1 text-sm font-bold">
          <span className="font-pixel text-mint">경험치</span>
          <span>{number.format(level.currentXp)} <span className="text-muted">/ {number.format(level.nextLevelXp)} XP</span></span>
        </div>
        <div className="xp-track" role="progressbar" aria-label="레벨 진행률"
          aria-valuemin={level.levelStartXp} aria-valuemax={level.nextLevelXp} aria-valuenow={level.currentXp}>
          <div style={{ width: level.progressPercent + '%' }} />
        </div>
        <p className="text-right text-sm text-muted">다음 레벨까지 <b className="text-mint">{number.format(level.remainingXp)} XP</b> 남음</p>
      </div>
      <dl className="explorer-stats">
        <div><dt><PixelBolt size={20} />누적 XP</dt><dd className="text-gold">{number.format(data.total_xp)}</dd></div>
        <div><dt><PixelPlanet size={22} />총 탐험</dt><dd className="text-brand">{number.format(data.games_played)}회</dd></div>
        <div><dt><PixelFlask size={20} />누적 정답률</dt><dd className="text-mint">{percent(data.total_correct, data.total_answered)}</dd></div>
      </dl>
      <OmokBadge />
    </section>
  )
}

function QuestGate() {
  const { play } = useSound()
  const [params] = useSearchParams()
  const [pin, setPin] = useState(() => params.get('pin')?.match(/^\d{6}$/)?.[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function enter(e: FormEvent) {
    e.preventDefault()
    if (busy || !/^\d{6}$/.test(pin)) return
    setError('')
    setBusy(true)
    try {
      await joinRoom(pin, '')
      navigate('/play/' + pin)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel quest-gate">
      <div className="quest-sky" aria-hidden="true">
        <PixelPlanet size={64} />
        <svg viewBox="0 0 48 28" className="quest-ship" shapeRendering="crispEdges">
          <path fill="#5160a9" d="M0 24h13v2H0zM4 19h17v2H4zM9 14h13v2H9z" />
          <path fill="#ff8356" d="M11 21h9v-3h7v5h-5v2h-6v2h-6v-2h4v-2h-3z" />
          <path fill="#ffdf57" d="M16 22h5v-2h4v3h-6v1h-3z" />
          <path fill="#a04eeb" d="M16 14h5v-2h6v-2h6v5h-6v2H16zM28 20h4v-3h4v5h-3v3h-5z" />
          <path fill="#7097d8" d="M20 16h4v-3h4v-2h5V8h6V5h7v6h-3v3h-4v3h-5v2h-5v2h-6v-3h-3z" />
          <path fill="#f3f8ff" d="M21 15h3v-3h4v-2h5V7h6V5h6v5h-4v2h-4v3h-5v2h-9z" />
          <path fill="#ff5d85" d="M37 6h4V4h6V3h1v6h-4v2h-4V9h-3z" />
          <path fill="#243876" d="M30 10h6v5h-6z" /><path fill="#39dfff" d="M31 11h4v3h-4z" />
        </svg>
      </div>
      <h2><PixelBolt size={26} />빠른 퀘스트 입장</h2>
      <form onSubmit={enter} onSubmitCapture={() => play('menuConfirm')} onChange={() => setError('')} className="grid min-w-0 gap-4">
        <RoomPin value={pin} onChange={setPin} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="pixel-btn" disabled={busy}>{busy ? '입장 중…' : '출발!'} <ArrowRight size={20} /></button>
      </form>
    </section>
  )
}

function Wardrobe({ data, equipped }: { data: ExplorerProfile; equipped: (id: AvatarId) => void }) {
  const [saving, setSaving] = useState<AvatarId>()
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const { level } = getRpgLevel(data.total_xp)
  const unlocked = AVATAR_CATALOG.filter(a => a.unlockLevel <= level).length
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2400)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function choose(avatar: typeof AVATAR_CATALOG[number]) {
    if (saving || level < avatar.unlockLevel || data.avatar_id === avatar.id) return
    setSaving(avatar.id)
    setError('')
    setToast('')
    try {
      await equipAvatar(avatar.id)
      equipped(avatar.id)
      setToast(avatar.name + ' 장착 완료!')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(undefined)
    }
  }

  return (
    <section className="panel explorer-wardrobe">
      <h2><PixelAtom size={30} />과학 아바타 <span className="ml-auto text-sm text-muted">{unlocked} / {AVATAR_CATALOG.length} 해금</span></h2>
      {error && <p role="alert" className="error mb-3">{error}</p>}
      {toast && <p role="status" className="avatar-toast"><PixelBolt />{toast}</p>}
      <div className="avatar-grid">
        {AVATAR_CATALOG.map(a => {
          const locked = a.unlockLevel > level
          const worn = data.avatar_id === a.id
          return (
            <button key={a.id} className={'avatar-slot' + (locked ? ' locked' : '')}
              disabled={locked || !!saving} aria-pressed={worn} onClick={() => choose(a)}>
              <span className="sprite-stage">
                <PixelAvatar avatarId={a.id} size={72} />
                {locked && <LockKeyhole size={24} strokeWidth={2.5} />}
              </span>
              <strong>{a.name}</strong>
              <span className="avatar-concept">{a.concept}</span>
              <span className="avatar-label">{locked ? 'Lv.' + a.unlockLevel + ' 달성 시 해금' :
                saving === a.id ? '장착 중…' : worn ? '장착 중' : '장착하기'}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function LogEntry({ entry }: { entry: QuestRecord }) {
  const gold = entry.game_mode === 'gold_quest'
  const date = entry.finished_at ?? entry.joined_at
  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={'quest-mode ' + (gold ? 'text-gold bg-gold/10' : 'text-brand bg-plasma/10')}>
          {gold ? '골드 퀘스트' : entry.game_mode === 'battle_royale' ? '배틀로얄' : '클래식'}
        </span>
        <time dateTime={date} className="text-sm text-muted">{when.format(new Date(date))}</time>
        <strong className="ml-auto text-mint">{entry.xp_awarded === null
          ? <small className="text-muted">XP 미지급</small> : '+' + number.format(entry.xp_awarded) + ' XP'}</strong>
      </div>
      <h3 className="my-1.5 text-lg leading-snug font-bold wrap-anywhere">{entry.quiz_title}</h3>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm font-semibold text-muted">
        <span className="flex items-center gap-1.5">
          {entry.final_rank === null ? '시작 전 종료' : (
            <><span className="quest-place" data-place={entry.final_rank}>{entry.final_rank}위</span> / {entry.total_players}명</>
          )}
        </span>
        <span className={gold ? 'text-gold' : 'text-ink'}>{number.format(entry.score)}{gold ? 'G' : '점'}</span>
        <span>정답률 {percent(entry.correct_count, entry.correct_count + entry.wrong_count)}</span>
      </div>
    </li>
  )
}

function QuestLog({ entries }: { entries: QuestRecord[] }) {
  return (
    <section className="panel explorer-log">
      <h2><PixelCrown size={30} />최근 탐험 기록 <span className="ml-auto text-sm text-muted">{entries.length} / 15</span></h2>
      {entries.length
        ? <ol aria-label="최근 퀴즈 참여 기록" tabIndex={0}>{entries.map(entry => <LogEntry key={entry.room_id} entry={entry} />)}</ol>
        : <div className="quest-empty">
          <PixelChestOpen size={76} />
          <p>아직 탐험 기록이 없습니다. 방 코드를 입력해 첫 퀴즈에 도전해 보세요!</p>
        </div>}
    </section>
  )
}

function Explorer() {
  const { profile } = useProfile()
  const [data, setData] = useState<ExplorerProfile>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  // The shared profiles feed refreshes on approval, XP, equipment and reconnect.
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 12000)
    let live = true
    readExplorer(controller.signal).then(result => {
      if (live) { setData(result); setError('') }
    }).catch(err => { if (live) setError(errorText(err)) })
    return () => {
      live = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [profile, revision])

  return (
    <main className="explorer-page">
      <div className="explorer-title">
        <p className="pixel-caption flex items-center gap-2"><span aria-hidden="true">▶</span> EXPLORER PROFILE</p>
        <Link className="hall-link" to="/hall-of-fame"><PixelCrown size={24} />명예의 전당</Link>
      </div>
      {error && <div className="panel flex flex-wrap items-center justify-between gap-2 p-5">
        <p role="alert" className="error">{error}</p>
        <button className="btn secondary" onClick={() => setRevision(i => i + 1)}><RefreshCw size={17} />다시 시도</button>
      </div>}
      {!data ? !error && <p role="status">탐험 기록을 불러오는 중…</p> : <>
        {profile && <LevelUpBanner userId={profile.id} totalXp={data.total_xp} />}
        <Hero data={data} />
        <QuestGate />
        <Wardrobe data={data} equipped={avatar_id => {
          setData(old => old && { ...old, avatar_id })
          setRevision(i => i + 1)
        }} />
        <QuestLog entries={data.recent_history} />
      </>}
    </main>
  )
}

export default function Profile() {
  const user = useUser()
  const { profile, error, refresh } = useProfile()
  if (!user || user.is_anonymous) return <Navigate replace to="/" />
  if (!profile) return error ? <main className="panel m-auto grid gap-4 p-6">
    <p className="error" role="alert">{error}</p>
    <button className="btn" onClick={refresh}>다시 시도</button>
  </main> : <p className="m-auto" role="status">출입증 확인 중…</p>
  if (profile.role !== 'student' || profile.approval_status !== 'approved' || profile.must_change_password) {
    return <Navigate replace to="/" />
  }
  return <Explorer key={user.id} />
}
