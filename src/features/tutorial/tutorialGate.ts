// 로그인 튜토리얼을 열지 정한다 (제안서 4.4). 판정은 순수 함수이고, "다시 보지 않기"만 브라우저에 저장한다.
import { createContext } from 'react'
import { isLoginTutorialEnabled, type Features } from '../../api'

export interface LoginTutorialInput {
  /** 로그인 동작 직후 신호가 아직 남아 있다 */
  loginAction: boolean
  /** GET /features. 아직 받지 못했으면 undefined */
  features: Features | undefined
  /** GET /features의 첫 조회가 (다시 시도까지) 실패로 끝났다. 받은 값이 있으면 보지 않는다 */
  featuresFailed: boolean
  /** 이 브라우저에서 이 사용자가 "다시 보지 않기"를 골랐다 */
  neverAgain: boolean
}

export interface LoginTutorialDecision {
  open: boolean
  /** 신호를 남겨 둔다. 기능 플래그를 받기 전에는 판정을 미루고 신호를 잃지 않는다 */
  keepSignal: boolean
}

/**
 * 로그인 직후 신호로 튜토리얼을 열지. 플래그가 도착해 true이고 "다시 보지 않기"가 아닐 때만 연다.
 * 플래그를 받은 뒤에는 열든 말든 신호를 쓴다 (나중에 플래그가 켜져도 작업 중에 열리지 않게).
 * 첫 조회가 실패로 끝나도 신호를 쓰고 열지 않는다 (나중에 다시 받는 순간 쓰던 노트 위에 열리지 않게)
 */
export function decideLoginTutorial(input: LoginTutorialInput): LoginTutorialDecision {
  if (!input.loginAction) return { open: false, keepSignal: false }
  if (input.features === undefined) return { open: false, keepSignal: !input.featuresFailed }
  return {
    open: isLoginTutorialEnabled(input.features) && !input.neverAgain,
    keepSignal: false,
  }
}

// 사용자별로 기억한다. 로그아웃해도 지우지 않는다 (discoverFold와 같은 모양)
const neverAgainKey = (userId: string) => `capstone.tutorial.neverAgain.${userId}`

export function readNeverAgain(userId: string): boolean {
  try {
    return localStorage.getItem(neverAgainKey(userId)) === '1'
  } catch {
    // 저장소를 못 쓰면 고르지 않은 것으로 본다
    return false
  }
}

export function writeNeverAgain(userId: string) {
  try {
    localStorage.setItem(neverAgainKey(userId), '1')
  } catch {
    // 저장하지 못하면 이번 로그인 동안만 열리지 않는다
  }
}

/** 계정 메뉴의 "튜토리얼 다시 보기". 플래그가 켜진 계정에서만 App이 값을 준다 (null이면 항목이 없다) */
export const TutorialReplayContext = createContext<(() => void) | null>(null)
