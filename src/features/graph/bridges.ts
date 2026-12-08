// 전체 그래프 v2의 화면 모델 (설계서 4.2, 4.3). 응답(BridgeGraph)을 끝점 쌍으로 묶는다. 순수 함수만 둔다.
// 한 쌍에는 답한 연결(이해함·이해 안 됨·알고 있던 내용)과 확인 전 연결(답 대기 추천의 수)이 함께 있을 수 있다.
// 노트 단계(FE #112): 펼친 주제는 그 주제에서 연결에 걸린 노트를 노드로 내놓는다. 연결의 끝점은 그 주제가 펼쳐져 있으면
// 노트, 아니면 주제다. 그래서 접힘·한 주제 펼침·두 주제 펼침이 모두 같은 묶음 규칙에서 나온다.
import {
  BRIDGE_UNASSIGNED_ID,
  type Bridge,
  type BridgeGraph,
  type BridgeTopicRef,
} from '../../api/bridges'
import { isApiError, type Recommendation } from '../../api'
import { analogyOf } from '../../lib/recommendations'
import type { TopicColorKey } from '../../lib/topicColors'

/** 비슷한 개념 추천(kind=analogy)의 연결·카드 표시. 종류가 없거나 conclusion이면 붙이지 않는다 (docs #55, 팀 확인 전 제안) */
export const BRIDGE_ANALOGY_TEXT = '비슷한 개념'
/** 비슷한 개념의 결론 자리에 오는 글의 이름. 두 문단에 공통인 발상 한 문장이다 */
export const BRIDGE_ANALOGY_IDEA_TEXT = '공통 발상'

/**
 * 연결·확인할 연결 카드가 결론 자리에 보일 글. 비슷한 개념이면 공통 발상(analogy.idea, conclusion과 같은 값)이다.
 * 종류는 추천 패널과 같은 recommendationKind로 가린다: kind가 없거나 conclusion이면, 또는 analogy 내용이 빠졌으면
 * analogy는 false이고 글은 conclusion 그대로다 (꺼진 계정의 응답)
 */
export function conclusionOf(item: Pick<Recommendation, 'kind' | 'analogy' | 'conclusion'>): {
  analogy: boolean
  conclusion: string
} {
  const analogy = analogyOf(item)
  return { analogy: analogy !== null, conclusion: analogy?.idea ?? item.conclusion }
}

/** 노드 = 최상위 주제(또는 미분류), 또는 펼친 주제의 이어진 노트 */
export interface BridgeNode {
  /** 주제 UUID(미분류는 'none'), 노트면 noteNodeId(노트 id) */
  id: string
  kind: 'topic' | 'note'
  /** 주제면 자기 id, 노트면 속한 최상위 주제 id */
  topicId: string
  /** 노트면 노트 id, 주제면 null */
  noteId: string | null
  name: string
  colorKey: TopicColorKey
  noteCount: number
  /**
   * 노드 크기: 이 주제에 걸린 연결 수 (답한 연결과 확인할 연결, 주제 안 연결 포함). 노트면 0.
   * 연결을 보는 화면이라 노트 수가 아니라 연결 수로 키운다 (주제색·라벨 설계서 10장)
   */
  linkCount: number
  crossCount: number
  /** 주제 안 연결 수 (노드 테두리의 숫자 배지). 0이면 배지를 그리지 않는다 */
  internalCount: number
  confusedCount: number
  /** 주제 안 확인 전 연결 수 (노드의 점선 배지). 0이면 그리지 않는다 */
  pendingInternal: number
  /**
   * 이 주제가 한쪽인 확인할 연결 전체 (주제 안과 다른 주제와의 것). 노드의 점선 수 배지에 쓴다
   * (주제색·라벨 설계서 11장: 확인 전 점선은 기본에서 그리지 않고 배지로 알린다). 노트면 0
   */
  pendingTotal: number
  /**
   * 다른 주제와 이어진 선(확인 전 포함)이 있거나 펼쳐져 있는지. false면 원 아래 줄에 흐리게 그리고 "아직 연결 없음"으로 묶는다.
   * 주제 안 연결만 있는 주제는 펼치기 전까지 false다
   */
  connected: boolean
  /** 주제: 연결에 걸린 노트가 있어 펼칠 수 있는지 (주제 안 연결만 있어도 된다) */
  expandable: boolean
  /** 주제: 펼쳐져 있는지 */
  expanded: boolean
  /** 주제: 연결에 걸린 노트 수 ("노트 n개가 이어짐"). 노트면 0 */
  linkedNotes: number
  /** 주제: 다른 주제가 펼쳐져 있고 이 주제는 접혀 있다 (흐리게 그린다) */
  dimmed: boolean
  /** 노트: 이 노트와 이어진 다른 주제 id (배치가 노트를 그 방향에 가깝게 놓는다). 주제면 빈 배열 */
  partners: string[]
}

