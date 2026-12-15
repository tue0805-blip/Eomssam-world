import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import '@fontsource-variable/nunito'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './styles.css'
import Header from './components/Header'
import { AuthProvider, useProfile, useUser } from './lib/auth'
import Home from './pages/Home'
import Play from './pages/Play'
import Teacher from './pages/Teacher'

function TeacherRoute() {
  const userId = useUser()?.id
  const profile = useProfile()
  if (!userId) return <Navigate to="/?teacher=1" replace />
  if (!profile) return <p className="m-auto">권한 확인 중…</p>
  if (profile.role !== 'teacher') return (
    <main className="panel m-auto p-8 text-center">
      <p role="alert" className="mb-5">{profile.role === 'error' ? profile.message : '교사 전용 페이지입니다.'}</p><Link className="btn" to="/">홈으로</Link>
    </main>
  )
  return <Teacher />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Header />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/teacher" element={<TeacherRoute />} />
          <Route path="/play/:pin" element={<Play />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
