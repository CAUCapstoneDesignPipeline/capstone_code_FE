// 개발자 대시보드의 "기능 설정" (전체 그래프 v2 설계서 5.4). 스위치를 누르고 확인하고 저장하는 흐름을 순수 함수로 둔다.
import type { FeatureKey } from '../../api/features'

/** 스위치 흐름. 스위치 자체는 언제나 서버 값을 보인다 (낙관적 갱신을 하지 않는다) */
export interface FeatureSwitchState {
  /** 확인 창을 띄운 바꿀 값. 확인 창이 없으면 null */
  confirming: boolean | null
  /** 저장 요청 중인 값 */
  saving: boolean | null
  /** 마지막 저장 실패 문구 */
  error: string | null
}

export type FeatureSwitchAction =
  | { type: 'request'; enabled: boolean }
  | { type: 'cancel' }
  | { type: 'confirm' }
  | { type: 'saved' }
  | { type: 'failed'; message: string }

export const initialFeatureSwitch: FeatureSwitchState = {
  confirming: null,
  saving: null,
  error: null,
}

export function featureSwitchReducer(
  state: FeatureSwitchState,
  action: FeatureSwitchAction,
): FeatureSwitchState {
  switch (action.type) {
    case 'request':
      // 저장 중에는 다시 묻지 않는다
      return state.saving !== null ? state : { ...state, confirming: action.enabled }
    case 'cancel':
      return state.saving !== null ? state : { ...state, confirming: null }
    case 'confirm':
      return state.confirming === null
        ? state
        : { confirming: null, saving: state.confirming, error: null }
    case 'saved':
      return initialFeatureSwitch
    case 'failed':
      return { confirming: null, saving: null, error: action.message }
  }
}

/** 대시보드가 다루는 기능 플래그와 화면 이름. 이 순서로 보인다 */
export const DEVELOPER_FEATURE_LABELS: Record<FeatureKey, string> = {
  graph_v2: '전체 그래프 v2',
  graph_v2_sand: '전체 그래프 v2 모래알 배경',
  graph_v2_starfield: '전체 그래프 v2 별 무리 배경',
}

export const DEVELOPER_FEATURE_KEYS = Object.keys(DEVELOPER_FEATURE_LABELS) as FeatureKey[]

/** 받침이 있으면 '을', 없으면 '를'. 한글로 끝나지 않으면 읽는 소리를 알 수 없어 '를'로 둔다 */
export function objectParticle(word: string): '을' | '를' {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  if (code < 0 || code > 11171) return '를'
  return code % 28 === 0 ? '를' : '을'
}

/** 켜고 끌 때의 확인 문구 */
export function featureConfirmText(key: FeatureKey, enabled: boolean): string {
  if (key === 'graph_v2_sand') {
    return enabled
      ? '모든 사용자의 라이트 모드 전체 그래프 v2 배경이 모래알로 바뀝니다. 켤까요?'
      : '모든 사용자의 라이트 모드 전체 그래프 v2 배경이 2D 배경으로 돌아갑니다. 끌까요?'
  }
  if (key === 'graph_v2_starfield') {
    return enabled
      ? '모든 사용자의 다크 모드 전체 그래프 v2 배경이 3D 별 무리로 바뀝니다. 켤까요?'
      : '모든 사용자의 전체 그래프 v2 배경이 2D 배경으로 돌아갑니다. 끌까요?'
  }
  const label = DEVELOPER_FEATURE_LABELS[key]
  return enabled
    ? `모든 사용자에게 ${label}가 보입니다. 켤까요?`
    : `모든 사용자에게서 ${label}가 사라집니다. 보고 있던 사용자는 이전 전체 그래프로 돌아갑니다. 끌까요?`
}

/** 플래그마다 따로 도는 스위치 흐름 */
export type FeatureSwitchStates = Record<FeatureKey, FeatureSwitchState>

export const initialFeatureSwitches = Object.fromEntries(
  DEVELOPER_FEATURE_KEYS.map((key) => [key, initialFeatureSwitch]),
) as FeatureSwitchStates

export function featureSwitchesReducer(
  states: FeatureSwitchStates,
  { key, action }: { key: FeatureKey; action: FeatureSwitchAction },
): FeatureSwitchStates {
  const next = featureSwitchReducer(states[key], action)
  return next === states[key] ? states : { ...states, [key]: next }
}
