import { describe, expect, it } from 'vitest'
import { shouldShowLanding } from './landingRoute'

const base = { pathname: '/', error: null, hasReturnTo: false, loginRequested: false }

describe('shouldShowLanding', () => {
  it('로그인하지 않고 /에 온 방문자에게 랜딩을 보인다', () => {
    expect(shouldShowLanding(base)).toBe(true)
  })

  it('/login으로 들어오면 로그인 카드를 보인다', () => {
    expect(shouldShowLanding({ ...base, loginRequested: true })).toBe(false)
  })

  it('로그인 실패 이유가 있으면 로그인 카드를 보인다', () => {
    expect(shouldShowLanding({ ...base, error: '허용되지 않은 계정입니다.' })).toBe(false)
  })

  it('다른 화면(MCP 동의 등)으로 돌아가야 하면 로그인 카드를 보인다', () => {
    expect(shouldShowLanding({ ...base, hasReturnTo: true })).toBe(false)
    expect(shouldShowLanding({ ...base, pathname: '/developer/logs' })).toBe(false)
  })
})
