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
  /**
   * 방금 로그인 동작을 했다 (구글 로그인을 마치고 돌아왔거나 로그인 화면에서 로그인했다).
   * 새로 고침·저장된 로그인으로 조용히 들어옴·만료 뒤 팝업 재로그인·토큰 갱신에서는 서지 않는다.
   * 한 번 쓰면 consumeLoginAction으로 지운다
   */
  loginAction?: boolean
  consumeLoginAction?: () => void
}

/** AuthGate가 화면 상태를 옮길 때 (loading은 처음 주소를 읽고 refresh를 기다리는 중) */
export type AuthKind = 'loading' | 'signedOut' | 'signedIn'
/** 처음 연 주소의 종류. callback은 구글 로그인을 마치고 돌아온 주소다 */
export type RouteKind = 'app' | 'callback' | 'loginError'

/**
 * 이 상태 변화가 "로그인 동작 직후"인지.
 * - 로그인 화면(signedOut)을 거쳐 로그인했다: 개발용 로그인, 만료 뒤 전체 화면에서 다시 로그인
 * - 구글 로그인을 마치고 돌아온 창(callback)에서 처음 로그인 상태가 됐다
 * 저장된 로그인으로 들어온 것(app), 이미 로그인한 채의 갱신·팝업 재로그인(signedIn → signedIn)은 아니다.
 * 팝업 창은 앱 창에 알리고 닫히므로 상태가 바뀌지 않는다
 */
export function isLoginAction(prev: AuthKind, next: AuthKind, route: RouteKind): boolean {
  if (next !== 'signedIn' || prev === 'signedIn') return false
  return prev === 'signedOut' || route === 'callback'
}

export const AuthContext = createContext<AuthContextValue | null>(null)

/** AuthGate 안에서만 쓴다 (로그인한 뒤에만 그려지므로 user가 항상 있다) */
export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth는 AuthGate 안에서만 쓸 수 있습니다.')
  return value
}
