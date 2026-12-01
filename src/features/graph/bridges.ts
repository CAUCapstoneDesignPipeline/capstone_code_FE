// 전체 그래프 v2의 화면 모델 (설계서 4.2, 4.3). 응답(BridgeGraph)을 주제 쌍으로 묶는다. 순수 함수만 둔다.
import { BRIDGE_UNASSIGNED_ID, type Bridge, type BridgeGraph } from '../../api/bridges'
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

/** 미분류 노드의 이름 (응답의 BridgeTopicRef와 같은 값) */
const UNASSIGNED_NAME = '미분류'

const SEEN_AT_KEY_PREFIX = 'capstone.graph.bridgesSeenAt.'

/** RFC 3339 시각을 비교할 수 있는 수로. 읽지 못하면 0 */
function timeOf(value: string): number {
  const t = Date.parse(value)
  return Number.isNaN(t) ? 0 : t
}

/** 최근 답한 순. 같은 시각이면 id 순 */
function byRecent(a: Bridge, b: Bridge): number {
  return timeOf(b.answeredAt) - timeOf(a.answeredAt) || compareText(a.id, b.id)
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** 선이 되는 연결인지. crossTopic 값과 실제 두 주제 id가 모두 달라야 한다 */
function isCross(bridge: Bridge): boolean {
  return bridge.crossTopic && bridge.a.topic.id !== bridge.b.topic.id
}

/** 주제 쌍의 선 id. 두 id의 순서와 관계없이 같은 값이다 */
export function bridgeLinkId(topicA: string, topicB: string): string {
  return topicA <= topicB ? `${topicA}~${topicB}` : `${topicB}~${topicA}`
}

/** 연결들을 주제 쌍으로 묶는다. order는 노드 id → 순서. 노드에 없는 주제의 연결은 버린다 */
function groupLinks(bridges: readonly Bridge[], order: ReadonlyMap<string, number>): BridgeLink[] {
  const groups = new Map<string, Bridge[]>()
  for (const bridge of bridges) {
    if (!isCross(bridge)) continue
    const a = bridge.a.topic.id
    const b = bridge.b.topic.id
    if (!order.has(a) || !order.has(b)) continue
    const id = bridgeLinkId(a, b)
    const list = groups.get(id)
    if (list) list.push(bridge)
    else groups.set(id, [bridge])
  }
  const links: BridgeLink[] = []
  for (const [id, list] of groups) {
    list.sort(byRecent)
    const first = list[0]
    const a = first.a.topic.id
    const b = first.b.topic.id
    const aFirst = (order.get(a) ?? 0) <= (order.get(b) ?? 0)
    links.push({
      id,
      sourceId: aFirst ? a : b,
      targetId: aFirst ? b : a,
      count: list.length,
      confusedCount: list.filter((x) => x.status === 'confused').length,
      firstAnsweredAt: list[list.length - 1].answeredAt,
      lastAnsweredAt: list[0].answeredAt,
      bridgeIds: list.map((x) => x.id),
    })
  }
  return links.sort(
    (x, y) => timeOf(x.firstAnsweredAt) - timeOf(y.firstAnsweredAt) || compareText(x.id, y.id),
  )
}

/**
 * 응답을 노드와 선으로 묶는다. colorKeys는 useTopicColorKeys의 결과(주제 id → 색)이고,
 * 미분류는 'topic-none', 목록에 없는 주제는 'topic-other'다.
 */
export function buildBridgeModel(
  graph: BridgeGraph,
  colorKeys: ReadonlyMap<string, TopicColorKey>,
): BridgeModel {
  const nodes: BridgeNode[] = graph.topics
    .filter((t) => t.id !== BRIDGE_UNASSIGNED_ID)
    .map((t) => ({
      id: t.id,
      name: t.name,
      colorKey: colorKeys.get(t.id) ?? 'topic-other',
      noteCount: t.noteCount,
      crossCount: t.crossCount,
      internalCount: t.internalCount,
      confusedCount: t.confusedCount,
      connected: false,
    }))
  const u = graph.unassigned
  const unassignedInBridges = graph.bridges.some(
    (x) => x.a.topic.id === BRIDGE_UNASSIGNED_ID || x.b.topic.id === BRIDGE_UNASSIGNED_ID,
  )
  if (u.crossCount + u.internalCount > 0 || unassignedInBridges) {
    nodes.push({
      id: BRIDGE_UNASSIGNED_ID,
      name: UNASSIGNED_NAME,
      colorKey: 'topic-none',
      noteCount: u.noteCount,
      crossCount: u.crossCount,
      internalCount: u.internalCount,
      confusedCount: u.confusedCount,
      connected: false,
    })
  }
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  const links = groupLinks(graph.bridges, order)
  const touched = new Set(links.flatMap((l) => [l.sourceId, l.targetId]))
  for (const node of nodes) node.connected = touched.has(node.id)
  return { nodes, links }
}

/** "이해 안 됨만 보기": confusedCount가 0인 선을 빼고, 남은 선의 수를 이해 안 됨 연결만으로 다시 센다. 노드는 그대로 둔다 */
export function confusedOnlyModel(model: BridgeModel, graph: BridgeGraph): BridgeModel {
  const order = new Map(model.nodes.map((n, i) => [n.id, i]))
  const confused = graph.bridges.filter((x) => x.status === 'confused')
  return { nodes: model.nodes, links: groupLinks(confused, order) }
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
  if (!selection) return []
  const matches =
    selection.kind === 'link'
      ? (x: Bridge) => isCross(x) && bridgeLinkId(x.a.topic.id, x.b.topic.id) === selection.id
      : (x: Bridge) => x.a.topic.id === selection.id || x.b.topic.id === selection.id
  return graph.bridges
    .filter((x) => matches(x) && (!confusedOnly || x.status === 'confused'))
    .sort(byRecent)
}

export function bridgeOverview(graph: BridgeGraph, model: BridgeModel): BridgeOverview {
  const topLinks = [...model.links]
    .sort(
      (x, y) =>
        y.count - x.count ||
        timeOf(y.lastAnsweredAt) - timeOf(x.lastAnsweredAt) ||
        compareText(x.id, y.id),
    )
    .slice(0, 3)
  const recent = [...graph.bridges].sort(byRecent).slice(0, 3)
  return { topLinks, recent }
}

/**
 * 주제를 넘는 연결 수 (상단 요약의 "과목을 넘는 연결 N").
 * 응답의 bridges는 500개에서 잘리므로 자르기 전의 주제별 crossCount로 센다. 연결 하나는 두 주제에서 한 번씩 세어지므로 합의 절반이다.
 * 잘리지 않은 bridges에서 센 수가 더 크면 그 값을 쓴다 (수가 어긋난 응답에서도 그린 선보다 작게 보이지 않게).
 */
export function crossBridgeCount(graph: BridgeGraph): number {
  const sum = graph.topics.reduce((acc, t) => acc + t.crossCount, 0) + graph.unassigned.crossCount
  return Math.max(Math.round(sum / 2), graph.bridges.filter(isCross).length)
}

function seenAtKey(userId: string): string {
  return SEEN_AT_KEY_PREFIX + userId
}

/** 이 브라우저에서 이 사용자가 v2를 마지막으로 본 시각 (RFC 3339). 없거나 저장소를 쓸 수 없으면 null */
export function readBridgeSeenAt(userId: string): string | null {
  try {
    const value = localStorage.getItem(seenAtKey(userId))
    return value && !Number.isNaN(Date.parse(value)) ? value : null
  } catch {
    return null
  }
}

/** v2를 본 시각을 기억한다. 저장하지 못해도 조용히 넘어간다 */
export function writeBridgeSeenAt(userId: string, seenAt: string): void {
  try {
    localStorage.setItem(seenAtKey(userId), seenAt)
  } catch {
    // 사생활 보호 창 등. 다음에 열 때 새 연결이 모두 반짝일 뿐이다
  }
}
