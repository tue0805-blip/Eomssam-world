import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, RefreshCw, Users } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import { PixelAvatar } from '../components/pixel/PixelAvatars'
import { GuildShield, GuildWing, PixelSeal } from '../components/pixel/PixelGuild'
import { PixelBolt, PixelCrown, PixelFlask, PixelPlanet } from '../components/pixel/PixelIcons'
import { useProfile, useUser } from '../lib/auth'
import {
  enabledScopes, fetchHallOfFame, type GuildEntry, type HallEntry, type HallFilters,
  type HallPreview, type HallResult, type HallScope, type HallSettings, type MyStanding,
} from '../lib/hallOfFameApi'
import { getRpgLevel } from '../lib/rpgLevel'
import { errorText } from '../lib/supabase'
import { settingsVersion, useHallSettings } from '../lib/useHallSettings'
import './HallOfFame.css'

const format = new Intl.NumberFormat('ko-KR').format
const icons = { class: PixelFlask, grade: PixelPlanet, guild: GuildShield }

function Sealed() {
  return (
    <section className="panel sealed-hall" role="status">
      <PixelSeal />
      <h2>명예의 전당 봉인 중</h2>
      <p>현재 연구실 마스터가 명예의 전당을 비공개로 설정해 두었습니다. 공개되면 우리 반과 학년 랭킹을 확인할 수 있습니다.</p>
      <Link className="btn" to="/profile"><ArrowLeft size={19} />내 프로필로 돌아가기</Link>
    </section>
  )
}

function gradeLabel(key: string) {
  return /^\d{3}$/.test(key) ? '20' + key.slice(0, 2) + '년 · ' + key[2] + '학년' : key
}

