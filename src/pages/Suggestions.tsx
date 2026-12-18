import { Navigate } from 'react-router-dom'
import SuggestionBoard from '../components/suggestions/SuggestionBoard'
import { useProfile, useUser } from '../lib/auth'

export default function Suggestions() {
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
  return <main className="feedback-page">
    <SuggestionBoard key={user.id + profile.role} teacher={teacher} />
  </main>
}
