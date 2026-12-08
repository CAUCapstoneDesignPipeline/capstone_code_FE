import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api'
import {
  BRIDGE_UNASSIGNED_ID,
  type Bridge,
  type BridgeGraph,
  type BridgeStatus,
  type BridgeTopic,
} from '../../api/bridges'
import type { TopicColorKey } from '../../lib/topicColors'
import { BRIDGE_GRAPH_EXAMPLE } from './bridgeFixture'
import {
  bridgeLinkId,
  graphErrorMessage,
  bridgeOverview,
  buildBridgeModel,
  confusedOnlyModel,
  crossBridgeCount,
  linkMatches,
  linkStrands,
  noteNodeId,
  linkSummaryText,
  pendingView,
  readBridgeSeenAt,
  selectedBridges,
  writeBridgeSeenAt,
} from './bridges'

const OS = 'd209413c-3628-5cd4-b731-b8d6d3e4f152'
const DB = '93f556b9-1326-5255-b357-c943b16731c2'
const NET = 'bfdce372-6158-5ad5-91e9-a3e3b712f87a'
const ALGO = '12a90766-9274-547d-843f-f9debf0fc1d8'
const SEC = '9c00b054-e3fd-5f6a-8a80-0f16b44f92c3'
const AI = '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5'
const SWE = 'cb0a56b9-6356-5a97-a224-bc9df55274d9'

const COLORS: ReadonlyMap<string, TopicColorKey> = new Map(
  BRIDGE_GRAPH_EXAMPLE.topics.map((t, i) => [t.id, `topic-${i + 1}` as const]),
)

function topic(id: string, extra: Partial<BridgeTopic> = {}): BridgeTopic {
  return {
    id,
    name: id.toUpperCase(),
    noteCount: 1,
    crossCount: 0,
    internalCount: 0,
    confusedCount: 0,
    ...extra,
  }
}

function bridge(
  id: string,
  a: string,
  b: string,
  answeredAt: string,
  status: BridgeStatus = 'understood',
): Bridge {
  const side = (topicId: string) => ({
    topic: { id: topicId, name: topicId === BRIDGE_UNASSIGNED_ID ? '미분류' : topicId },
    evidence: {
      noteId: `${id}-${topicId}`,
      noteTitle: 'n',
      noteVersion: 1,
      startOffset: 0,
      endOffset: 1,
      quote: 'q',
    },
  })
  return {
    id,
    revision: 1,
    status,
    answeredAt,
    conclusion: 'c',
    relatedKeywords: [],
    a: side(a),
    b: side(b),
    externalKnowledge: null,
    crossTopic: a !== b,
    evidenceLost: false,
  }
}

function graph(topics: BridgeTopic[], bridges: Bridge[], unassigned = topic('x')): BridgeGraph {
  return {
    topics,
    unassigned: {
      noteCount: unassigned.noteCount,
      crossCount: unassigned.crossCount,
      internalCount: unassigned.internalCount,
      confusedCount: unassigned.confusedCount,
    },
    bridges,
    pending: [],
    summary: { understood: 0, confused: 0, known: 0, evidenceLost: 0, pending: 0 },
  }
}

const EMPTY_UNASSIGNED = topic('x', { noteCount: 0 })

describe('bridgeLinkId', () => {
  it('두 주제의 순서와 관계없이 같다', () => {
    expect(bridgeLinkId('a', 'b')).toBe(bridgeLinkId('b', 'a'))
    expect(bridgeLinkId('a', 'b')).not.toBe(bridgeLinkId('a', 'c'))
  })
})

