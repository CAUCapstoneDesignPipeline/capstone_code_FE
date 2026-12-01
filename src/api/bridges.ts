// 전체 그래프 v2: 받아들인 추천이 이은 주제 (설계서 6장).
//
// 계약: docs `api/openapi.yaml`의 `GET /graph/bridges`, 스키마 `BridgeGraph`. 포함 규칙은 docs `api/rules.md`의 "전체 그래프 v2 연결".
// 기능 플래그 graph_v2가 꺼져 있으면 404 NOT_FOUND다.
import { request } from './client'
import type { ExternalKnowledge, RecommendationEvidence } from './types'

/** 미분류를 가리키는 주제 id (`BridgeTopicRef.id`). Galaxy의 UNASSIGNED_TOPIC_ID와 같은 값이다 */
export const BRIDGE_UNASSIGNED_ID = 'none'

/** 주제 하나에 닿은 연결 수. 자르기(500개) 전의 전체를 센다 */
export interface BridgeTopicCounts {
  /** 이 주제와 모든 하위 주제의 노트 수 (노드 크기) */
  noteCount: number
  /** 한쪽 근거만 이 주제에 있는 연결 수 */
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

export type BridgeStatus = 'understood' | 'confused'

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
}

export interface BridgeSummary {
  /** "이해함" 연결 수 (주제 안 연결 포함) */
  understood: number
  /** "이해 안 됨" 연결 수 (주제 안 연결 포함) */
  confused: number
  /** "알고 있던 내용"으로 답해 그리지 않는 추천 수 */
  known: number
  /** 근거가 사라져 그리지 않는 추천 수 */
  evidenceLost: number
}

export interface BridgeGraph {
  topics: BridgeTopic[]
  /** 미분류의 수 */
  unassigned: BridgeTopicCounts
  /** answeredAt 최신순, 최대 500개 */
  bridges: Bridge[]
  summary: BridgeSummary
}

export function getBridgeGraph(signal?: AbortSignal): Promise<BridgeGraph> {
  return request('GET', '/graph/bridges', { signal })
}
