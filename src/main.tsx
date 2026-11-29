import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AppEntry } from './app/AppEntry'
import { queryClient } from './app/queryClient'
import { ToastProvider } from './components/Toast'
import { AuthGate } from './features/auth/AuthGate'
import '@fontsource/jetbrains-mono/400.css'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './index.css'
import './lib/theme'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthGate>
          <AppEntry />
        </AuthGate>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
