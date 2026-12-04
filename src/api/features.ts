// 기능 플래그 (전체 그래프 v2 설계서 5장).
//
// 계약: docs `api/openapi.yaml`의 `GET /features`, `GET /developer/features`, `PUT /developer/features/{key}`,
// 스키마 `Features`, `DeveloperFeature`. Galaxy·개발자 API처럼 공개 계약의 타입을 이곳에 둔다.
import { request } from './client'

/** 로그인 사용자에게 보일 기능. 값은 모든 사용자에게 같다 */
export interface Features {
  /** 전체 그래프 v2 (기능 플래그 graph_v2). 꺼져 있으면 사이드바 항목이 없고 `GET /graph/bridges`는 404다 */
  graphV2Enabled: boolean
  /** 전체 그래프 v2의 다크 모드 3D 별 무리 배경 (기능 플래그 graph_v2_starfield). graph_v2와 따로 켜고 끈다 */
  graphV2StarfieldEnabled: boolean
  /** 전체 그래프 v2의 라이트 모드 모래알 배경 (기능 플래그 graph_v2_sand). graph_v2·graph_v2_starfield와 따로 켜고 끈다 */
  graphV2SandEnabled: boolean
}

/** 개발자 대시보드가 다루는 기능 플래그 이름 */
export type FeatureKey = 'graph_v2' | 'graph_v2_sand' | 'graph_v2_starfield'

/** 기능 플래그 하나 (개발자용) */
export interface DeveloperFeature {
  key: string
  enabled: boolean
  /** 마지막으로 바꾼 계정. 아직 아무도 바꾸지 않았거나 그 계정이 지워졌으면 null */
  updatedBy: { id: string; email: string | null } | null
  updatedAt: string
}

export function getFeatures(signal?: AbortSignal) {
  return request<Features>('GET', '/features', { signal })
}

/** 개발자 계정이 아니면 403 FORBIDDEN */
export function listDeveloperFeatures(signal?: AbortSignal) {
  return request<{ features: DeveloperFeature[] }>('GET', '/developer/features', { signal })
}

/** 모든 사용자에게 한꺼번에 적용된다. 바뀐 플래그를 돌려준다. 없는 key는 404 NOT_FOUND, 개발자 계정이 아니면 403 FORBIDDEN */
export function setDeveloperFeature(key: FeatureKey, enabled: boolean) {
  return request<DeveloperFeature>('PUT', `/developer/features/${encodeURIComponent(key)}`, {
    body: { enabled },
  })
}