describe('buildBridgeModel (예시 응답)', () => {
  const model = buildBridgeModel(BRIDGE_GRAPH_EXAMPLE, COLORS)

  it('노드는 응답의 주제 순서 그대로이고, 미분류는 연결이 있으면 맨 뒤에 붙는다', () => {
    expect(model.nodes.map((n) => n.id)).toEqual([
      ...BRIDGE_GRAPH_EXAMPLE.topics.map((t) => t.id),
      BRIDGE_UNASSIGNED_ID,
    ])
    const none = model.nodes.at(-1)!
    expect(none).toMatchObject({ name: '미분류', colorKey: 'topic-none', connected: true })
  })

  it('색은 colorKeys에서, 없으면 topic-other', () => {
    expect(model.nodes[0].colorKey).toBe('topic-1')
    const other = buildBridgeModel(BRIDGE_GRAPH_EXAMPLE, new Map())
    expect(other.nodes[0].colorKey).toBe('topic-other')
  })

  it('a·b가 뒤바뀐 연결도 한 선으로 묶고, 이해 안 됨 수를 센다', () => {
    const osDb = model.links.find((l) => l.id === bridgeLinkId(OS, DB))!
    expect(osDb.count).toBe(4)
    expect(osDb.confusedCount).toBe(1)
    // nodes에서 앞에 있는 쪽이 source
    expect(osDb.sourceId).toBe(OS)
    expect(osDb.targetId).toBe(DB)
    expect(osDb.firstAnsweredAt).toBe('2026-11-27T02:15:00Z')
    expect(osDb.lastAnsweredAt).toBe('2026-11-30T05:12:00Z')
    expect(osDb.bridgeIds[0]).toBe('948b2995-58b4-5006-9254-78b29fabf388')
    expect(osDb.bridgeIds).toHaveLength(4)
  })

  it('주제 안 연결은 선이 되지 않는다', () => {
    expect(model.links.every((l) => l.sourceId !== l.targetId)).toBe(true)
    const total = model.links.reduce((acc, l) => acc + l.count, 0)
    expect(total).toBe(crossBridgeCount(BRIDGE_GRAPH_EXAMPLE))
  })

  it('선은 처음 답한 시각 오래된 순이다', () => {
    const times = model.links.map((l) => Date.parse(l.firstAnsweredAt))
    expect([...times].sort((a, b) => a - b)).toEqual(times)
  })

  it('연결이 없는 주제는 connected=false', () => {
    expect(model.nodes.find((n) => n.id === SWE)!.connected).toBe(false)
    expect(model.nodes.find((n) => n.id === AI)!.connected).toBe(true)
  })

  it('노드 크기는 그 주제에 걸린 연결 수다 (답한 연결과 확인할 연결, 주제 안 연결은 한 번)', () => {
    const g = BRIDGE_GRAPH_EXAMPLE
    const expected = (id: string) => {
      let n = 0
      for (const b of g.bridges) if (b.a.topic.id === id || b.b.topic.id === id) n += 1
      const pending = g.pendingNotes
        ? g.pendingNotes.map((p) => ({ a: p.a.topic.id, b: p.b.topic.id, count: p.count }))
        : g.pending.map((p) => ({ a: p.a.id, b: p.b.id, count: p.count }))
      for (const p of pending) if (p.a === id || p.b === id) n += p.count
      return n
    }
    for (const n of model.nodes) expect(n.linkCount).toBe(expected(n.id))
    expect(model.nodes.find((n) => n.id === OS)!.linkCount).toBeGreaterThan(0)
    expect(model.nodes.find((n) => n.id === SWE)!.linkCount).toBe(0)
  })
})

