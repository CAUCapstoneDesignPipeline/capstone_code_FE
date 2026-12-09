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
  /**
   * 찾은 연결 화면(기능 플래그 connections_home, docs #63, 팀 확인 전 제안)이 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 켜져 있으면 예시 노트 넣기와 분석 진행 현황을 쓸 수 있고
   * `GET /recommendations`에 noteCardLimit·checkRank가 온다
   */
  connectionsHomeEnabled?: boolean
  /**
   * 폴더 연결(기능 플래그 folder_link, docs #63, 팀 확인 전 제안)이 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 연결 만들기와 동기화는 이 값이 true인 계정에만 열린다
   */
  folderLinkEnabled?: boolean
  /**
   * 로그인 튜토리얼(기능 플래그 login_tutorial, FE #168, 팀 확인 전 제안)이 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 켜져 있으면 로그인 직후 예시 작업 공간을 열고
   * 계정 메뉴에 "튜토리얼 다시 보기"가 생긴다
   */
  loginTutorialEnabled?: boolean
  /**
   * 파일 변환(PDF 텍스트 가져오기, 서버 설정 capstone.conversion.enabled, docs #63, 팀 확인 전 제안)을 시작할 수 있는 서버다.
   * 계정이 아니라 서버를 따르고, 켜진 서버에서만 true로 온다. 없으면 PDF 가져오기 입구를 숨긴다
   */
  conversionEnabled?: boolean
  /**
   * 노트 안에서 찾기(기능 플래그 in_note_find, FE #171, docs #73, 팀 확인 전 제안)가 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 켜져 있으면 편집기에 커서가 있을 때 Ctrl+F/⌘F가
   * 편집기의 찾기 창을 연다. 꺼져 있으면 지금처럼 브라우저의 찾기가 뜬다
   */
  inNoteFindEnabled?: boolean
  /**
   * 필기 변환(기능 플래그 convert_handwriting, docs #73, 팀 확인 전 제안)이 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). true인 계정에만 `GET /conversion-usage`와
   * `POST /conversions`의 `handwritten: true`가 열린다. 가져오기 창은 `GET /conversion-usage`에 externalProvider가 있을 때만 "손으로 쓴 내용이 있나요?"를 묻는다
   */
  convertHandwritingEnabled?: boolean
  /**
   * 연결형 카드(기능 플래그 link_cards, docs #92, 팀 확인 전 제안)가 이 계정에 켜져 있다.
   * 켜져 있을 때만 true로 오고 꺼져 있으면 필드가 없다(없으면 false로 본다). 추천·그래프 응답의 kind=link 카드와 link·linkStatus는 이때만 온다.
   * 화면은 이 값을 따로 읽지 않고 응답에 온 카드 종류대로 그린다
   */
  linkCardsEnabled?: boolean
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

/**
 * 찾은 연결(connections_home)과 폴더 연결(folder_link) 플래그 (docs #63, 팀 확인 전 제안). analogy와 같은 세 단계이고 서로 따로 켜고 끈다
 */
export type ConnectionsFeatureKey = 'connections_home' | 'folder_link'

/** 로그인 튜토리얼 플래그 (FE #168, 팀 확인 전 제안). analogy와 같은 세 단계이고 따로 켜고 끈다 */
export type LoginTutorialFeatureKey = 'login_tutorial'

/** 노트 안에서 찾기 플래그 (docs #73, 팀 확인 전 제안). analogy와 같은 세 단계이고 따로 켜고 끈다 */
export type InNoteFindFeatureKey = 'in_note_find'

/** 필기 변환 플래그 (docs #73, 팀 확인 전 제안). analogy와 같은 세 단계이고 따로 켜고 끈다. 전체로 켜면 쪽 이미지가 외부 모델 회사로 나간다 */
export type ConvertHandwritingFeatureKey = 'convert_handwriting'

/** 연결형 카드 플래그 (docs #92, 팀 확인 전 제안). analogy와 같은 세 단계이고 따로 켜고 끈다. 처음 값은 꺼짐이다 */
export type LinkCardsFeatureKey = 'link_cards'

/** 개발자 화면의 세 단계 줄이 다루는 플래그. 나머지 key에 audience를 보내면 400이다 */
export type AudienceFeatureKey =
  | AnalogyFeatureKey
  | ReminderFeatureKey
  | ConnectionsFeatureKey
  | LoginTutorialFeatureKey
  | InNoteFindFeatureKey
  | ConvertHandwritingFeatureKey
  | LinkCardsFeatureKey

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
  /** 켜졌을 때 적용되는 범위. 범위를 정할 수 있는 플래그(analogy·reminder·connections_home·folder_link·login_tutorial·in_note_find·convert_handwriting·link_cards)의 행에만 온다. 꺼져 있는 동안의 값은 늘 developers다 */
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

/** 찾은 연결 화면이 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isConnectionsHomeEnabled(features: Features | undefined): boolean {
  return features?.connectionsHomeEnabled === true
}

/** 폴더 연결이 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isFolderLinkEnabled(features: Features | undefined): boolean {
  return features?.folderLinkEnabled === true
}

/** 로그인 튜토리얼이 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isLoginTutorialEnabled(features: Features | undefined): boolean {
  return features?.loginTutorialEnabled === true
}

/**
 * 분석 진행 현황·일괄 접수를 쓸 수 있다: 두 플래그 가운데 하나라도 켜져 있다
 * (둘 다 꺼진 계정은 두 요청이 404 NOT_FOUND다)
 */
export function canUseAnalysisBatch(features: Features | undefined): boolean {
  return isConnectionsHomeEnabled(features) || isFolderLinkEnabled(features)
}

/** 이 서버가 파일 변환을 시작할 수 있다. 아직 받지 못했거나 필드가 없으면 false라 PDF 가져오기 입구를 숨긴다 */
export function isConversionEnabled(features: Features | undefined): boolean {
  return features?.conversionEnabled === true
}

/** 노트 안에서 찾기가 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isInNoteFindEnabled(features: Features | undefined): boolean {
  return features?.inNoteFindEnabled === true
}

/** 필기 변환이 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false라 `GET /conversion-usage`도 부르지 않는다 */
export function isConvertHandwritingEnabled(features: Features | undefined): boolean {
  return features?.convertHandwritingEnabled === true
}

/** 연결형 카드가 이 계정에 켜져 있다. 아직 받지 못했거나 필드가 없으면(꺼짐·옛 서버) false다 */
export function isLinkCardsEnabled(features: Features | undefined): boolean {
  return features?.linkCardsEnabled === true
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
 * audience는 analogy·reminder·connections_home·folder_link·login_tutorial·in_note_find·convert_handwriting·link_cards에만 보낼 수 있다(다른 key에 보내면 400). 켤 때 보내지 않으면 저장된 값을 그대로 두고,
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
