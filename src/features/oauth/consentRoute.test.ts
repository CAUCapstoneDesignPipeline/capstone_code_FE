import { describe, expect, it } from 'vitest'
import { consentLocation, consentRequestId } from './consentRoute'

describe('consentLocation', () => {
  it('동의 화면 주소를 그대로 돌려준다', () => {
    expect(consentLocation('/oauth/consent', '?request=abc')).toBe('/oauth/consent?request=abc')
  })

  it('로그인 콜백이면 돌아갈 곳을 본다', () => {
    const returnTo = encodeURIComponent('/oauth/consent?request=abc')
    expect(consentLocation('/auth/callback', `?returnTo=${returnTo}`)).toBe(
      '/oauth/consent?request=abc',
    )
    expect(consentLocation('/auth/callback', '?returnTo=%2F')).toBeNull()
    expect(
      consentLocation('/auth/callback', '?returnTo=%2F%2Fevil.example%2Foauth%2Fconsent'),
    ).toBeNull()
  })

  it('다른 경로는 동의 화면이 아니다', () => {
    expect(consentLocation('/', '')).toBeNull()
    expect(consentLocation('/oauth/consent/extra', '?request=abc')).toBeNull()
    expect(consentLocation('/oauth/consentx', '')).toBeNull()
  })
})

describe('consentRequestId', () => {
  it('request 값을 꺼낸다', () => {
    expect(consentRequestId('/oauth/consent?request=a-b_c')).toBe('a-b_c')
    expect(consentRequestId('/oauth/consent')).toBeNull()
    expect(consentRequestId('/oauth/consent?request=')).toBeNull()
  })
})
