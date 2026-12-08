import type { Features } from '../api/features'

/** 전체 그래프를 보는 중에 기능 플래그 graph_v2가 꺼졌을 때의 토스트 (설계서 4.1) */
export const GRAPH_OFF_MESSAGE = '전체 그래프가 꺼졌습니다'

/**
 * 그래프를 보는 중인데 기능 플래그가 켜져 있지 않은지. 받지 못한 경우(features가 없음)도 꺼진 것으로 본다 (설계서 5.1).
 * 다시 받다가 실패해도 react-query는 앞서 받은 값을 남기므로, 켜진 값을 받은 적이 있으면 돌려보내지 않는다.
 */
export function graphLost(graphOpen: boolean, features: Features | undefined): boolean {
  return graphOpen && features?.graphV2Enabled !== true
}
