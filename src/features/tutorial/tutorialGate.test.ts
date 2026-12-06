import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Features } from '../../api'
import { isLoginAction, type AuthKind, type RouteKind } from '../auth/authContext'
import { decideLoginTutorial, readNeverAgain, writeNeverAgain } from './tutorialGate'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

const base: Features = {
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}
const on: Features = { ...base, loginTutorialEnabled: true }

/** AuthGate가 지나는 상태들에서 로그인 직후 신호가 몇 번 서는지 */
function signals(route: RouteKind, kinds: AuthKind[]): number {
  let count = 0
  for (let i = 1; i < kinds.length; i++) {
    if (kinds[i] !== kinds[i - 1] && isLoginAction(kinds[i - 1], kinds[i], route)) count++
  }
  return count
}

/** 신호가 있으면 튜토리얼을 여는지 (플래그가 켜져 있고 "다시 보지 않기"가 아닌 계정) */
const opens = (signalCount: number) =>
  decideLoginTutorial({
    loginAction: signalCount > 0,
    features: on,
    neverAgain: false,
    featuresFailed: false,
  }).open

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('언제 여는가 (제안서 4.4 표)', () => {
  it('처음 로그인: 구글 로그인을 마치고 돌아온 창에서 열린다', () => {
    expect(signals('callback', ['loading', 'signedIn'])).toBe(1)
    expect(opens(1)).toBe(true)
  })

  it('로그아웃했다가 다시 로그인: 로그인 화면을 거치면 열린다 (구글은 돌아온 창, 개발용 로그인은 이 창)', () => {
    // 로그아웃 → 로그인 화면 → 개발용 로그인 (페이지 이동 없음)
    expect(signals('app', ['loading', 'signedIn', 'signedOut', 'signedIn'])).toBe(1)
    // 구글 로그인은 페이지를 옮겨 돌아온다
    expect(signals('callback', ['loading', 'signedIn'])).toBe(1)
  })

  it('로그인 만료 뒤 다시 로그인: 로그인 화면에서 시작하면 열린다', () => {
    // 앱을 열었더니 만료되어 로그인 화면 → 다시 로그인
    expect(signals('app', ['loading', 'signedOut', 'signedIn'])).toBe(1)
    expect(signals('loginError', ['signedOut', 'signedIn'])).toBe(1)
  })

  it('로그인된 채로 새로 고침하거나 탭을 다시 엶: 열리지 않는다', () => {
    expect(signals('app', ['loading', 'signedIn'])).toBe(0)
    expect(opens(0)).toBe(false)
  })

  it('작업 중 만료되어 팝업으로 다시 로그인: 열리지 않는다', () => {
    // 앱 창은 로그인 상태 그대로(expired만 바뀜) 새 토큰을 받는다. 팝업 창은 알리고 닫혀 상태가 바뀌지 않는다
    expect(signals('app', ['loading', 'signedIn', 'signedIn', 'signedIn'])).toBe(0)
    expect(isLoginAction('signedIn', 'signedIn', 'callback')).toBe(false)
    expect(signals('callback', ['loading'])).toBe(0)
  })

  it('토큰 자동 갱신은 신호를 세우지 않는다', () => {
    expect(isLoginAction('signedIn', 'signedIn', 'app')).toBe(false)
    expect(isLoginAction('signedIn', 'signedOut', 'callback')).toBe(false)
  })
})