describe('buildBridgeModel (경계)', () => {
  it('연결 0개: 노드만 있고 모두 연결 없음, 미분류는 붙지 않는다', () => {
    const m = buildBridgeModel(graph([topic('a'), topic('b')], [], EMPTY_UNASSIGNED), new Map())
    expect(m.links).toEqual([])
    expect(m.nodes.map((n) => n.id)).toEqual(['a', 'b'])
    expect(m.nodes.every((n) => !n.connected)).toBe(true)
  })

  it('주제 1개: 주제 안 연결만 있으면 선 없이 배지 수만 남는다', () => {
    const g = graph(
      [topic('a', { internalCount: 2 })],
      [
        bridge('1', 'a', 'a', '2026-11-01T00:00:00Z'),
        bridge('2', 'a', 'a', '2026-11-02T00:00:00Z'),
      ],
      EMPTY_UNASSIGNED,
    )
    const m = buildBridgeModel(g, new Map())
    expect(m.links).toEqual([])
    expect(m.nodes).toHaveLength(1)
    expect(m.nodes[0]).toMatchObject({ internalCount: 2, connected: false })
  })

  it('crossTopic=false는 두 id가 달라도 선이 되지 않는다', () => {
    const b = { ...bridge('1', 'a', 'b', '2026-11-01T00:00:00Z'), crossTopic: false }
    const m = buildBridgeModel(graph([topic('a'), topic('b')], [b], EMPTY_UNASSIGNED), new Map())
    expect(m.links).toEqual([])
  })

  it('미분류는 주제 안 연결만 있어도 붙지만 연결 없음으로 둔다', () => {
    const g = graph(
      [topic('a')],
      [bridge('1', 'none', 'none', '2026-11-01T00:00:00Z')],
      topic('x', { noteCount: 2, internalCount: 1 }),
    )
    const m = buildBridgeModel(g, new Map())
    expect(m.nodes.map((n) => n.id)).toEqual(['a', BRIDGE_UNASSIGNED_ID])
    expect(m.nodes[1].connected).toBe(false)
  })

  it('같은 시각이면 id 순으로 정렬한다', () => {
    const t = '2026-11-01T00:00:00Z'
    const g = graph(
      [topic('a'), topic('b'), topic('c')],
      [bridge('z', 'a', 'b', t), bridge('m', 'b', 'a', t), bridge('k', 'c', 'a', t)],
      EMPTY_UNASSIGNED,
    )
    const m = buildBridgeModel(g, new Map())
    expect(m.links.map((l) => l.id)).toEqual([bridgeLinkId('a', 'b'), bridgeLinkId('a', 'c')])
    expect(m.links[0].bridgeIds).toEqual(['m', 'z'])
    expect(selectedBridges(g, { kind: 'topic', id: 'a' }, false).map((b) => b.id)).toEqual([
      'k',
      'm',
      'z',
    ])
  })

  it('시각 표기가 달라도 실제 시각으로 비교한다', () => {
    const g = graph(
      [topic('a'), topic('b')],
      [
        bridge('1', 'a', 'b', '2026-11-01T09:00:00.500Z'),
        bridge('2', 'a', 'b', '2026-11-01T09:00:00Z'),
      ],
      EMPTY_UNASSIGNED,
    )
    const link = buildBridgeModel(g, new Map()).links[0]
    expect(link.firstAnsweredAt).toBe('2026-11-01T09:00:00Z')
    expect(link.bridgeIds).toEqual(['1', '2'])
  })
})

describe('confusedOnlyModel', () => {
  const model = buildBridgeModel(BRIDGE_GRAPH_EXAMPLE, COLORS)
  const only = confusedOnlyModel(BRIDGE_GRAPH_EXAMPLE, COLORS)

  it('이해 안 됨이 있는 선만 남기고 수를 이해 안 됨만으로 다시 센다', () => {
    expect(only.links.map((l) => l.id).sort()).toEqual(
      [bridgeLinkId(OS, DB), bridgeLinkId(SEC, ALGO)].sort(),
    )
    for (const link of only.links) {
      expect(link.count).toBe(1)
      expect(link.confusedCount).toBe(1)
      expect(link.bridgeIds).toHaveLength(1)
    }
    const osDb = only.links.find((l) => l.id === bridgeLinkId(OS, DB))!
    expect(osDb.firstAnsweredAt).toBe('2026-11-29T11:40:00Z')
    expect(osDb.lastAnsweredAt).toBe('2026-11-29T11:40:00Z')
  })

  it('노드는 그대로 두고 주제 안 확인 전 수만 지운다', () => {
    expect(only.nodes.map((n) => n.id)).toEqual(model.nodes.map((n) => n.id))
    expect(only.nodes.every((n) => n.pendingInternal === 0)).toBe(true)
    expect(only.links.every((l) => l.pendingCount === 0)).toBe(true)
  })
})

describe('selectedBridges', () => {
  it('선을 고르면 그 주제 쌍의 연결을 최근 답한 순으로', () => {
    const list = selectedBridges(
      BRIDGE_GRAPH_EXAMPLE,
      { kind: 'link', id: bridgeLinkId(DB, OS) },
      false,
    )
    expect(list.map((b) => b.answeredAt)).toEqual([
      '2026-11-30T05:12:00Z',
      '2026-11-29T11:40:00Z',
      '2026-11-28T08:03:00Z',
      '2026-11-27T02:15:00Z',
    ])
  })

  it('주제를 고르면 주제 안 연결까지 포함한다', () => {
    const list = selectedBridges(BRIDGE_GRAPH_EXAMPLE, { kind: 'topic', id: OS }, false)
    expect(list).toHaveLength(6)
    expect(list.some((b) => !b.crossTopic)).toBe(true)
  })

  it('이해 안 됨만 보기', () => {
    const list = selectedBridges(BRIDGE_GRAPH_EXAMPLE, { kind: 'topic', id: OS }, true)
    expect(list.map((b) => b.status)).toEqual(['confused'])
  })

  it('고르지 않았으면 빈 배열', () => {
    expect(selectedBridges(BRIDGE_GRAPH_EXAMPLE, null, false)).toEqual([])
  })

  it('없는 선은 빈 배열', () => {
    expect(
      selectedBridges(BRIDGE_GRAPH_EXAMPLE, { kind: 'link', id: bridgeLinkId(SWE, NET) }, false),
    ).toEqual([])
  })
})

