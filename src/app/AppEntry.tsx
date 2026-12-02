import { lazy, Suspense } from 'react'
import { isDeveloperLogsPath } from '../features/developer/developerLogs'

// 앱(편집기·그래프)은 로그인한 뒤에만 불러온다. 랜딩을 보는 방문자는 이 묶음을 받지 않는다.
const App = lazy(() => import('./App').then((m) => ({ default: m.App })))

const DeveloperDashboard = lazy(() =>
  import('../features/developer/DeveloperDashboard').then((m) => ({
    default: m.DeveloperDashboard,
  })),
)

/** AuthGate가 로그인·콜백 복귀를 마친 뒤 경로를 고른다. 일반 앱에는 개발자 진입점을 두지 않는다. */
export function AppEntry() {
  if (!isDeveloperLogsPath(window.location.pathname))
    return (
      <Suspense fallback={null}>
        <App />
      </Suspense>
    )
  return (
    <Suspense fallback={<p role="status">불러오는 중…</p>}>
      <DeveloperDashboard />
    </Suspense>
  )
}
