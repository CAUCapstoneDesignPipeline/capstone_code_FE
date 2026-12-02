// Galaxy 그래프 검색 — 주제·키워드 이름으로 찾고 경로를 받는다 (FE #44, BE #144).
//
// 계약: docs `api/openapi.yaml`의 `GET /graph/search`, 스키마 `GraphSearch` (docs PR #29, #30).
// BE가 이 경로를 주지 않으면(404 NOT_FOUND) 검색창을 끄고 툴팁을 보인다 (GalaxySearch).
import { request } from './client'

/** 경로의 한 칸 (주제 UUID 또는 미분류 'none') */
export interface GraphSearchPathStep {
  id: string
  name: string
}

/** 검색 결과 하나. 같은 이름이 여러 경로에 있으면 결과도 따로 온다 */
export interface GraphSearchResult {
  kind: 'topic' | 'keyword'
  /** 주제 UUID 또는 TopicGraph의 키워드 id */
  id: string
  /** 주제 이름 또는 키워드 대표 표기 */
  name: string
  /** extracted = 노트에서 뽑음, generated = 추천을 "이해함"으로 받아 들어옴 (◆). 주제는 항상 extracted */
  origin: 'extracted' | 'generated'
  /** 키워드는 TopicGraph 키워드의 confused와 같다. 주제는 항상 false. 화면 표시는 #49 */
  confused: boolean
  /**
   * 계약 반영 전 가정 (BE #170): 추천으로 들어온 지식(origin=generated)의 이해 상태. TopicGraph 키워드의 understanding과 같다.
   * confused면 ◇("이해가 안 됨"으로 답한 지식)
   */
  understanding?: 'understood' | 'confused' | null
  /**
   * 최상위 주제부터 그 노드가 속한 주제까지. 주제 결과면 자기 자신은 빼고(최상위 주제면 빈 배열),
   * 키워드면 바로 속한 주제까지. 미분류 키워드는 [{ id: 'none', name: '미분류' }]
   */
  path: GraphSearchPathStep[]
}

export interface GraphSearchResponse {
  /** 최대 limit개. 주제가 먼저, 그다음 키워드 */
  results: GraphSearchResult[]
}

/** 한 번에 받는 결과 수 (계약: 1~50, 기본 20) */
export const GRAPH_SEARCH_LIMIT = 20

/**
 * Galaxy 검색. 주제 이름·키워드 대표 표기의 부분 일치(NFC·대소문자 무시), 주제 먼저 → 키워드.
 * 같은 종류 안에서는 정확히 일치, 앞부분 일치, 이름 순이다.
 * 빈 q는 400 VALIDATION_FAILED라 부르는 쪽이 보내지 않는다. 경로가 없는 서버는 404 NOT_FOUND.
 */
export function searchGraph(q: string, signal?: AbortSignal): Promise<GraphSearchResponse> {
  return request('GET', '/graph/search', {
    query: { q, limit: String(GRAPH_SEARCH_LIMIT) },
    signal,
  })
}