describe('bridgeOverview', () => {
  it('많이 이어진 쌍 3개와 최근 연결 3개', () => {
    const model = buildBridgeModel(BRIDGE_GRAPH_EXAMPLE, COLORS)
    const overview = bridgeOverview(BRIDGE_GRAPH_EXAMPLE, model)
    expect(overview.topLinks).toHaveLength(3)
    expect(overview.topLinks[0].id).toBe(bridgeLinkId(OS, DB))
    // 나머지는 모두 1개짜리라 최근 답한 순
    expect(overview.topLinks.slice(1).map((l) => l.lastAnsweredAt)).toEqual([
      '2026-11-26T13:30:00Z',
      '2026-11-25T09:00:00Z',
    ])
    expect(overview.recent.map((b) => b.id)).toEqual(
      BRIDGE_GRAPH_EXAMPLE.bridges.slice(0, 3).map((b) => b.id),
    )
  })

  it('연결이 없으면 둘 다 비어 있다', () => {
    const g = graph([topic('a')], [], EMPTY_UNASSIGNED)
    expect(bridgeOverview(g, buildBridgeModel(g, new Map()))).toEqual({
      topLinks: [],
      recent: [],
      pendingLinks: [],
    })
  })
})

describe('crossBridgeCount', () => {
  it('예시 응답의 주제를 넘는 연결 수', () => {
    expect(crossBridgeCount(BRIDGE_GRAPH_EXAMPLE)).toBe(11)
  })

  it('bridges가 잘렸어도 주제별 수(자르기 전)로 센다', () => {
    const g = graph(
      [topic('a', { crossCount: 700 }), topic('b', { crossCount: 700 })],
      [bridge('1', 'a', 'b', '2026-11-01T00:00:00Z')],
      EMPTY_UNASSIGNED,
    )
    expect(crossBridgeCount(g)).toBe(700)
  })

  it('연결 0개', () => {
    expect(crossBridgeCount(graph([topic('a')], [], EMPTY_UNASSIGNED))).toBe(0)
  })
})

describe('readBridgeSeenAt / writeBridgeSeenAt', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function memoryStorage() {
    const data = new Map<string, string>()
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      data,
    }
  }

  it('사용자별로 저장하고 읽는다', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    expect(readBridgeSeenAt('u1')).toBeNull()
    writeBridgeSeenAt('u1', '2026-11-30T00:00:00Z')
    expect(readBridgeSeenAt('u1')).toBe('2026-11-30T00:00:00Z')
    expect(readBridgeSeenAt('u2')).toBeNull()
  })

  it('시각이 아닌 값은 없는 것으로 본다', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    writeBridgeSeenAt('u1', 'garbage')
    expect(readBridgeSeenAt('u1')).toBeNull()
  })

  it('저장소를 쓸 수 없으면 조용히 넘어간다', () => {
    const throwing = () => {
      throw new Error('SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: throwing, setItem: throwing })
    expect(() => writeBridgeSeenAt('u1', '2026-11-30T00:00:00Z')).not.toThrow()
    expect(readBridgeSeenAt('u1')).toBeNull()
  })

  it('localStorage가 아예 없어도 던지지 않는다', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(() => writeBridgeSeenAt('u1', '2026-11-30T00:00:00Z')).not.toThrow()
    expect(readBridgeSeenAt('u1')).toBeNull()
  })
})

