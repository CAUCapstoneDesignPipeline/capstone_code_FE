import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppEntry } from './app/AppEntry'
import { queryClient } from './app/queryClient'
import { ToastProvider } from './components/Toast'
import { AuthGate } from './features/auth/AuthGate'
import { ConsentScreen } from './features/oauth/ConsentScreen'
import { consentLocation, consentRequestId } from './features/oauth/consentRoute'
import '@fontsource/jetbrains-mono/400.css'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './index.css'
import './lib/theme'

// 원격 MCP 연결 동의 화면(FE #54)이면 앱 대신 그 화면을 그린다. 로그인 안 됐으면 로그인한 뒤 같은 주소로 돌아온다.
const consent = consentLocation(window.location.pathname, window.location.search)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthGate returnTo={consent ?? undefined}>
          {consent ? <ConsentScreen requestId={consentRequestId(consent)} /> : <AppEntry />}
        </AuthGate>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
