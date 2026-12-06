// 기능 플래그 (전체 그래프 v2 설계서 5장).
//
// 계약: docs `api/openapi.yaml`의 `GET /features`, `GET /developer/features`, `PUT /developer/features/{key}`,
// 스키마 `Features`, `DeveloperFeature`. Galaxy·개발자 API처럼 공개 계약의 타입을 이곳에 둔다.
import { request } from './client'

/** 로그인 사용자에게 보일 기능. analogyEnabled·reminderEnabled만 계정에 따라 다르고 나머지는 모든 사용자에게 같다 */
export interface Features {
  /**
   * 비슷한 개념 추천(기능 플래그 analogy, docs #55, 팀 확인 전 제안)이 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 추천·그래프 응답의 kind·analogy도 이때만 온다
   */
  analogyEnabled?: boolean
  /**
   * 전에 배운 내용 알림(기능 플래그 reminder, docs #59, 팀 확인 전 제안)이 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 노트의 알림(`GET /notes/{noteId}/reminders`)은 이 값이 true인 계정에만 온다
   */
  reminderEnabled?: boolean
  /** 전체 그래프 v2 (기능 플래그 graph_v2). 꺼져 있으면 사이드바 항목이 없고 `GET /graph/bridges`는 404다 */
  graphV2Enabled: boolean
  /** 전체 그래프 v2의 다크 모드 3D 별 무리 배경 (기능 플래그 graph_v2_starfield). graph_v2와 따로 켜고 끈다 */
  graphV2StarfieldEnabled: boolean
  /** 전체 그래프 v2의 라이트 모드 모래알 배경 (기능 플래그 graph_v2_sand). graph_v2·graph_v2_starfield와 따로 켜고 끈다 */
  graphV2SandEnabled: boolean
}

/** 개발자 대시보드가 다루는 기능 플래그 이름 */
export type FeatureKey = 'graph_v2' | 'graph_v2_sand' | 'graph_v2_starfield'

/**
 * 비슷한 개념 추천 플래그 (docs #55, 팀 확인 전 제안). 꺼짐·개발자 계정만·전체의 세 단계라 켜고 끄는 스위치 하나인
 * FeatureKey(화면 이름표와 스위치 흐름이 이 키마다 하나씩 있다)에는 넣지 않고, 개발자 화면이 따로 그린다
 */
export type AnalogyFeatureKey = 'analogy'

/** 전에 배운 내용 알림 플래그 (docs #59, 팀 확인 전 제안). analogy와 같은 세 단계이고 따로 켜고 끈다 */
export type ReminderFeatureKey = 'reminder'

/** audience(범위)를 받는 플래그. 나머지 key에 audience를 보내면 400이다 */
export type AudienceFeatureKey = AnalogyFeatureKey | ReminderFeatureKey

/** PUT /developer/features/{key}에 보낼 수 있는 이름 */
export type DeveloperFeatureKey = FeatureKey | AudienceFeatureKey
/**
 * 켜졌을 때 적용되는 범위 (analogy·reminder에만 있다). developers는 개발자 계정만, all은 모든 사용자.
 * 꺼짐 = enabled false, 개발자 계정만 = enabled true + developers, 전체 = enabled true + all
 */
export type FeatureAudience = 'all' | 'developers'

/** 기능 플래그 하나 (개발자용) */
export interface DeveloperFeature {
  key: string
  enabled: boolean
  /** 켜졌을 때 적용되는 범위. 범위를 정할 수 있는 플래그(analogy·reminder)의 행에만 온다. 꺼져 있는 동안의 값은 늘 developers다 */
  audience?: FeatureAudience
  /** 마지막으로 바꾼 계정. 아직 아무도 바꾸지 않았거나 그 계정이 지워졌으면 null */
  updatedBy: { id: string; email: string | null } | null
  updatedAt: string
}

/** 비슷한 개념 추천이 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isAnalogyEnabled(features: Features | undefined): boolean {
  return features?.analogyEnabled === true
}

/** 전에 배운 내용 알림이 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isReminderEnabled(features: Features | undefined): boolean {
  return features?.reminderEnabled === true
}

export function getFeatures(signal?: AbortSignal) {
  return request<Features>('GET', '/features', { signal })
}

/** 개발자 계정이 아니면 403 FORBIDDEN */
export function listDeveloperFeatures(signal?: AbortSignal) {
  return request<{ features: DeveloperFeature[] }>('GET', '/developer/features', { signal })
}

/**
 * 기본은 모든 사용자에게 한꺼번에 적용된다. 바뀐 플래그를 돌려준다. 없는 key는 404 NOT_FOUND, 개발자 계정이 아니면 403 FORBIDDEN.
 * audience는 analogy·reminder에만 보낼 수 있다(다른 key에 보내면 400). 켤 때 보내지 않으면 저장된 값을 그대로 두고,
 * 끌 때(enabled=false)는 무엇을 보내도 서버가 developers로 되돌린다. 그래서 전체로 넓힐 때마다 audience: 'all'을 함께 보낸다
 */
export function setDeveloperFeature(
  key: DeveloperFeatureKey,
  enabled: boolean,
  audience?: FeatureAudience,
) {
  return request<DeveloperFeature>('PUT', `/developer/features/${encodeURIComponent(key)}`, {
    body: audience === undefined ? { enabled } : { enabled, audience },
  })
}