describe('확인 전 연결과 알고 있던 내용 (#108)', () => {
  const pend = (a: string, b: string, count: number) => ({
    a: { id: a, name: a },
    b: { id: b, name: b },
    count,
    crossTopic: a !== b,
  })
  const topics = [topic('a'), topic('b'), topic('c')]

  it('답한 연결이 없어도 확인 전 연결이 있으면 선이 되고 두 주제는 연결된 것으로 본다', () => {
    const g = { ...graph(topics, []), pending: [pend('a', 'b', 3)] }
    const model = buildBridgeModel(g, new Map())
    expect(model.links).toHaveLength(1)
    expect(model.links[0]).toMatchObject({ count: 0, pendingCount: 3, firstAnsweredAt: '' })
    expect(model.nodes.filter((n) => n.connected).map((n) => n.id)).toEqual(['a', 'b'])
  })

  it('한 주제 쌍에 답한 연결과 확인 전 연결이 함께 있으면 한 선에 센다. 확인 전만 있는 쌍은 뒤에 둔다', () => {
    const g = {
      ...graph(topics, [
        bridge('1', 'a', 'b', '2026-11-01T00:00:00Z'),
        bridge('2', 'a', 'b', '2026-11-02T00:00:00Z', 'known'),
        { ...bridge('3', 'b', 'a', '2026-11-03T00:00:00Z', 'confused'), evidenceLost: true },
      ]),
      pending: [pend('b', 'c', 1), pend('a', 'b', 2)],
    }
    const { links } = buildBridgeModel(g, new Map())
    expect(links.map((l) => l.id)).toEqual([bridgeLinkId('a', 'b'), bridgeLinkId('b', 'c')])
    expect(links[0]).toMatchObject({
      count: 3,
      confusedCount: 1,
      knownCount: 1,
      lostCount: 1,
      pendingCount: 2,
    })
    expect(linkSummaryText(links[0])).toBe(
      '연결 3 · 이해 안 됨 1 · 알고 있던 내용 1 · 근거 소실 1 · 확인할 연결 2',
    )
  })

  it('가닥은 이해함·이해 안 됨, 알고 있던 내용, 확인 전 순으로 수가 있는 것만', () => {
    const g = {
      ...graph(topics, [
        bridge('1', 'a', 'b', '2026-11-01T00:00:00Z'),
        bridge('2', 'a', 'b', '2026-11-02T00:00:00Z', 'known'),
      ]),
      pending: [pend('a', 'b', 4), pend('b', 'c', 1)],
    }
    const [ab, bc] = buildBridgeModel(g, new Map()).links
    expect(linkStrands(ab)).toEqual([
      { kind: 'answered', count: 1 },
      { kind: 'known', count: 1 },
      { kind: 'pending', count: 4 },
    ])
    expect(linkStrands(bc)).toEqual([{ kind: 'pending', count: 1 }])
  })

  it('주제 안 확인 전 연결은 노드의 수로 센다. 미분류에 닿으면 미분류 노드를 붙인다', () => {
    const g = {
      ...graph(topics, [], EMPTY_UNASSIGNED),
      pending: [pend('a', 'a', 2), pend(BRIDGE_UNASSIGNED_ID, 'c', 1)],
    }
    const model = buildBridgeModel(g, new Map())
    expect(model.nodes.find((n) => n.id === 'a')?.pendingInternal).toBe(2)
    expect(model.nodes.map((n) => n.id)).toContain(BRIDGE_UNASSIGNED_ID)
  })

  it('전체 요약은 확인할 연결이 많은 쌍을 따로 보이고, 가장 많이 이어진 주제에는 답한 쌍만 둔다', () => {
    const g = {
      ...graph(topics, [bridge('1', 'a', 'b', '2026-11-01T00:00:00Z')]),
      pending: [pend('b', 'c', 1), pend('a', 'c', 5)],
    }
    const overview = bridgeOverview(g, buildBridgeModel(g, new Map()))
    expect(overview.topLinks.map((l) => l.id)).toEqual([bridgeLinkId('a', 'b')])
    expect(overview.pendingLinks.map((l) => l.id)).toEqual([
      bridgeLinkId('a', 'c'),
      bridgeLinkId('b', 'c'),
    ])
  })
})

