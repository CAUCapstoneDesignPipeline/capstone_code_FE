// 주제(폴더) 단위 키워드 그래프 — Galaxy 그래프 (FE #44, BE #143).
//
// 계약: docs `api/openapi.yaml`의 `GET /graph/topics`, `GET /graph/topics/{topicId}`, 스키마 `TopicGraph` (docs PR #29, #30).
// 키워드가 바로 속한 주제, 선을 합치는 규칙, "이해 안 됨"(confused)을 세는 규칙은 계약의 `TopicGraph` 설명에 있다.
// BE가 이 경로를 주지 않으면(404 NOT_FOUND) 그래프 화면은 페이지 그래프로 돌아간다 (GraphView).
import { request } from './client'
import type { GraphSearchPathStep } from './graphSearch'
import type { Recommendation } from './types'

/** 이 단계에 보이는 하위 주제 (큰 원). 같은 부모 안의 sortOrder 순으로 온다 */
export interface TopicGraphTopic {
  id: string
  name: string
  /** 그 주제와 모든 하위 주제의 키워드 수 (노드 크기) */
  keywordCount: number
  /** 하위 주제가 있는지 */
  hasChildren: boolean
  /** 바로 아래 하위 주제 수 ("하위 주제 2") */
  childTopicCount: number
  /** 그 주제(하위 포함) 안에 추천으로 들어온 지식(origin=generated)이 있는지. 노드에 작은 점 */
  hasRecommended: boolean
  /** 그 주제(하위 포함) 안에 "이해 안 됨"(confused=true) 키워드가 있는지. 화면 표시는 #49 */
  hasConfused: boolean
}

/** 키워드에 연결된 문서(노트) */
export interface TopicGraphDocument {
  noteId: string
  title: string
}

/** 이 주제에 바로 속한 키워드 (작은 점). 대표 표기 순으로 온다 */
export interface TopicGraphKeyword {
  /** 같은 사용자의 같은 키워드면 요청마다 같은 값 */
  id: string
  label: string
  /** 개념(설명) 수 (노드 크기) */
  conceptCount: number
  /** extracted = 노트에서 뽑음, generated = 추천을 "이해함"으로 받아 들어옴 (◆, recommended 색) */
  origin: 'extracted' | 'generated'
  /** 바로 속한 주제. 미분류면 null. FE는 이 값이 지금 주제인 키워드만 그린다 (하위 주제의 키워드 제외) */
  topicId: string | null
  /** "이해가 안 됨"으로 답한 추천의 경로 키워드인지 (규칙은 계약의 TopicGraph 설명). 화면 표시는 #49 */
  confused: boolean
  /** 키워드가 나온 문서(제목 순, 다른 주제의 노트 포함). 키워드를 누르면 보인다 */
  documents: TopicGraphDocument[]
  /**
   * 다른 주제 키워드(손님)인지 (docs #33 · BE #157/#171). true면 home이 지금 주제의 하위 트리 밖이고,
   * 이 단계에 바로 속한 키워드와 관계(relation)가 있어 함께 내려온다. 관계 수가 많은 순으로 최대 20개.
   * 계약에서는 필수지만 이전 BE와도 동작하도록 선택으로 두고, 없으면 false로 본다. 읽을 때는 isGuestKeyword
   */
  external?: boolean
  /**
   * 바로 속한 주제까지의 경로 (최상위부터, GraphSearch.path와 같은 모양, docs #33). 모든 키워드에 오지만 FE는 손님에만 쓴다.
   * 미분류면 [{ id: 'none', name: '미분류' }]. 읽을 때는 keywordHomePath
   */
  homePath?: GraphSearchPathStep[]
  /**
   * 계약 반영 전 가정 (BE #170): origin=generated인 지식의 이해 상태. confused = "이해가 안 됨"으로 답한 지식(◇),
   * understood = "이해함"(◆). 그 밖의 키워드는 null 또는 없음. 읽을 때는 keywordUnderstanding을 쓴다
   */
  understanding?: 'understood' | 'confused' | null
  /**
   * 계약 반영 전 가정 (BE #170에 추가 요청할 값): 이 지식을 만든 추천. ◇를 누르면 이 추천으로 챗봇(W3-03)을 연다.
   * 계약에는 추천 하나를 id로 받는 경로가 없어 내용째 받는다고 가정했다. 읽을 때는 keywordRecommendation
   */
  recommendation?: Recommendation | null
}

