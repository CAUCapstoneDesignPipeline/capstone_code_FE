// 전체 그래프 v2: 추천이 이은 주제 (설계서 6장). 답한 추천은 연결, 답 대기 추천은 주제 쌍별 개수(pending)다.
//
// 계약: docs `api/openapi.yaml`의 `GET /graph/bridges`, 스키마 `BridgeGraph`. 포함 규칙은 docs `api/rules.md`의 "전체 그래프 v2 연결".
// 기능 플래그 graph_v2가 꺼져 있으면 404 NOT_FOUND다.
import { request } from './client'
import type {
  ExternalKnowledge,
  RecommendationAnalogy,
  RecommendationEvidence,
  RecommendationKind,
  RecommendationLink,
} from './types'

/** 미분류를 가리키는 주제 id (`BridgeTopicRef.id`). Galaxy의 UNASSIGNED_TOPIC_ID와 같은 값이다 */
export const BRIDGE_UNASSIGNED_ID = 'none'

/** 주제 하나에 닿은 연결 수. 자르기(500개) 전의 전체를 센다 */
export interface BridgeTopicCounts {
  /** 이 주제와 모든 하위 주제의 노트 수 (노드 크기) */
  noteCount: number
  /** 한쪽 근거만 이 주제에 있는 연결 수 (답한 연결만) */
  crossCount: number
  /** 두 근거가 모두 이 주제에 있는 연결 수 (노드의 숫자 배지) */
  internalCount: number
  /** crossCount + internalCount 가운데 "이해 안 됨" 수 */
  confusedCount: number
}

/** 최상위 주제. 연결이 없어도 온다. 사이드바와 같은 순서 */
export interface BridgeTopic extends BridgeTopicCounts {
  id: string
  name: string
}

/** 근거 노트가 지금 속한 최상위 주제. 미분류면 id는 'none', name은 '미분류' */
export interface BridgeTopicRef {
  id: string
  name: string
}

export interface BridgeSide {
  topic: BridgeTopicRef
  evidence: RecommendationEvidence
}

/** 답한 종류. known은 "알고 있던 내용"이다 */
export type BridgeStatus = 'understood' | 'confused' | 'known'

/** 답한 추천 하나 */
export interface Bridge {
  /** 추천 id (Recommendation.id) */
  id: string
  revision: number
  status: BridgeStatus
  /** status를 정한 답의 시각 (RFC 3339 UTC) */
  answeredAt: string
  conclusion: string
  relatedKeywords: string[]
  /** 가장 새 결과를 낸 작업이 요청한 노트의 근거 */
  a: BridgeSide
  /** 다른 노트의 근거 */
  b: BridgeSide
  externalKnowledge: ExternalKnowledge | null
  /** a.topic.id와 b.topic.id가 다르면 true */
  crossTopic: boolean
  /** 근거 문장이 지금 본문에 하나라도 없다 (근거 소실). 지우지 않고 남긴다 */
  evidenceLost: boolean
  /**
   * 추천 종류 (docs #55·#92, 팀 확인 전 제안). 비슷한 개념 추천이나 연결형 카드가 이 계정에 켜져 있을 때만 온다. 없으면 conclusion이다
   */
  kind?: RecommendationKind
  /** kind=analogy인 연결에만 온다. A·B는 이 연결의 a·b와 같은 쪽이고, conclusion은 공통 발상이다 */
  analogy?: RecommendationAnalogy
  /** kind=link인 연결에만 온다 (docs #92). 이때 externalKnowledge는 첫 웹 출처다 */
  link?: RecommendationLink
}

/** 답 대기 추천이 이을 주제 쌍과 그 수 (확인 전 연결). 결론은 오지 않는다. a.id <= b.id */
export interface BridgePending {
  a: BridgeTopicRef
  b: BridgeTopicRef
  count: number
  /** a.id와 b.id가 다르면 true. false면 한 주제 안이다 */
  crossTopic: boolean
}

/** 근거 노트와 그 노트가 지금 속한 최상위 주제 */
export interface BridgeNoteRef {
  noteId: string
  noteTitle: string
  topic: BridgeTopicRef
}

/** 답 대기 추천이 이을 두 근거 노트와 그 수 (주장 단위). 결론은 오지 않는다. a.noteId <= b.noteId */
export interface BridgePendingNotes {
  a: BridgeNoteRef
  b: BridgeNoteRef
  count: number
}

export interface BridgeSummary {
  /** "이해함" 연결 수 (주제 안 연결 포함) */
  understood: number
  /** "이해 안 됨" 연결 수 (주제 안 연결 포함) */
  confused: number
  /** "알고 있던 내용" 연결 수 */
  known: number
  /** 근거 문장을 잃은 답한 추천 수 (근거 노트가 지워져 그리지 못한 것 포함) */
  evidenceLost: number
  /** 답 대기 추천 수 (pending의 count 합) */
  pending: number
}

export interface BridgeGraph {
  topics: BridgeTopic[]
  /** 미분류의 수 */
  unassigned: BridgeTopicCounts
  /** answeredAt 최신순, 최대 500개 */
  bridges: Bridge[]
  /** 답 대기 추천의 주제 쌍별 수 */
  pending: BridgePending[]
  /**
   * 답 대기 추천의 노트 쌍별 수 (BE #202). 주제를 펼쳐 이어진 노트를 그릴 때 쓴다.
   * 이 값이 없는 예전 응답이면 확인 전 연결은 주제 단계로만 그린다
   */
  pendingNotes?: BridgePendingNotes[]
  summary: BridgeSummary
}

export function getBridgeGraph(signal?: AbortSignal): Promise<BridgeGraph> {
  return request('GET', '/graph/bridges', { signal })
}