describe('여는 판정', () => {
  it('플래그가 꺼졌거나 필드가 없으면 열지 않고 신호를 쓴다', () => {
    expect(
      decideLoginTutorial({
        loginAction: true,
        features: base,
        neverAgain: false,
        featuresFailed: false,
      }),
    ).toEqual({
      open: false,
      keepSignal: false,
    })
    expect(
      decideLoginTutorial({
        loginAction: true,
        features: { ...base, loginTutorialEnabled: false },
        featuresFailed: false,
        neverAgain: false,
      }).open,
    ).toBe(false)
  })

  it('기능 플래그를 받기 전에는 판정을 미루고 신호를 남긴다', () => {
    expect(
      decideLoginTutorial({
        loginAction: true,
        features: undefined,
        neverAgain: false,
        featuresFailed: false,
      }),
    ).toEqual({ open: false, keepSignal: true })
  })

  it('첫 조회가 실패로 끝나면 열지 않고 신호를 쓴다: 나중에 다시 받아 켜진 값이 와도 쓰던 노트 위에 열리지 않는다', () => {
    let loginAction = signals('callback', ['loading', 'signedIn']) > 0
    // 받는 중(다시 시도 포함)에는 기다린다
    expect(
      decideLoginTutorial({
        loginAction,
        features: undefined,
        featuresFailed: false,
        neverAgain: false,
      }).keepSignal,
    ).toBe(true)
    // 실패로 끝났다
    const d = decideLoginTutorial({
      loginAction,
      features: undefined,
      featuresFailed: true,
      neverAgain: false,
    })
    expect(d).toEqual({ open: false, keepSignal: false })
    loginAction = d.keepSignal
    // 몇 분 뒤 창에 돌아와 다시 받기가 성공해도 열리지 않는다
    expect(
      decideLoginTutorial({ loginAction, features: on, featuresFailed: false, neverAgain: false })
        .open,
    ).toBe(false)
    // 받은 값이 있으면 그 뒤의 실패(다시 받기 실패)는 보지 않는다
    expect(
      decideLoginTutorial({
        loginAction: true,
        features: on,
        featuresFailed: true,
        neverAgain: false,
      }),
    ).toEqual({ open: true, keepSignal: false })
  })

  it('신호는 한 번만 쓰인다: 쓰고 나면 같은 로그인에서 다시 열리지 않는다', () => {
    let loginAction = signals('callback', ['loading', 'signedIn']) > 0
    // 플래그를 받기 전: 기다린다
    let d = decideLoginTutorial({
      loginAction,
      features: undefined,
      neverAgain: false,
      featuresFailed: false,
    })
    expect(d.keepSignal).toBe(true)
    // 플래그가 오면 열고 신호를 쓴다
    d = decideLoginTutorial({ loginAction, features: on, neverAgain: false, featuresFailed: false })
    expect(d).toEqual({ open: true, keepSignal: false })
    loginAction = d.keepSignal
    // 플래그를 다시 받거나 토큰이 갱신돼도 열리지 않는다
    expect(
      decideLoginTutorial({ loginAction, features: on, neverAgain: false, featuresFailed: false })
        .open,
    ).toBe(false)
    expect(signals('callback', ['signedIn', 'signedIn'])).toBe(0)
  })

  it('"다시 보지 않기" 뒤 재로그인하면 열리지 않는다. 로그아웃해도 사용자별로 남는다', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    expect(readNeverAgain('u1')).toBe(false)
    writeNeverAgain('u1')
    // 로그아웃 → 다시 로그인 (로그아웃은 저장소를 지우지 않는다)
    const loginAction = signals('app', ['signedIn', 'signedOut', 'signedIn']) > 0
    expect(loginAction).toBe(true)
    expect(
      decideLoginTutorial({
        loginAction,
        features: on,
        neverAgain: readNeverAgain('u1'),
        featuresFailed: false,
      }).open,
    ).toBe(false)
    // 다른 사용자는 그대로 열린다
    expect(
      decideLoginTutorial({
        loginAction,
        features: on,
        neverAgain: readNeverAgain('u2'),
        featuresFailed: false,
      }).open,
    ).toBe(true)
  })

  it('저장소를 못 쓰면 던지지 않고 고르지 않은 것으로 본다', () => {
    const throwing = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: throwing, setItem: throwing })
    expect(() => writeNeverAgain('u1')).not.toThrow()
    expect(readNeverAgain('u1')).toBe(false)
  })
})
