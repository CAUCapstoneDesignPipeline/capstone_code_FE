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

/** 대시보드가 다루는 기능 플래그와 화면 이름 */
export const DEVELOPER_FEATURE_LABELS: Record<FeatureKey, string> = {
  graph_v2: '전체 그래프 v2',
}

/** 켜고 끌 때의 확인 문구 */
export function featureConfirmText(label: string, enabled: boolean): string {
  return enabled
    ? `모든 사용자에게 ${label}가 보입니다. 켤까요?`
    : `모든 사용자에게서 ${label}가 사라집니다. 보고 있던 사용자는 이전 전체 그래프로 돌아갑니다. 끌까요?`
}