describe('노트 단계 (펼친 주제)', () => {
  /** a 주제의 노트 an과 b 주제의 노트 bn을 잇는 연결 */
  function noteBridge(
    id: string,
    a: string,
    an: string,
    b: string,
    bn: string,
    status: BridgeStatus = 'understood',
  ): Bridge {
    const base = bridge(id, a, b, `2026-11-0${(Number(id) % 9) + 1}T00:00:00Z`, status)
    return {
      ...base,
      crossTopic: a !== b,
      a: { ...base.a, evidence: { ...base.a.evidence, noteId: an, noteTitle: an.toUpperCase() } },
      b: { ...base.b, evidence: { ...base.b.evidence, noteId: bn, noteTitle: bn.toUpperCase() } },
    }
  }
  const g = graph(
    [topic('a'), topic('b'), topic('c')],
    [
      noteBridge('1', 'a', 'a1', 'b', 'b1'),
      noteBridge('2', 'a', 'a1', 'b', 'b1', 'confused'),
      noteBridge('3', 'a', 'a2', 'b', 'b2'),
      noteBridge('4', 'a', 'a1', 'a', 'a3'),
      noteBridge('5', 'b', 'b1', 'c', 'c1'),
    ],
    EMPTY_UNASSIGNED,
  )

  it('접혀 있으면 주제 사이 선만 있고 주제 안 연결은 배지로 센다', () => {
    const m = buildBridgeModel(
      { ...g, topics: g.topics.map((t) => (t.id === 'a' ? { ...t, internalCount: 1 } : t)) },
      new Map(),
    )
    expect(m.nodes.every((n) => n.kind === 'topic')).toBe(true)
    expect(m.links.map((l) => l.id).sort()).toEqual(
      [bridgeLinkId('a', 'b'), bridgeLinkId('b', 'c')].sort(),
    )
    expect(m.nodes.find((n) => n.id === 'a')).toMatchObject({ internalCount: 1, linkedNotes: 3 })
  })

  it('펼친 주제는 이어진 노트만 노드로 내놓고 선은 노트에서 출발한다', () => {
    const m = buildBridgeModel(g, new Map(), new Set(['a']))
    const notes = m.nodes.filter((n) => n.kind === 'note')
    expect(notes.map((n) => n.noteId)).toEqual(['a1', 'a2', 'a3'])
    expect(notes.every((n) => n.topicId === 'a')).toBe(true)
    expect(m.nodes.find((n) => n.id === 'a')).toMatchObject({ expanded: true, internalCount: 0 })
    // 다른 주제는 흐려진다
    expect(m.nodes.find((n) => n.id === 'b')!.dimmed).toBe(true)
    const ids = m.links.map((l) => l.id).sort()
    expect(ids).toEqual(
      [
        bridgeLinkId(noteNodeId('a1'), 'b'),
        bridgeLinkId(noteNodeId('a2'), 'b'),
        bridgeLinkId(noteNodeId('a1'), noteNodeId('a3')),
        bridgeLinkId('b', 'c'),
      ].sort(),
    )
    // 한 노트 쌍의 연결 여럿은 선 하나에 수로 붙는다. 주제 쌍 id는 그대로 남는다
    const a1b = m.links.find((l) => l.id === bridgeLinkId(noteNodeId('a1'), 'b'))!
    expect(a1b).toMatchObject({ count: 2, confusedCount: 1, topicPairId: bridgeLinkId('a', 'b') })
    // 다른 주제와 이어진 노트는 그 주제를 안다 (배치가 그쪽에 가깝게 놓는다)
    expect(notes.find((n) => n.noteId === 'a1')!.partners).toEqual(['b'])
  })

  it('두 주제를 펼치면 선이 노트와 노트를 잇는다', () => {
    const m = buildBridgeModel(g, new Map(), new Set(['a', 'b']))
    expect(m.links.map((l) => l.id)).toContain(bridgeLinkId(noteNodeId('a1'), noteNodeId('b1')))
    expect(m.links.map((l) => l.id)).toContain(bridgeLinkId(noteNodeId('b1'), 'c'))
    expect(m.nodes.filter((n) => n.dimmed).map((n) => n.id)).toEqual(['c'])
  })

  it('이어진 노트가 없는 주제는 펼치지 않는다', () => {
    const lonely = graph([topic('a'), topic('b'), topic('z')], g.bridges, EMPTY_UNASSIGNED)
    const m = buildBridgeModel(lonely, new Map(), new Set(['z']))
    expect(m.nodes.find((n) => n.id === 'z')).toMatchObject({
      expanded: false,
      expandable: false,
      connected: false,
    })
    expect(m.nodes.some((n) => n.kind === 'note')).toBe(false)
  })

  it('주제 안 연결만 있는 주제도 펼칠 수 있고, 펼치면 원 위로 올라온다', () => {
    const inner = graph(
      [topic('a'), topic('b')],
      [noteBridge('1', 'a', 'a1', 'a', 'a2')],
      EMPTY_UNASSIGNED,
    )
    const closed = buildBridgeModel(inner, new Map())
    expect(closed.nodes[0]).toMatchObject({ connected: false, expandable: true })
    const open = buildBridgeModel(inner, new Map(), new Set(['a']))
    expect(open.nodes[0]).toMatchObject({ connected: true, expanded: true })
    expect(open.links.map((l) => l.id)).toEqual([bridgeLinkId(noteNodeId('a1'), noteNodeId('a2'))])
  })

  it('확인 전 연결은 노트 쌍별 수로 펼친 노트 사이에 놓이고, 접으면 주제 쌍으로 합쳐진다', () => {
    const ref = (noteId: string, t: string) => ({
      noteId,
      noteTitle: noteId,
      topic: { id: t, name: t },
    })
    const withPending: BridgeGraph = {
      ...g,
      pending: [
        { a: { id: 'a', name: 'a' }, b: { id: 'c', name: 'c' }, count: 3, crossTopic: true },
      ],
      pendingNotes: [
        { a: ref('a1', 'a'), b: ref('c1', 'c'), count: 2 },
        { a: ref('a4', 'a'), b: ref('c1', 'c'), count: 1 },
      ],
    }
    const closed = buildBridgeModel(withPending, new Map())
    expect(closed.links.find((l) => l.id === bridgeLinkId('a', 'c'))!.pendingCount).toBe(3)
    const open = buildBridgeModel(withPending, new Map(), new Set(['a']))
    expect(open.links.find((l) => l.id === bridgeLinkId(noteNodeId('a1'), 'c'))!.pendingCount).toBe(
      2,
    )
    expect(open.links.find((l) => l.id === bridgeLinkId(noteNodeId('a4'), 'c'))!.pendingCount).toBe(
      1,
    )
    // 확인 전 연결에만 걸린 노트도 이어진 노트다
    expect(open.nodes.some((n) => n.noteId === 'a4')).toBe(true)
  })

  it('노트 쌍별 수가 없는 예전 응답은 펼쳐도 확인 전 선이 주제에 남는다', () => {
    const old: BridgeGraph = {
      ...g,
      pending: [
        { a: { id: 'a', name: 'a' }, b: { id: 'c', name: 'c' }, count: 2, crossTopic: true },
      ],
    }
    delete (old as { pendingNotes?: unknown }).pendingNotes
    const open = buildBridgeModel(old, new Map(), new Set(['a']))
    expect(open.links.find((l) => l.id === bridgeLinkId('a', 'c'))!.pendingCount).toBe(2)
  })

  it('주제 쌍을 고르면 펼친 뒤에도 그 쌍의 연결 전부를 가리킨다', () => {
    const open = new Set(['a', 'b'])
    const pair = { kind: 'link' as const, id: bridgeLinkId('a', 'b') }
    expect(
      selectedBridges(g, pair, false, open)
        .map((x) => x.id)
        .sort(),
    ).toEqual(['1', '2', '3'])
    const one = { kind: 'link' as const, id: bridgeLinkId(noteNodeId('a2'), noteNodeId('b2')) }
    expect(selectedBridges(g, one, false, open).map((x) => x.id)).toEqual(['3'])
    expect(
      linkMatches(one.id, { topicId: 'a', noteId: 'a1' }, { topicId: 'b', noteId: 'b1' }, open),
    ).toBe(false)
  })

  it('이해 안 됨만 보기에서도 펼침과 노드는 그대로다', () => {
    const all = buildBridgeModel(g, new Map(), new Set(['a']))
    const only = confusedOnlyModel(g, new Map(), new Set(['a']))
    expect(only.nodes.map((n) => n.id)).toEqual(all.nodes.map((n) => n.id))
    expect(only.links.map((l) => l.id)).toEqual([bridgeLinkId(noteNodeId('a1'), 'b')])
  })
})

