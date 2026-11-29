import { safeReturnTo } from '../auth/loginMessages'

/** BE가 연결 요청을 받으면 보내는 앱 주소 (BE #163: /oauth/consent?request=...) */
export const CONSENT_PATH = '/oauth/consent'

/**
 * 지금 연 주소가 연결 동의 화면이면 그 경로(+쿼리)를, 아니면 null.
 * 로그인 콜백(/auth/callback?returnTo=...)이면 로그인 뒤 돌아갈 곳을 본다.
 */
export function consentLocation(pathname: string, search: string): string | null {
  const target =
    pathname === '/auth/callback'
      ? safeReturnTo(new URLSearchParams(search).get('returnTo'))
      : pathname + search
  const path = target.split(/[?#]/, 1)[0]
  return path === CONSENT_PATH ? target : null
}

/** 동의 화면 주소에서 연결 요청 id를 꺼낸다. 없으면 null */
export function consentRequestId(location: string): string | null {
  const query = location.includes('?') ? location.slice(location.indexOf('?') + 1) : ''
  const id = new URLSearchParams(query).get('request')
  return id ? id : null
}
