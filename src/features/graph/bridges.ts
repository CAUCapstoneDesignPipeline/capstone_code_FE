// 전체 그래프 v2의 화면 모델 (설계서 4.2, 4.3). 응답(BridgeGraph)을 주제 쌍으로 묶는다. 순수 함수만 둔다.
import type { Bridge, BridgeGraph } from '../../api/bridges'
import type { TopicColorKey } from '../../lib/topicColors'

/** 노드 = 최상위 주제 (또는 미분류) */
export interface BridgeNode {
  /** 주제 UUID. 미분류는 'none' */
  id: string
  name: string
  colorKey: TopicColorKey
  /** 노드 크기 */
  noteCount: number
  crossCount: number
  /** 주제 안 연결 수 (노드 테두리의 숫자 배지). 0이면 배지를 그리지 않는다 */
  internalCount: number
  confusedCount: number
  /** 주제를 넘는 선이 하나라도 있는지. false면 흐리게 그리고 "아직 연결 없음"으로 묶는다 */
  connected: boolean
}

/** 선 = 한 주제 쌍의 연결 묶음. 주제 안 연결(crossTopic=false)은 선이 되지 않는다 */
export interface BridgeLink {
  /** bridgeLinkId(sourceId, targetId) */
  id: string
  /** nodes에서 앞에 있는 쪽 */
  sourceId: string
  targetId: string
  /** 연결 수 (선 굵기와 가운데 숫자) */
  count: number
  /** 그중 "이해 안 됨" 수. 0보다 크면 점선이 섞인 선이다 */
  confusedCount: number
  /** 이 쌍에서 가장 먼저 답한 시각. 들어올 때의 애니메이션은 이 순서로 선을 그린다 */
  firstAnsweredAt: string
  /** 이 쌍에서 가장 최근에 답한 시각. 지난번 본 뒤 새로 생긴 선인지 가린다 */
  lastAnsweredAt: string
  /** 이 쌍의 연결 id. 최근 답한 순 */
  bridgeIds: string[]
}

export interface BridgeModel {
  /**
   * 응답의 topics 순서(사이드바 순서) 그대로. 미분류에 연결(cross 또는 internal)이 있으면 맨 뒤에 'none' 노드를 붙인다.
   * 연결이 없는 주제도 들어 있다 (connected=false)
   */
  nodes: BridgeNode[]
  /** firstAnsweredAt 오래된 순, 같으면 id 순 */
  links: BridgeLink[]
}

/** 캔버스·패널이 함께 쓰는 선택. 아무것도 고르지 않았으면 null */
export type BridgeSelection = { kind: 'topic'; id: string } | { kind: 'link'; id: string } | null

/** 패널이 아무것도 고르지 않았을 때 보이는 전체 요약 */
export interface BridgeOverview {
  /** 가장 많이 이어진 주제 쌍 (count 큰 순, 같으면 최근 답한 순). 최대 3개 */
  topLinks: BridgeLink[]
  /** 최근에 생긴 연결 (주제 안 연결 포함). 최대 3개 */
  recent: Bridge[]
}

function todo(..._args: unknown[]): never {
  throw new Error('아직 구현하지 않았습니다 (feat/graph-v2-data)')
}

/** 주제 쌍의 선 id. 두 id의 순서와 관계없이 같은 값이다 */
export function bridgeLinkId(topicA: string, topicB: string): string {
  return todo(topicA, topicB)
}

/**
 * 응답을 노드와 선으로 묶는다. colorKeys는 useTopicColorKeys의 결과(주제 id → 색)이고,
 * 미분류는 'topic-none', 목록에 없는 주제는 'topic-other'다.
 */
export function buildBridgeModel(
  graph: BridgeGraph,
  colorKeys: ReadonlyMap<string, TopicColorKey>,
): BridgeModel {
  return todo(graph, colorKeys)
}

/** "이해 안 됨만 보기": confusedCount가 0인 선을 빼고, 남은 선의 수를 이해 안 됨 연결만으로 다시 센다. 노드는 그대로 둔다 */
export function confusedOnlyModel(model: BridgeModel, graph: BridgeGraph): BridgeModel {
  return todo(model, graph)
}

/**
 * 선택에 따라 패널에 보일 연결. 최근 답한 순.
 * - link: 그 주제 쌍의 연결
 * - topic: 그 주제에 닿은 연결 전부 (주제 안 연결 포함)
 * - null: 빈 배열 (패널은 bridgeOverview를 보인다)
 * confusedOnly면 "이해 안 됨"만 남긴다.
 */
export function selectedBridges(
  graph: BridgeGraph,
  selection: BridgeSelection,
  confusedOnly: boolean,
): Bridge[] {
  return todo(graph, selection, confusedOnly)
}

export function bridgeOverview(graph: BridgeGraph, model: BridgeModel): BridgeOverview {
  return todo(graph, model)
}

/** 주제를 넘는 연결 수 (상단 요약의 "과목을 넘는 연결 N") */
export function crossBridgeCount(graph: BridgeGraph): number {
  return todo(graph)
}

/** 이 브라우저에서 이 사용자가 v2를 마지막으로 본 시각 (RFC 3339). 없거나 저장소를 쓸 수 없으면 null */
export function readBridgeSeenAt(userId: string): string | null {
  return todo(userId)
}

/** v2를 본 시각을 기억한다. 저장하지 못해도 조용히 넘어간다 */
export function writeBridgeSeenAt(userId: string, seenAt: string): void {
  return todo(userId, seenAt)
}