describe('pendingView (그래프의 선, 주제색·라벨 설계서 11장)', () => {
  const base = buildBridgeModel(BRIDGE_GRAPH_EXAMPLE, COLORS)
  // 예시 응답에는 답한 연결과 확인 전 연결이 함께 있는 쌍이 없어 첫 답한 쌍에 확인 전 2개를 더한다
  const firstAnswered = base.links.findIndex((l) => l.count > 0)
  const model = {
    nodes: base.nodes,
    links: base.links.map((l, i) => (i === firstAnswered ? { ...l, pendingCount: 2 } : l)),
  }
  const pendingOnly = model.links.filter((l) => l.count === 0 && l.pendingCount > 0)
  const mixed = model.links.filter((l) => l.count > 0 && l.pendingCount > 0)
  const off = { showAll: false, focus: null, everything: false }

  it('예시 응답에 확인 전만 있는 쌍과 함께 있는 쌍이 있다', () => {
    expect(pendingOnly.length).toBeGreaterThan(0)
    expect(mixed.length).toBeGreaterThan(0)
  })

  it('기본: 답한 연결만 그린다. 함께 있는 쌍은 실선만 남기고 숨긴 수를 남긴다', () => {
    const view = pendingView(model, off)
    expect(view.nodes).toBe(model.nodes)
    expect(view.links.every((l) => l.pendingCount === 0)).toBe(true)
    for (const l of pendingOnly) expect(view.links.some((x) => x.id === l.id)).toBe(false)
    for (const l of mixed) {
      const shown = view.links.find((x) => x.id === l.id)!
      expect(shown.count).toBe(l.count)
      expect(shown.pendingHidden).toBe(l.pendingCount)
      // 말풍선·화면 낭독기는 숨긴 수까지 센다
      expect(linkSummaryText(shown)).toBe(linkSummaryText(l))
    }
  })

  it('주제를 고르면 그 주제가 한쪽인 확인 전 점선을 이름표와 함께 그린다', () => {
    const link = pendingOnly[0]
    const view = pendingView(model, { ...off, focus: { kind: 'topic', id: link.sourceId } })
    const shown = view.links.find((x) => x.id === link.id)!
    expect(shown.pendingCount).toBe(link.pendingCount)
    expect(shown.pendingLabel).toBe(true)
    const others = view.links.filter(
      (x) => x.sourceId !== link.sourceId && x.targetId !== link.sourceId,
    )
    expect(others.every((x) => x.pendingCount === 0)).toBe(true)
  })

  it('선을 고르면 그 쌍의 확인 전 점선만 그린다', () => {
    const link = mixed[0]
    const view = pendingView(model, { ...off, focus: { kind: 'link', id: link.topicPairId } })
    expect(view.links.find((x) => x.id === link.id)!.pendingCount).toBe(link.pendingCount)
    expect(view.links.filter((x) => x.pendingCount > 0)).toHaveLength(1)
  })

  it('"확인할 연결 보기"는 점선을 모두 그리되 이름표는 고른 것에만 단다', () => {
    const view = pendingView(model, { ...off, showAll: true })
    expect(view.links).toHaveLength(model.links.length)
    expect(
      view.links.filter((l) => l.pendingCount > 0).every((l) => l.pendingLabel === false),
    ).toBe(true)
    const focused = pendingView(model, {
      ...off,
      showAll: true,
      focus: { kind: 'link', id: pendingOnly[0].id },
    })
    expect(focused.links.find((l) => l.id === pendingOnly[0].id)!.pendingLabel).toBe(true)
  })

  it('답한 연결이 하나도 없으면 확인할 연결을 모두 그대로 그린다', () => {
    expect(pendingView(model, { ...off, everything: true })).toBe(model)
  })

  it('점선 배지의 수는 그 주제가 한쪽인 확인할 연결 전체다', () => {
    for (const n of base.nodes) {
      let total = 0
      for (const p of BRIDGE_GRAPH_EXAMPLE.pendingNotes ?? [])
        if (p.a.topic.id === n.id || p.b.topic.id === n.id) total += p.count
      if (!BRIDGE_GRAPH_EXAMPLE.pendingNotes)
        for (const p of BRIDGE_GRAPH_EXAMPLE.pending)
          if (p.a.id === n.id || p.b.id === n.id) total += p.count
      expect(n.pendingTotal).toBe(total)
    }
  })

  it('이해 안 됨만 보기와 함께 켜면 확인 전 연결도 넣는다', () => {
    const plain = confusedOnlyModel(BRIDGE_GRAPH_EXAMPLE, COLORS)
    const withPending = confusedOnlyModel(BRIDGE_GRAPH_EXAMPLE, COLORS, new Set(), true)
    expect(plain.links.every((l) => l.pendingCount === 0)).toBe(true)
    expect(withPending.links.some((l) => l.pendingCount > 0)).toBe(true)
    expect(
      withPending.links.filter((l) => l.count > 0).every((l) => l.count === l.confusedCount),
    ).toBe(true)
  })
})

describe('그래프를 못 불러왔을 때의 안내', () => {
  it('error.code로 문구를 나눈다', () => {
    expect(graphErrorMessage(new ApiError('VALIDATION_FAILED', 'x', 400))).toContain(
      '범위가 올바르지 않습니다',
    )
    expect(graphErrorMessage(new ApiError('NOT_FOUND', 'x', 404))).toContain(
      '주제를 찾을 수 없습니다',
    )
    expect(graphErrorMessage(new ApiError('INTERNAL', '서버 오류', 500))).toBe(
      '그래프를 불러오지 못했습니다. 서버 오류',
    )
  })
})
