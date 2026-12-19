import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider, useLocation } from 'react-router-dom'
import '@fontsource/press-start-2p/latin-400.css'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './styles.css'
import Header from './components/Header'
import { SoundProvider } from './contexts/SoundContext'
import PasswordGate from './components/PasswordGate'
import { AuthProvider, useProfile, useUser } from './lib/auth'
import Home from './pages/Home'

const HallOfFame = lazy(() => import('./pages/HallOfFame'))
const Suggestions = lazy(() => import('./pages/Suggestions'))
const Profile = lazy(() => import('./pages/Profile'))
const Rooms = lazy(() => import('./pages/Rooms'))
const Solo = lazy(() => import('./pages/Solo'))
const Omok = lazy(() => import('./pages/Omok'))
const Play = lazy(() => import('./pages/Play'))
const Teacher = lazy(() => import('./pages/Teacher'))
const Quizzes = lazy(() => import('./pages/Quizzes'))
const TeacherRoom = lazy(() => import('./pages/TeacherRoom'))
const TeacherResults = lazy(() => import('./pages/TeacherResults'))

function TeacherRoute() {
  const location = useLocation()
  const user = useUser()
  const { profile, error } = useProfile()
  if (!user) return <Navigate to="/?teacher=1" state={{ from: location.pathname + location.search }} replace />
  if (!user.is_anonymous && !profile && !error) return <p className="m-auto">권한 확인 중…</p>
  if (profile?.role !== 'teacher') return (
    <main className="panel m-auto p-8 text-center">
      <p role="alert" className="mb-5">{error || '교사 전용 페이지입니다.'}</p><Link className="btn" to="/">홈으로</Link>
    </main>
  )
  return <Outlet />
}

function App() {
  return (
    <AuthProvider>
      <PasswordGate>
        <Header />
        <Suspense fallback={<p className="m-auto" role="status">화면을 불러오는 중…</p>}>
          <Outlet />
        </Suspense>
      </PasswordGate>
    </AuthProvider>
  )
}

const router = createBrowserRouter([{
  element: <App />,
  children: [
    { path: '/', element: <Home /> },
    {
      path: '/teacher', element: <TeacherRoute />, children: [
        { index: true, element: <Teacher /> },
        { path: 'quizzes', element: <Quizzes /> },
        { path: 'room/:pin', element: <TeacherRoom /> },
        { path: 'results/:roomId', element: <TeacherResults /> },
      ],
    },
    { path: '/hall-of-fame', element: <HallOfFame /> },
    { path: '/suggestions', element: <Suggestions /> },
    { path: '/profile', element: <Profile /> },
    { path: '/rooms', element: <Rooms /> },
    { path: '/solo', element: <Solo /> },
    { path: '/omok', element: <Omok /> },
    { path: '/omok/:pin', element: <Omok /> },
    { path: '/play/:pin', element: <Play /> },
    { path: '*', element: <Navigate to="/" replace /> },
  ],
}])

createRoot(document.getElementById('root')!).render(
  <StrictMode><SoundProvider><RouterProvider router={router} /></SoundProvider></StrictMode>,
)