/** 노트 노드의 id. 주제 id와 겹치지 않게 앞을 붙인다 */
export function noteNodeId(noteId: string): string {
  return `note:${noteId}`
}

/** 연결 한쪽 끝의 노드 id: 주제가 펼쳐져 있고 노트를 알면 노트, 아니면 주제 */
export function endpointId(
  topicId: string,
  noteId: string | null,
  expanded: ReadonlySet<string>,
): string {
  return noteId !== null && expanded.has(topicId) ? noteNodeId(noteId) : topicId
}

/**
 * 선 = 한 주제 쌍의 연결 묶음. 주제 안 연결(crossTopic=false)은 선이 되지 않는다.
 * 캔버스는 한 쌍을 최대 세 가닥으로 그린다: 이해함·이해 안 됨(굵기 = 수), 알고 있던 내용(가는 실선), 확인 전(가는 점선과 수)
 */
export interface BridgeLink {
  /** bridgeLinkId(sourceId, targetId). 끝점이 노트면 노트 노드 id로 만든다 */
  id: string
  /** 두 끝점이 속한 주제 쌍의 id (bridgeLinkId). 주제 사이 선을 고른 선택이 펼친 뒤에도 같은 연결들을 가리키게 한다 */
  topicPairId: string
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
  /**
   * 그리지 않기로 한 확인 전 연결 수 (pendingView). 답한 연결과 함께 있는 쌍은 실선 위에 작은 표시로 남긴다.
   * 수·말풍선·화면 낭독기는 이 수까지 센다
   */
  pendingHidden?: number
  /** 확인 전 가닥에 "확인할 연결 N" 이름표를 다는지 (pendingView). 없으면 단다 */
  pendingLabel?: boolean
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

/** 펼친 주제 이름 아래에 적는 줄 */
export function linkedNotesText(count: number): string {
  return `노트 ${count}개가 이어짐`
}

/** 선 말풍선·화면 낭독기의 한 줄: "연결 3 · 이해 안 됨 1 · 알고 있던 내용 1 · 확인할 연결 2" */
export function linkSummaryText(link: BridgeLink): string {
  const parts: string[] = []
  if (link.count > 0) parts.push(`연결 ${link.count}`)
  if (link.confusedCount > 0) parts.push(`이해 안 됨 ${link.confusedCount}`)
  if (link.knownCount > 0) parts.push(`알고 있던 내용 ${link.knownCount}`)
  if (link.lostCount > 0) parts.push(`근거 소실 ${link.lostCount}`)
  const pending = link.pendingCount + (link.pendingHidden ?? 0)
  if (pending > 0) parts.push(`확인할 연결 ${pending}`)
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

/** 묶을 기록 하나: 답한 연결 하나, 또는 같은 두 노트의 확인 전 수 */
interface LinkRecord {
  a: { topicId: string; noteId: string | null; noteTitle: string }
  b: { topicId: string; noteId: string | null; noteTitle: string }
  bridge: Bridge | null
  pending: number
}

/** 응답을 묶을 기록으로 편다. 확인 전 연결은 노트 쌍별 수가 있으면 그것을, 없으면(예전 응답) 주제 쌍별 수를 쓴다 */
function linkRecords(
  graph: BridgeGraph,
  bridges: readonly Bridge[],
  withPending: boolean,
): LinkRecord[] {
  const side = (topic: BridgeTopicRef, noteId: string | null, noteTitle = '') => ({
    topicId: topic.id,
    noteId,
    noteTitle,
  })
  // crossTopic=false인 연결은 두 주제 id가 달라도 주제 안 연결로 본다 (응답이 주제를 넘지 않는다고 했다)
  const out: LinkRecord[] = bridges.map((x) => ({
    a: side(x.a.topic, x.a.evidence.noteId, x.a.evidence.noteTitle),
    b: side(isCross(x) ? x.b.topic : x.a.topic, x.b.evidence.noteId, x.b.evidence.noteTitle),
    bridge: x,
    pending: 0,
  }))
  if (!withPending) return out
  if (graph.pendingNotes) {
    for (const p of graph.pendingNotes)
      out.push({
        a: side(p.a.topic, p.a.noteId, p.a.noteTitle),
        b: side(p.b.topic, p.b.noteId, p.b.noteTitle),
        bridge: null,
        pending: p.count,
      })
  } else {
    for (const p of graph.pending)
      out.push({ a: side(p.a, null), b: side(p.b, null), bridge: null, pending: p.count })
  }
  return out
}

/** 기록의 두 끝점 (펼침 상태에 따라 주제 또는 노트) */
function recordEnds(r: LinkRecord, expanded: ReadonlySet<string>): [string, string] {
  return [
    endpointId(r.a.topicId, r.a.noteId, expanded),
    endpointId(r.b.topicId, r.b.noteId, expanded),
  ]
}

/**
 * 기록들을 끝점 쌍으로 묶는다. order는 노드 id → 순서. 노드에 없는 끝점의 기록은 버린다.
 * 두 끝점이 같은 기록(접힌 주제 안의 연결)은 선이 되지 않는다 (주제의 숫자 배지로 센다).
 */
function groupLinks(
  records: readonly LinkRecord[],
  order: ReadonlyMap<string, number>,
  expanded: ReadonlySet<string>,
): BridgeLink[] {
  const groups = new Map<
    string,
    { a: string; b: string; topics: string; list: Bridge[]; pending: number }
  >()
  for (const r of records) {
    const [a, b] = recordEnds(r, expanded)
    if (a === b || !order.has(a) || !order.has(b)) continue
    const id = bridgeLinkId(a, b)
    let g = groups.get(id)
    if (!g) {
      g = { a, b, topics: bridgeLinkId(r.a.topicId, r.b.topicId), list: [], pending: 0 }
      groups.set(id, g)
    }
    if (r.bridge) g.list.push(r.bridge)
    g.pending += r.pending
  }
  const links: BridgeLink[] = []
  for (const [id, g] of groups) {
    const list = g.list.sort(byRecent)
    const aFirst = (order.get(g.a) ?? 0) <= (order.get(g.b) ?? 0)
    links.push({
      id,
      topicPairId: g.topics,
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

/** 주제 id → 연결에 걸린 노트 (id → 제목). 노트를 아는 기록만 센다 */
function linkedNotesByTopic(records: readonly LinkRecord[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>()
  for (const r of records)
    for (const side of [r.a, r.b]) {
      if (side.noteId === null) continue
      let notes = out.get(side.topicId)
      if (!notes) out.set(side.topicId, (notes = new Map()))
      if (!notes.has(side.noteId) || !notes.get(side.noteId)) notes.set(side.noteId, side.noteTitle)
    }
  return out
}

/**
 * 응답을 노드와 선으로 묶는다. colorKeys는 useTopicColorKeys의 결과(주제 id → 색)이고,
 * 미분류는 'topic-none', 목록에 없는 주제는 'topic-other'다.
 * expanded는 펼친 주제 id다. 펼친 주제마다 연결에 걸린 노트가 노드로 붙고(주제 노드들 뒤, 제목 순), 그 주제 안 연결은
 * 숫자 배지 대신 노트 사이 선이 된다. 연결이 없는 주제는 펼치지 않는다(목록에 있어도 무시한다).
 */
export function buildBridgeModel(
  graph: BridgeGraph,
  colorKeys: ReadonlyMap<string, TopicColorKey>,
  expandedTopics: ReadonlySet<string> = new Set(),
  options: { confusedOnly?: boolean; withPending?: boolean } = {},
): BridgeModel {
  // 노드(연결 여부, 이어진 노트)는 전체 연결로 정하고, 선만 "이해 안 됨만 보기"로 거른다. 그래야 거를 때 배치가 그대로다
  const all = linkRecords(graph, graph.bridges, true)
  const records = options.confusedOnly
    ? linkRecords(
        graph,
        graph.bridges.filter((x) => x.status === 'confused'),
        options.withPending === true,
      )
    : all
  const notesOf = linkedNotesByTopic(all)
  const touchedTopics = new Set(all.flatMap((r) => [r.a.topicId, r.b.topicId]))
  // 원 위에 놓이는 주제: 다른 주제와 이어진 선(확인 전 포함)이 있다
  const crossTopics = new Set(
    all.filter((r) => r.a.topicId !== r.b.topicId).flatMap((r) => [r.a.topicId, r.b.topicId]),
  )
  // 펼칠 수 있는 것은 연결에 걸린 노트가 있는 주제뿐이다. 주제 안 연결만 있는 주제도 펼치면 원 위로 올라온다
  const expanded = new Set([...expandedTopics].filter((id) => (notesOf.get(id)?.size ?? 0) > 0))
  // 주제마다 걸린 연결 수 (노드 크기)와 확인할 연결 수 (점선 배지). 주제 안 연결은 한 번만 센다
  const linkCounts = new Map<string, number>()
  const pendingCounts = new Map<string, number>()
  for (const r of all) {
    if (r.pending > 0)
      for (const id of r.a.topicId === r.b.topicId ? [r.a.topicId] : [r.a.topicId, r.b.topicId])
        pendingCounts.set(id, (pendingCounts.get(id) ?? 0) + r.pending)
    const weight = r.bridge ? 1 : r.pending
    for (const id of r.a.topicId === r.b.topicId ? [r.a.topicId] : [r.a.topicId, r.b.topicId])
      linkCounts.set(id, (linkCounts.get(id) ?? 0) + weight)
  }
  const topic = (t: {
    id: string
    name: string
    colorKey: TopicColorKey
    noteCount: number
    crossCount: number
    internalCount: number
    confusedCount: number
  }): BridgeNode => ({
    ...t,
    kind: 'topic',
    topicId: t.id,
    noteId: null,
    pendingInternal: 0,
    pendingTotal: pendingCounts.get(t.id) ?? 0,
    linkCount: linkCounts.get(t.id) ?? 0,
    connected: crossTopics.has(t.id) || expanded.has(t.id),
    expandable: (notesOf.get(t.id)?.size ?? 0) > 0,
    expanded: expanded.has(t.id),
    linkedNotes: notesOf.get(t.id)?.size ?? 0,
    dimmed: expanded.size > 0 && !expanded.has(t.id),
    partners: [],
  })
  const nodes: BridgeNode[] = graph.topics
    .filter((t) => t.id !== BRIDGE_UNASSIGNED_ID)
    .map((t) =>
      topic({
        id: t.id,
        name: t.name,
        colorKey: colorKeys.get(t.id) ?? 'topic-other',
        noteCount: t.noteCount,
        crossCount: t.crossCount,
        internalCount: t.internalCount,
        confusedCount: t.confusedCount,
      }),
    )
  const u = graph.unassigned
  if (u.crossCount + u.internalCount > 0 || touchedTopics.has(BRIDGE_UNASSIGNED_ID)) {
    nodes.push(
      topic({
        id: BRIDGE_UNASSIGNED_ID,
        name: UNASSIGNED_NAME,
        colorKey: 'topic-none',
        noteCount: u.noteCount,
        crossCount: u.crossCount,
        internalCount: u.internalCount,
        confusedCount: u.confusedCount,
      }),
    )
  }
  const byTopic = new Map(nodes.map((n) => [n.id, n]))
  // 주제 안 연결은 접힌 주제의 숫자 배지로 센다. 펼친 주제는 노트 사이 선이 되므로 0
  for (const n of nodes) if (n.expanded) n.internalCount = 0
  for (const r of records) {
    if (r.pending === 0 || r.a.topicId !== r.b.topicId) continue
    const n = byTopic.get(r.a.topicId)
    // 노트를 모르는 예전 응답의 주제 안 확인 전 연결은 펼쳐도 배지로 남는다
    if (n && (!n.expanded || r.a.noteId === null)) n.pendingInternal += r.pending
  }
  // 노트 → 이어진 다른 주제
  const partners = new Map<string, Set<string>>()
  for (const r of all)
    for (const [me, other] of [
      [r.a, r.b],
      [r.b, r.a],
    ] as const) {
      if (me.noteId === null || me.topicId === other.topicId) continue
      let set = partners.get(me.noteId)
      if (!set) partners.set(me.noteId, (set = new Set()))
      set.add(other.topicId)
    }
  // 펼친 주제의 이어진 노트 (주제 순서대로, 주제 안에서는 제목 순)
  for (const t of nodes.filter((n) => n.expanded)) {
    const notes = [...(notesOf.get(t.id) ?? new Map<string, string>())].sort(
      ([ia, a], [ib, b]) => a.localeCompare(b, 'ko') || compareText(ia, ib),
    )
    for (const [noteId, title] of notes)
      nodes.push({
        id: noteNodeId(noteId),
        kind: 'note',
        topicId: t.id,
        noteId,
        name: title,
        colorKey: t.colorKey,
        noteCount: 0,
        linkCount: 0,
        crossCount: 0,
        internalCount: 0,
        confusedCount: 0,
        pendingInternal: 0,
        pendingTotal: 0,
        connected: true,
        expandable: false,
        expanded: false,
        linkedNotes: 0,
        dimmed: false,
        partners: [...(partners.get(noteId) ?? [])].sort(),
      })
  }
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  return { nodes, links: groupLinks(records, order, expanded) }
}

/**
 * "이해 안 됨만 보기": 이해 안 됨 연결만으로 다시 묶는다. 펼침 상태는 그대로 둔다.
 * 확인 전 연결은 빼고, withPending("확인할 연결 보기"를 함께 켬)이면 넣는다
 */
export function confusedOnlyModel(
  graph: BridgeGraph,
  colorKeys: ReadonlyMap<string, TopicColorKey>,
  expanded: ReadonlySet<string> = new Set(),
  withPending = false,
): BridgeModel {
  return buildBridgeModel(graph, colorKeys, expanded, { confusedOnly: true, withPending })
}

/** 확인 전 점선을 어디까지 그릴지 (pendingView) */
export interface PendingViewOptions {
  /** "확인할 연결 보기": 모든 확인 전 점선을 그린다 (이름표는 고른 것에만) */
  showAll: boolean
  /** 고른 주제나 선. 그 주제(쌍)의 확인 전 점선과 이름표를 그린다 */
  focus: BridgeSelection
  /** 답한 연결이 하나도 없다: 확인할 연결을 모두 이름표와 함께 그린다 (빈 그래프가 되지 않게) */
  everything: boolean
}

/**
 * 캔버스에 그릴 모델 (주제색·라벨 설계서 11장 "그래프의 선"). 그래프는 답한 연결의 지도라 기본은 답한 연결만 그린다.
 * - 고른 주제가 한쪽인 선, 고른 선(주제 쌍이면 그 쌍 전부)은 확인 전 점선과 이름표를 그린다
 * - showAll이면 확인 전 점선을 모두 그리되 이름표는 고른 것에만 단다
 * - 그리지 않는 확인 전 수는 pendingHidden에 남긴다. 답한 연결이 없는 쌍은 선이 빠진다
 * 노드는 그대로 둔다 (배치와 "아직 연결 없음" 묶음이 바뀌지 않게)
 */
export function pendingView(model: BridgeModel, options: PendingViewOptions): BridgeModel {
  if (options.everything) return model
  const topicOf = new Map(model.nodes.map((n) => [n.id, n.topicId]))
  const { focus } = options
  const inFocus = (l: BridgeLink) => {
    if (!focus) return false
    if (focus.kind === 'link') return l.id === focus.id || l.topicPairId === focus.id
    const topic = topicOf.get(focus.id) ?? focus.id
    return topicOf.get(l.sourceId) === topic || topicOf.get(l.targetId) === topic
  }
  const links: BridgeLink[] = []
  for (const l of model.links) {
    if (l.pendingCount === 0) {
      links.push(l)
      continue
    }
    const focused = inFocus(l)
    if (focused || options.showAll) {
      links.push({ ...l, pendingLabel: focused })
    } else if (l.count > 0) {
      links.push({ ...l, pendingCount: 0, pendingHidden: l.pendingCount })
    }
  }
  return { nodes: model.nodes, links }
}

/**
 * 선이 가리키는 연결인지. 선 id는 끝점 쌍(펼친 주제면 노트)이거나 주제 쌍이다.
 * 주제 쌍 id면 두 주제 사이의 연결 전부(펼친 뒤 노트 쌍으로 갈라진 것 포함)를 가리킨다.
 */
export function linkMatches(
  linkId: string,
  a: { topicId: string; noteId: string | null },
  b: { topicId: string; noteId: string | null },
  expanded: ReadonlySet<string>,
): boolean {
  if (a.topicId !== b.topicId && bridgeLinkId(a.topicId, b.topicId) === linkId) return true
  const ea = endpointId(a.topicId, a.noteId, expanded)
  const eb = endpointId(b.topicId, b.noteId, expanded)
  return ea !== eb && bridgeLinkId(ea, eb) === linkId
}

/**
 * 선택에 따라 패널에 보일 연결. 최근 답한 순.
 * - link: 그 선(노트 쌍이나 노트와 주제, 또는 주제 쌍)의 연결
 * - topic: 그 주제에 닿은 연결 전부 (주제 안 연결 포함)
 * - null: 빈 배열 (패널은 bridgeOverview를 보인다)
 * confusedOnly면 "이해 안 됨"만 남긴다. expanded는 지금 펼친 주제다 (선 id를 끝점으로 풀 때 쓴다).
 */
export function selectedBridges(
  graph: BridgeGraph,
  selection: BridgeSelection,
  confusedOnly: boolean,
  expanded: ReadonlySet<string> = new Set(),
): Bridge[] {
  if (!selection) return []
  const side = (x: Bridge['a']) => ({ topicId: x.topic.id, noteId: x.evidence.noteId })
  const matches =
    selection.kind === 'link'
      ? (x: Bridge) => linkMatches(selection.id, side(x.a), side(x.b), expanded)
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

/**
 * 그래프를 못 불러왔을 때의 안내 (error.code로 나눈다).
 * VALIDATION_FAILED: 잘못된 요청 (400), NOT_FOUND: 없는 주제 (404). 그 밖은 서버 메시지.
 */
export function graphErrorMessage(e: unknown): string {
  if (isApiError(e, 'VALIDATION_FAILED'))
    return '그래프를 불러오지 못했습니다. 요청한 범위가 올바르지 않습니다.'
  if (isApiError(e, 'NOT_FOUND')) return '그래프를 불러오지 못했습니다. 주제를 찾을 수 없습니다.'
  return `그래프를 불러오지 못했습니다. ${e instanceof Error ? e.message : ''}`.trim()
}
