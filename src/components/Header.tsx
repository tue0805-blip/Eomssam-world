import { useState, type FormEvent } from 'react'
import { LogOut } from 'lucide-react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { login, signOut, useProfile, useUser } from '../lib/auth'
import { errorText } from '../lib/supabase'
import Dialog from './Dialog'
import SoundToggleButton from './pixel/SoundToggleButton'
import { useSound } from '../contexts/SoundContext'
import { PixelAvatar } from './pixel/PixelAvatars'
import { PixelAtom, PixelBolt, PixelCap, PixelCrown, PixelFlask, PixelLetter, PixelOmok } from './pixel/PixelIcons'

function TeacherLogin({ close }: { close: () => void }) {
  const { play } = useSound()
  const navigate = useNavigate()
  const from = useLocation().state?.from
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      await login('teacher', String(fields.get('email')), String(fields.get('password')))
      navigate(typeof from === 'string' && from.startsWith('/teacher') ? from : '/teacher', { replace: true })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="교사 로그인" close={close}>
      <form onSubmit={submit} onSubmitCapture={() => play('menuConfirm')} className="grid gap-5">
        <p className="pixel-caption">Eomssam-world · LAB MASTER</p>
        <label>이메일<input className="field mt-2" type="email" name="email" placeholder="teacher@school.kr" autoComplete="username" required /></label>
        <label>비밀번호<input className="field mt-2" type="password" name="password" placeholder="비밀번호를 입력하세요" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? '확인 중…' : '로그인'}</button>
      </form>
    </Dialog>
  )
}

export default function Header() {
  const { play } = useSound()
  const user = useUser()
  const { profile } = useProfile()
  const explorer = !user?.is_anonymous && profile?.role === 'student' &&
    profile.approval_status === 'approved' && !profile.must_change_password
  const navigate = useNavigate()
  const hall = explorer || profile?.role === 'teacher'
  const [params, setParams] = useSearchParams()
  const [help, setHelp] = useState(false)
  const [error, setError] = useState('')

  function toggleTeacher(open: boolean) {
    if (open) params.set('teacher', '1')
    else params.delete('teacher')
    setParams(params, { replace: true })
  }

  async function logout() {
    try {
      await signOut()
      setError('')
      navigate('/')
    } catch (err) {
      setError(errorText(err))
    }
  }

  return (
    <header>
      <nav className="topbar" aria-label="주 메뉴">
        <Link to="/" className="wordmark"><PixelFlask size={36} />Eomssam-world</Link>
        <div className={'flex items-center gap-3 sm:gap-6' + (hall ? ' hall-nav' : '') + (explorer ? ' explorer-nav' : '')}>
          <button className="help" aria-label="참여 방법" onClick={() => setHelp(true)}>
            <b aria-hidden="true">?</b><span className="hidden sm:inline">참여 방법</span>
          </button>
          {hall && <div className="world-links">
            {explorer && <NavLink className="profile-link" to={'/profile' + (params.get('pin')?.match(/^\d{6}$/) ? '?pin=' + params.get('pin') : '')}>
              <PixelAvatar avatarId={profile.avatar_id} size={28} />내 프로필
            </NavLink>}
            {explorer && <NavLink className="hall-link arena-link" to="/rooms"><PixelBolt size={23} />자유 대전<span> (방 만들기)</span></NavLink>}
            <NavLink className="hall-link solo-link" to="/solo" aria-label="싱글플레이 (혼자 연습)">
              <PixelAtom size={23} />싱글플레이<span> (혼자 연습)</span>
            </NavLink>
            <NavLink className="hall-link omok-link" to="/omok" aria-label="오목 대전 (2인)"><PixelOmok size={23} />오목 대전<span> (2인)</span></NavLink>
            <NavLink className="hall-link" to="/hall-of-fame"><PixelCrown size={24} />명예의 전당</NavLink>
            <NavLink className="hall-link suggestion-link" to="/suggestions"><PixelLetter size={24} />건의함</NavLink>
          </div>}
          {user ? (
            <button className="btn secondary nav-button" onClick={logout} aria-label="로그아웃"><LogOut size={19}/><span>로그아웃</span></button>
          ) : (
            <button className="btn secondary nav-button" aria-label="교사 로그인" onClick={() => {
              play('menuConfirm')
              toggleTeacher(true)
            }}>
              <PixelCap size={24} /><span>교사 로그인</span>
            </button>
          )}
          <SoundToggleButton />
        </div>
      </nav>
      {error && <p role="alert" className="error text-center">{error}</p>}
      {params.get('teacher') === '1' && <TeacherLogin close={() => toggleTeacher(false)} />}
      {help && (
        <Dialog title="참여 방법" close={() => setHelp(false)}>
          <ol className="space-y-5 leading-relaxed">
            <li><strong>1. 참여 방식을 선택하세요.</strong><br />빠른 입장은 닉네임만 있으면 돼요. 기록을 남기려면 학생 회원가입 후 선생님의 승인을 받고 학번 7자리와 비밀번호로 로그인하세요.</li>
            <li><strong>2. 방 PIN으로 입장하세요.</strong><br />선생님이 알려 준 숫자 6자리를 입력하고 입장하기를 눌러 주세요.</li>
            <li><strong>3. 시간 안에 정답을 선택하세요.</strong><br />보기를 누르면 바로 제출돼요. 클래식 퀴즈에서는 빠르게 맞히거나 연속으로 맞히면 보너스 점수를 받아요.</li>
            <li><strong>골드 퀘스트에서는?</strong><br />문제를 맞힐 때마다 상자 하나를 골라요. 뺏기나 바꾸기가 나오면 친구 한 명을 선택하세요. 시간이 끝날 때 골드가 가장 많으면 우승이에요!</li>
          </ol>
        </Dialog>
      )}
    </header>
  )
}