function TeacherPreview({ settings, data, filters, change }: {
  settings: HallSettings; data?: HallPreview; filters: HallFilters; change: (filters: HallFilters) => void
}) {
  const grade = filters.gradePrefix ?? data?.grade_prefix ?? ''
  const sameGrade = data?.grade_prefix === grade
  const classes = sameGrade ? data.available_classes : []
  const classroom = filters.className ?? (sameGrade ? data.class_name : '') ?? ''
  return (
    <aside className="hall-preview">
      <p><AlertTriangle size={19} className="shrink-0" />{settings.hall_of_fame_enabled && enabledScopes(settings).length
        ? '교사 미리보기 모드 · 학생에게 공개 중입니다.'
        : '현재 학생에게는 비공개입니다 (교사 미리보기 모드)'}</p>
      <div>
        <label>학년 선택
          <select className="field" value={grade} disabled={!data?.available_grades.length}
            onChange={e => change({ gradePrefix: e.target.value })}>
            {!data?.available_grades.length && <option value="">{data ? '학년 없음' : '—'}</option>}
            {data?.available_grades.map(key => <option value={key} key={key}>{gradeLabel(key)}</option>)}
          </select>
        </label>
        <label>학급 선택
          <select className="field" value={classroom} disabled={!classes.length}
            onChange={e => change({ gradePrefix: grade, className: e.target.value })}>
            {!classes.length && <option value="">{sameGrade ? '학급 없음' : '—'}</option>}
            {classes.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
    </aside>
  )
}

function Level({ xp }: { xp: number }) {
  const { level, rankTitle } = getRpgLevel(xp)
  return <span className="guild-level"><b>LV.{level}</b>{rankTitle}</span>
}

function Ranks({ entries, showClass }: { entries: HallEntry[]; showClass: boolean }) {
  return (
    <>
      <section className="panel guild-stage" aria-label="상위 3명 시상대">
        <ol>
          {entries.slice(0, 3).map((entry, i) => (
            <li key={i} className="guild-podium" data-place={entry.rank} data-me={entry.is_me}>
              <div className="guild-entrant">
                <div className="guild-sprite">
                  {entry.rank === 1 && <PixelCrown className="winner-crown" />}
                  <PixelAvatar avatarId={entry.avatar_id} size="100%" />
                </div>
                <h2>{entry.display_name}{entry.is_me && <span className="hall-me">ME</span>}</h2>
                {showClass && <small>{entry.class_name || '학급 미지정'}</small>}
                <Level xp={entry.total_xp} />
                <strong>{format(entry.total_xp)} XP</strong>
              </div>
              <div className="guild-step">{entry.rank}위</div>
            </li>
          ))}
        </ol>
      </section>
      {entries.length > 3 && <section className="panel guild-board" aria-label="길드 순위 게시판">
        <div className="hall-columns" aria-hidden="true">
          <span>순위</span><span>탐험가</span><span>레벨 · 칭호</span><span>참여 게임</span><span>누적 XP</span>
        </div>
        <ol start={4}>
          {entries.slice(3).map((entry, i) => (
            <li key={i} data-me={entry.is_me}>
              <strong className="guild-place">{entry.rank}위</strong>
              <div className="hall-person">
                <PixelAvatar avatarId={entry.avatar_id} size={44} />
                <div><b>{entry.display_name}{entry.is_me && <span className="hall-me">ME</span>}</b>
                  {showClass && <small>{entry.class_name || '학급 미지정'}</small>}
                </div>
              </div>
              <Level xp={entry.total_xp} />
              <span className="guild-played">{format(entry.games_played)}회</span>
              <strong className="guild-total">{format(entry.total_xp)} XP</strong>
            </li>
          ))}
        </ol>
      </section>}
    </>
  )
}

function Guilds({ entries }: { entries: GuildEntry[] }) {
  return (
    <section className="panel class-guilds">
      <h2><GuildShield /> 학급 길드전</h2>
      <p>길드원 한 명당 평균 XP로 겨뤄요. 평균이 같으면 총 XP가 높은 반이 앞서요.</p>
      <ol>
        {entries.map(entry => (
          <li key={entry.class_name} data-place={entry.rank} data-me={entry.is_my_class}>
            <div className="guild-badge"><GuildShield />{entry.rank}위</div>
            <PixelAvatar avatarId={entry.top_avatar_id} size={52} />
            <div>
              <h3>{entry.class_name} 길드{entry.is_my_class && <span className="hall-me">우리 반</span>}</h3>
              <span className="flex items-center gap-1.5 text-muted"><Users size={16} />길드원 {format(entry.member_count)}명</span>
            </div>
            <div className="guild-average">
              <strong>평균 {format(entry.avg_xp)} XP</strong>
              <span>총 {format(entry.total_xp)} XP</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Standing({ me }: { me: MyStanding }) {
  return (
    <footer className="my-standing" aria-label="내 순위">
      <div>
        <PixelAvatar avatarId={me.avatar_id} size={44} />
        <strong>전체 {format(me.total_participants)}명 중 <em>{me.rank}위</em></strong>
        <b>{format(me.total_xp)} XP</b>
        <span><PixelBolt size={20} />{me.rank === 1 ? '최고 순위에 도달했어요!' : me.xp_to_next_rank
          ? '다음 순위까지 ' + format(me.xp_to_next_rank) + ' XP 남음!' : '앞 순위와 XP가 같아요. 정답 수와 참여 횟수로 순위가 정해져요.'}</span>
      </div>
    </footer>
  )
}

function GuildHall({ teacher }: { teacher: boolean }) {
  const { settings, error, accept, refresh } = useHallSettings()
  const [selected, setSelected] = useState<HallScope>('class')
  const [filters, setFilters] = useState<HallFilters>({})
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<{ key: string; board?: HallResult; error?: string }>()
  const scopes = settings ? enabledScopes(settings) : []
  const scope = scopes.includes(selected) ? selected : scopes[0]
  const accessible = settings && (teacher || settings.hall_of_fame_enabled) && !!scope
  const version = settings && settingsVersion(settings)
  const key = JSON.stringify([scope, filters, version, revision])
  const current = snapshot?.key === key ? snapshot : undefined
  const board = current?.board
  const preview = snapshot?.board && !snapshot.board.locked && snapshot.board.is_teacher_preview ? snapshot.board : undefined

  useEffect(() => {
    if (!accessible || !scope || error) {
      setSnapshot(undefined)
      return
    }
    let live = true
    let reading = false
    async function load() {
      if (reading || document.hidden) return
      reading = true
      try {
        const next = await fetchHallOfFame(scope, filters)
        if (!live) return
        accept(next.settings)
        // Never display data fetched for an older privacy policy.
        if (settingsVersion(next.settings) === version) setSnapshot({ key, board: next })
      } catch (err) {
        if (live) setSnapshot({ key, error: errorText(err) })
      } finally {
        reading = false
      }
    }
    void load()
    const timer = window.setInterval(load, 30000)
    document.addEventListener('visibilitychange', load)
    return () => {
      live = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [accessible, scope, filters, version, key, accept, error])

  const message = error || current?.error
  const back = teacher ? '/teacher?tab=hall' : '/profile'
  const retry = () => { refresh(); setRevision(r => r + 1) }
  return (
    <main className="hall-page">
      <div className="hall-actions">
        <Link to={back}><ArrowLeft size={18} />{teacher ? '공개 설정' : '내 프로필'}</Link>
        <button onClick={retry}><RefreshCw size={16} />새로고침</button>
      </div>
      {teacher && settings && <TeacherPreview settings={settings} data={preview} filters={filters} change={setFilters} />}
      <h1 className="hall-title">
        <span>EOMSSAM-WORLD</span>
        <span><GuildWing />명예의 전당<GuildWing /></span>
        <span>GUILD HALL</span>
      </h1>
      {message ? <div className="panel grid justify-items-center gap-4 p-7">
        <p role="alert" className="error">{message}</p><button className="btn secondary" onClick={retry}>다시 시도</button>
      </div> : !settings ? <p role="status">공개 설정 확인 중…</p>
        : !accessible || board?.locked ? teacher
          ? <p className="panel p-6 text-center">공개 설정에서 순위 항목을 하나 이상 선택해 주세요.</p>
          : <Sealed />
        : <>
          <div className="hall-tabs" role="group" aria-label="랭킹 종류">
            {scopes.map(tab => {
              const Icon = icons[tab]
              return <button key={tab} aria-pressed={tab === scope} onClick={() => setSelected(tab)}>
                <Icon /><span>{tab === 'class' ? '우리 반 순위' : tab === 'grade'
                  ? '전체 학년 TOP ' + settings.ranking_top_limit : '학급 길드전'}</span>
              </button>
            })}
          </div>
          {!board ? <p role="status" className="py-10 text-center">랭킹을 불러오는 중…</p>
            : !board.entries.length ? <p className="panel p-8 text-center">아직 표시할 순위가 없습니다. 학년과 학급 정보를 확인해 주세요.</p>
            : board.scope === 'guild' ? <Guilds entries={board.entries} />
            : <>
              <Ranks entries={board.entries} showClass={board.scope === 'grade'} />
              {board.my_standing && !teacher && <Standing me={board.my_standing} />}
            </>}
        </>}
    </main>
  )
}

export default function HallOfFame() {
  const user = useUser()
  const { profile, error, refresh } = useProfile()
  if (!user || user.is_anonymous) return <Navigate replace to="/" />
  if (!profile) return error ? <main className="panel m-auto grid gap-4 p-6">
    <p className="error" role="alert">{error}</p><button className="btn" onClick={refresh}>다시 시도</button>
  </main> : <p className="m-auto" role="status">출입증 확인 중…</p>
  const teacher = profile.role === 'teacher'
  if (!teacher && (profile.approval_status !== 'approved' || profile.must_change_password)) {
    return <Navigate replace to="/" />
  }
  return <GuildHall key={user.id + profile.role} teacher={teacher} />
}
