// 전체 그래프 v2의 화면 모델 (설계서 4.2, 4.3). 응답(BridgeGraph)을 주제 쌍으로 묶는다. 순수 함수만 둔다.
// 한 주제 쌍에는 답한 연결(이해함·이해 안 됨·알고 있던 내용)과 확인 전 연결(답 대기 추천의 수)이 함께 있을 수 있다.
import {
  BRIDGE_UNASSIGNED_ID,
  type Bridge,
  type BridgeGraph,
  type BridgePending,
} from '../../api/bridges'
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
  /** 주제 안 확인 전 연결 수 (노드의 점선 배지). 0이면 그리지 않는다 */
  pendingInternal: number
  /** 주제를 넘는 선(확인 전 포함)이 하나라도 있는지. false면 흐리게 그리고 "아직 연결 없음"으로 묶는다 */
  connected: boolean
}

/**
 * 선 = 한 주제 쌍의 연결 묶음. 주제 안 연결(crossTopic=false)은 선이 되지 않는다.
 * 캔버스는 한 쌍을 최대 세 가닥으로 그린다: 이해함·이해 안 됨(굵기 = 수), 알고 있던 내용(가는 실선), 확인 전(가는 점선과 수)
 */
export interface BridgeLink {
  /** bridgeLinkId(sourceId, targetId) */
  id: string
  /** nodes에서 앞에 있는 쪽 */
  sourceId: string
  targetId: string
  /** 답한 연결 수 (이해함·이해 안 됨·알고 있던 내용). 확인 전만 있는 쌍이면 0 */
  count: number
  /** 그중 "이해 안 됨" 수. 0보다 크면 점선이 섞인 선이다 */
  confusedCount: number
  /** 그중 "알고 있던 내용" 수. 가는 실선으로 따로 그린다 */
  knownCount: number
  /** 그중 근거 문장을 잃은 수 (근거 소실). 선 모양은 그대로이고 목록에 표시한다 */
  lostCount: number
  /** 확인 전 연결 수 (답 대기 추천). 가는 점선과 수로 따로 그린다 */
  pendingCount: number
  /** 이 쌍에서 가장 먼저 답한 시각. 들어올 때의 애니메이션은 이 순서로 선을 그린다. 답한 연결이 없으면 '' */
  firstAnsweredAt: string
  /** 이 쌍에서 가장 최근에 답한 시각. 지난번 본 뒤 새로 생긴 선인지 가린다. 답한 연결이 없으면 '' */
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
  /** firstAnsweredAt 오래된 순, 같으면 id 순. 확인 전만 있는 쌍은 맨 뒤(id 순) */
  links: BridgeLink[]
}

/** 주제 쌍 하나를 그리는 가닥의 종류: 이해함·이해 안 됨, 알고 있던 내용(가는 실선), 확인 전(가는 점선) */
export type StrandKind = 'answered' | 'known' | 'pending'

/** 주제 쌍의 가닥 하나: 종류와 그 수 */
export interface Strand {
  kind: StrandKind
  count: number
}

/**
 * 주제 쌍을 그릴 가닥. 이해함·이해 안 됨(answered), 알고 있던 내용(known), 확인 전(pending) 순으로 수가 있는 것만.
 * 순서가 곧 lane이다 (strandPull이 휨을 정한다)
 */
export function linkStrands(link: BridgeLink): Strand[] {
  const out: Strand[] = []
  const answered = link.count - link.knownCount
  if (answered > 0) out.push({ kind: 'answered', count: answered })
  if (link.knownCount > 0) out.push({ kind: 'known', count: link.knownCount })
  if (link.pendingCount > 0) out.push({ kind: 'pending', count: link.pendingCount })
  return out
}

/** 선 말풍선·화면 낭독기의 한 줄: "연결 3 · 이해 안 됨 1 · 알고 있던 내용 1 · 확인할 연결 2" */
export function linkSummaryText(link: BridgeLink): string {
  const parts: string[] = []
  if (link.count > 0) parts.push(`연결 ${link.count}`)
  if (link.confusedCount > 0) parts.push(`이해 안 됨 ${link.confusedCount}`)
  if (link.knownCount > 0) parts.push(`알고 있던 내용 ${link.knownCount}`)
  if (link.lostCount > 0) parts.push(`근거 소실 ${link.lostCount}`)
  if (link.pendingCount > 0) parts.push(`확인할 연결 ${link.pendingCount}`)
  return parts.join(' · ')
}

/** 캔버스·패널이 함께 쓰는 선택. 아무것도 고르지 않았으면 null */
export type BridgeSelection = { kind: 'topic'; id: string } | { kind: 'link'; id: string } | null

