import { createContext, useContext } from 'react'
import type { Me } from '../../api'

export interface AuthContextValue {
  user: Me
  logout: () => Promise<void>
  /**
   * 탈퇴가 끝났다 (POST /account/delete 204). 서버가 이미 세션을 없앴으므로 로그아웃 요청 없이
   * 메모리의 토큰과 캐시를 지우고 로그인 전 화면으로 간다. "로그인이 만료되었습니다"는 띄우지 않는다
   */
  accountDeleted: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

/** AuthGate 안에서만 쓴다 (로그인한 뒤에만 그려지므로 user가 항상 있다) */
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth는 AuthGate 안에서만 쓸 수 있습니다.')
  return value
}
