import { lazy, Suspense } from 'react'
import { App } from './App'
import { isDeveloperLogsPath } from '../features/developer/developerLogs'

const DeveloperDashboard = lazy(() =>
  import('../features/developer/DeveloperDashboard').then((m) => ({
    default: m.DeveloperDashboard,
  })),
)

/** AuthGate가 로그인·콜백 복귀를 마친 뒤 경로를 고른다. 일반 앱에는 개발자 진입점을 두지 않는다. */
export function AppEntry() {
  if (!isDeveloperLogsPath(window.location.pathname)) return <App />
  return (
    <Suspense fallback={<p role="status">불러오는 중…</p>}>
      <DeveloperDashboard />
    </Suspense>
  )
}
