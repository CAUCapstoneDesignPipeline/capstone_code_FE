// 로그인하지 않은 방문자에게 로그인 카드 대신 랜딩을 보일지 정한다 (작업계획 4장 "위치", 9장 "로그인 화면").

interface LandingRouteInput {
  /** 지금 주소의 경로 */
  pathname: string
  /** 로그인 카드에 보일 실패 이유. 있으면 로그인 카드를 보인다 */
  error: string | null
  /** 로그인 뒤 돌아갈 다른 화면(예: MCP 연결 동의)이 정해져 있는지 */
  hasReturnTo: boolean
  /** 처음 연 주소가 /login이었는지. 로그인 카드는 /login에 남긴다 */
  loginRequested: boolean
}

export function shouldShowLanding({
  pathname,
  error,
  hasReturnTo,
  loginRequested,
}: LandingRouteInput): boolean {
  return pathname === '/' && !error && !hasReturnTo && !loginRequested
}