/**
 * 선의 근거 문장 하나 (docs #33 `EdgeEvidence`). 추천 근거(RecommendationEvidence)와 같은 모양이라
 * 노트를 열고 그 문장을 강조하는 데(W3-12) 그대로 쓴다
 */
export interface TopicGraphEdgeEvidence {
  noteId: string
  noteTitle: string
  /** 근거를 고른 시점의 노트 version (지금 version과 다르면 강조하지 않는다) */
  noteVersion: number
  startOffset: number
  endOffset: number
  quote: string
}

/** 노드 사이 연결 (키워드–키워드, 키워드–주제, 주제–주제). 방향 없음 */
export interface TopicGraphEdge {
  sourceId: string
  targetId: string
  /** 이 선으로 합쳐진 관계 수 (docs #33). 계약에서는 필수, 이전 BE 대비 선택. 읽을 때는 edgeRelations */
  relationCount?: number
  /** 관계의 근거 문장 (노트 제목·위치 순, 최대 3개, 사라진 근거 제외, docs #33). 읽을 때는 edgeRelations */
  evidence?: TopicGraphEdgeEvidence[]
}

/** 미분류 노드 요약. 최상위 응답에만 있다 */
export interface TopicGraphUnassigned {
  /** 미분류에 속한 키워드 수. 0이면 미분류 노드를 그리지 않는다 */
  keywordCount: number
  /** 그중 추천으로 들어온 지식이 있는지 */
  hasRecommended: boolean
  /** 그중 "이해 안 됨" 키워드가 있는지. 화면 표시는 #49 */
  hasConfused: boolean
}

/** 한 단계의 그래프. 최상위면 topics만 있고 keywords는 빈 배열이다 */
export interface TopicGraph {
  topics: TopicGraphTopic[]
  keywords: TopicGraphKeyword[]
  edges: TopicGraphEdge[]
  /** 최상위에서만 값이 있다. 주제 안 단계와 none 단계에서는 null */
  unassigned: TopicGraphUnassigned | null
}

/** 미분류를 가리키는 주제 id. `GET /graph/topics/none`이 미분류 키워드 단계를 준다 */
export const UNASSIGNED_TOPIC_ID = 'none'

/**
 * 주제 단위 그래프. topicId가 null이면 최상위 주제만, 아니면 그 주제의 하위 주제 + 그 주제에 바로 속한 키워드.
 * topicId가 UNASSIGNED_TOPIC_ID('none')면 미분류 키워드 (하위 주제 없음).
 * 없는 주제·다른 사용자의 주제는 404 NOT_FOUND, UUID도 none도 아니면 400 VALIDATION_FAILED.
 * 경로가 없는 서버(예: --galaxy-demo 없는 `npm run mock`)도 404 NOT_FOUND다.
 */
export function getTopicGraph(topicId: string | null, signal?: AbortSignal): Promise<TopicGraph> {
  const path = topicId === null ? '/graph/topics' : `/graph/topics/${encodeURIComponent(topicId)}`
  return request('GET', path, { signal })
}

// ---- 다른 주제 키워드·선 근거 필드 읽기 (docs #33 · BE #157). 필드가 없는 이전 BE 응답도 여기서 맞춘다 ----

/** 다른 주제 키워드(손님)인지. 필드가 없는 이전 BE 응답이면 false */
export function isGuestKeyword(k: TopicGraphKeyword): boolean {
  return k.external === true
}

/**
 * 손님 키워드의 home 주제 경로 (최상위부터). 없으면(손님이 아니거나 BE가 주지 않음) 빈 배열.
 * 'none'은 미분류다
 */
export function keywordHomePath(k: TopicGraphKeyword): GraphSearchPathStep[] {
  return k.homePath ?? []
}

/** 추천으로 들어온 지식의 이해 상태 (BE #170 가정). generated가 아니거나 값이 없으면 null */
export function keywordUnderstanding(k: TopicGraphKeyword): 'understood' | 'confused' | null {
  return k.origin === 'generated' ? (k.understanding ?? null) : null
}

/** 지식 노드의 챗봇을 열 추천 (BE #170 가정). 없으면 null */
export function keywordRecommendation(k: TopicGraphKeyword): Recommendation | null {
  return k.recommendation ?? null
}

/** 선의 관계 수와 근거. 필드가 없으면 관계 수는 근거 수(최소 1), 근거는 빈 배열 */
export function edgeRelations(e: TopicGraphEdge): {
  relationCount: number
  evidence: TopicGraphEdgeEvidence[]
} {
  const evidence = e.evidence ?? []
  return { relationCount: e.relationCount ?? Math.max(1, evidence.length), evidence }
}
