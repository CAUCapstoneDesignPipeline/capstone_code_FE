import type { Features } from '../api/features'

/** 가운데에 보이는 전체 그래프. null이면 노트 편집기 */
export type GraphMode = null | 'v1' | 'v2'

/** 전체 그래프 v2를 보는 중에 기능 플래그가 꺼졌을 때의 토스트 (설계서 4.1) */
export const GRAPH_V2_OFF_MESSAGE = '전체 그래프 v2가 꺼졌습니다'

/**
 * v2를 보는 중인데 기능 플래그가 켜져 있지 않은지. 받지 못한 경우(features가 없음)도 꺼진 것으로 본다 (설계서 5.1).
 * 다시 받다가 실패해도 react-query는 앞서 받은 값을 남기므로, 켜진 값을 받은 적이 있으면 돌려보내지 않는다.
 */
export function graphV2Lost(mode: GraphMode, features: Features | undefined): boolean {
  return mode === 'v2' && features?.graphV2Enabled !== true
}