/** 패널이 아무것도 고르지 않았을 때 보이는 전체 요약 */
export interface BridgeOverview {
  /** 가장 많이 이어진 주제 쌍 (count 큰 순, 같으면 최근 답한 순). 최대 3개 */
  topLinks: BridgeLink[]
  /** 최근에 생긴 연결 (주제 안 연결 포함). 최대 3개 */
  recent: Bridge[]
  /** 확인할 연결이 많은 주제 쌍 (pendingCount 큰 순, 같으면 id 순). 최대 3개 */
  pendingLinks: BridgeLink[]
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

/** 연결들과 확인 전 연결을 주제 쌍으로 묶는다. order는 노드 id → 순서. 노드에 없는 주제의 연결은 버린다 */
function groupLinks(
  bridges: readonly Bridge[],
  pending: readonly BridgePending[],
  order: ReadonlyMap<string, number>,
): BridgeLink[] {
  const groups = new Map<string, { a: string; b: string; list: Bridge[]; pending: number }>()
  const group = (a: string, b: string) => {
    const id = bridgeLinkId(a, b)
    let g = groups.get(id)
    if (!g) {
      g = { a, b, list: [], pending: 0 }
      groups.set(id, g)
    }
    return g
  }
  for (const bridge of bridges) {
    if (!isCross(bridge)) continue
    const a = bridge.a.topic.id
    const b = bridge.b.topic.id
    if (!order.has(a) || !order.has(b)) continue
    group(a, b).list.push(bridge)
  }
  for (const p of pending) {
    if (!p.crossTopic || p.a.id === p.b.id) continue
    if (!order.has(p.a.id) || !order.has(p.b.id)) continue
    group(p.a.id, p.b.id).pending += p.count
  }
  const links: BridgeLink[] = []
  for (const [id, g] of groups) {
    const list = g.list.sort(byRecent)
    const aFirst = (order.get(g.a) ?? 0) <= (order.get(g.b) ?? 0)
    links.push({
      id,
      sourceId: aFirst ? g.a : g.b,
      targetId: aFirst ? g.b : g.a,
      count: list.length,
      confusedCount: list.filter((x) => x.status === 'confused').length,
      knownCount: list.filter((x) => x.status === 'known').length,
      lostCount: list.filter((x) => x.evidenceLost).length,
      pendingCount: g.pending,
      firstAnsweredAt: list.length > 0 ? list[list.length - 1].answeredAt : '',
      lastAnsweredAt: list.length > 0 ? list[0].answeredAt : '',
      bridgeIds: list.map((x) => x.id),
    })
  }
  // 답한 연결이 있는 쌍은 먼저 답한 순, 확인 전만 있는 쌍은 그 뒤
  return links.sort(
    (x, y) =>
      Number(x.count === 0) - Number(y.count === 0) ||
      timeOf(x.firstAnsweredAt) - timeOf(y.firstAnsweredAt) ||
      compareText(x.id, y.id),
  )
}

/** 주제 id → 주제 안 확인 전 연결 수 */
function pendingInside(pending: readonly BridgePending[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of pending)
    if (!p.crossTopic || p.a.id === p.b.id) out.set(p.a.id, (out.get(p.a.id) ?? 0) + p.count)
  return out
}

/**
 * 응답을 노드와 선으로 묶는다. colorKeys는 useTopicColorKeys의 결과(주제 id → 색)이고,
 * 미분류는 'topic-none', 목록에 없는 주제는 'topic-other'다.
 */
export function buildBridgeModel(
  graph: BridgeGraph,
  colorKeys: ReadonlyMap<string, TopicColorKey>,
): BridgeModel {
  const inside = pendingInside(graph.pending)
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
      pendingInternal: inside.get(t.id) ?? 0,
      connected: false,
    }))
  const u = graph.unassigned
  const unassignedInBridges =
    graph.bridges.some(
      (x) => x.a.topic.id === BRIDGE_UNASSIGNED_ID || x.b.topic.id === BRIDGE_UNASSIGNED_ID,
    ) ||
    graph.pending.some((p) => p.a.id === BRIDGE_UNASSIGNED_ID || p.b.id === BRIDGE_UNASSIGNED_ID)
  if (u.crossCount + u.internalCount > 0 || unassignedInBridges) {
    nodes.push({
      id: BRIDGE_UNASSIGNED_ID,
      name: UNASSIGNED_NAME,
      colorKey: 'topic-none',
      noteCount: u.noteCount,
      crossCount: u.crossCount,
      internalCount: u.internalCount,
      confusedCount: u.confusedCount,
      pendingInternal: inside.get(BRIDGE_UNASSIGNED_ID) ?? 0,
      connected: false,
    })
  }
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  const links = groupLinks(graph.bridges, graph.pending, order)
  const touched = new Set(links.flatMap((l) => [l.sourceId, l.targetId]))
  for (const node of nodes) node.connected = touched.has(node.id)
  return { nodes, links }
}

/**
 * "이해 안 됨만 보기": confusedCount가 0인 선을 빼고, 남은 선의 수를 이해 안 됨 연결만으로 다시 센다.
 * 확인 전 연결도 뺀다. 노드는 그대로 둔다
 */
export function confusedOnlyModel(model: BridgeModel, graph: BridgeGraph): BridgeModel {
  const order = new Map(model.nodes.map((n, i) => [n.id, i]))
  const confused = graph.bridges.filter((x) => x.status === 'confused')
  return {
    nodes: model.nodes.map((n) => ({ ...n, pendingInternal: 0 })),
    links: groupLinks(confused, [], order),
  }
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
  const topLinks = model.links
    .filter((l) => l.count > 0)
    .sort(
      (x, y) =>
        y.count - x.count ||
        timeOf(y.lastAnsweredAt) - timeOf(x.lastAnsweredAt) ||
        compareText(x.id, y.id),
    )
    .slice(0, 3)
  const recent = [...graph.bridges].sort(byRecent).slice(0, 3)
  const pendingLinks = model.links
    .filter((l) => l.pendingCount > 0)
    .sort((x, y) => y.pendingCount - x.pendingCount || compareText(x.id, y.id))
    .slice(0, 3)
  return { topLinks, recent, pendingLinks }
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
