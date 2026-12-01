import { describe, expect, it } from 'vitest'
import type { Recommendation, TopicGraph, TopicGraphKeyword, TopicGraphTopic } from '../../api'
import type { TopicColorKey } from '../../lib/topicColors'
import {
  refreshPathNames,
  topicAt,
  GALAXY_LEVEL_ZOOM,
  levelTopics,
  renderedToModel,
  zoomStep,
  colorTopicId,
  currentTopicId,
  directKeywords,
  enter,
  galaxyElements,
  goTo,
  guestHomeName,
  guestHomePath,
  guestRelations,
  isConfusedKnowledge,
  isRecommendedKeyword,
  keywordDiameter,
  knowledgeChatRecommendation,
  keywordDocs,
  levelSummary,
  ROOT,
  topicDiameter,
  topicSubtitle,
  up,
} from './galaxy'

const topic = (id: string, over: Partial<TopicGraphTopic> = {}): TopicGraphTopic => ({
  id,
  name: id,
  keywordCount: 2,
  hasChildren: false,
  childTopicCount: 0,
  hasRecommended: false,
  hasConfused: false,
  ...over,
})

const keyword = (id: string, topicId: string, over: Partial<TopicGraphKeyword> = {}) =>
  ({
    id,
    label: id,
    conceptCount: 1,
    origin: 'extracted',
    topicId,
    confused: false,
    documents: [{ noteId: `note-${id}`, title: `${id} 노트` }],
    ...over,
  }) satisfies TopicGraphKeyword

const net = { id: 'net', name: '네트워크' }
const transport = { id: 'transport', name: '전송 계층' }
const congestion = { id: 'congestion', name: '혼잡 제어' }

describe('단계 이동 (11/18 회의)', () => {
  it('들어가기: 경로 끝에 주제가 붙고, 지금 주제가 된다', () => {
    const p1 = enter(ROOT, net)
    const p2 = enter(p1, transport)
    const p3 = enter(p2, congestion)
    expect(p3).toEqual([net, transport, congestion])
    expect(currentTopicId(ROOT)).toBeNull()
    expect(currentTopicId(p3)).toBe('congestion')
  })

  it('들어가기는 이름과 id만 기억한다 (노드의 다른 값은 버린다)', () => {
    expect(enter(ROOT, topic('net', { name: '네트워크' }))).toEqual([net])
  })

  it('나오기: 한 단계 위로, 최상위면 그대로', () => {
    expect(up([net, transport])).toEqual([net])
    expect(up([net])).toEqual([])
    expect(up(ROOT)).toBe(ROOT)
  })

  it('경로 이동: i번째 칸으로 (−1 = 전체), 지금 칸이나 범위 밖이면 그대로', () => {
    const path = [net, transport, congestion]
    expect(goTo(path, -1)).toEqual([])
    expect(goTo(path, 0)).toEqual([net])
    expect(goTo(path, 1)).toEqual([net, transport])
    expect(goTo(path, 2)).toBe(path)
    expect(goTo(path, 5)).toBe(path)
    expect(goTo(path, -2)).toBe(path)
  })

  it('색은 최상위 주제 기준: 최상위 단계는 노드 자신, 안에서는 경로의 첫 주제', () => {
    expect(colorTopicId(ROOT, 'db')).toBe('db')
    expect(colorTopicId([net, transport], 'anything')).toBe('net')
  })
})

describe('바로 속한 키워드만', () => {
  const keywords = [
    keyword('idem', 'net'),
    keyword('tcp', 'transport'),
    keyword('cwnd', 'congestion'),
  ]

  it('지금 주제에 바로 속한 키워드만 고른다 (하위 주제의 키워드는 빼고)', () => {
    expect(directKeywords(keywords, 'net').map((k) => k.id)).toEqual(['idem'])
    expect(directKeywords(keywords, 'transport').map((k) => k.id)).toEqual(['tcp'])
  })

  it('최상위에는 키워드가 없다', () => {
    expect(directKeywords(keywords, null)).toEqual([])
  })
})

describe('그릴 요소', () => {
  const colors = new Map<string, TopicColorKey>([
    ['net', 'topic-1'],
    ['db', 'topic-2'],
  ])

  it('최상위: 주제만, 색은 그 주제, 크기는 키워드 수, 안에 추천 지식이 있으면 점 표시', () => {
    const graph: TopicGraph = {
      topics: [
        topic('net', { keywordCount: 12, childTopicCount: 2, hasRecommended: true }),
        topic('db', { keywordCount: 0 }),
      ],
      keywords: [],
      edges: [{ sourceId: 'net', targetId: 'db' }],
      unassigned: null,
    }
    const { nodes, edges } = galaxyElements(graph, ROOT, colors)
    expect(nodes.map((n) => [n.data.id, n.data.colorKey, n.classes])).toEqual([
      ['db', 'topic-2', 'topic'],
      ['net', 'topic-1', 'topic has-recommended'],
    ])
    expect(nodes.find((n) => n.data.id === 'net')?.data.size).toBe(topicDiameter(12))
    expect(nodes.find((n) => n.data.id === 'net')?.data.label).toBe('net\n하위 주제 2 · 키워드 12')
    expect(edges).toEqual([{ data: { id: 'db|net', source: 'db', target: 'net' }, classes: '' }])
  })

  it('주제 안: 하위 주제 + 바로 속한 키워드. 추천 지식 키워드는 recommended(◆), 색은 최상위 주제', () => {
    const graph: TopicGraph = {
      topics: [topic('transport', { hasRecommended: true })],
      keywords: [
        keyword('idem', 'net', { conceptCount: 3 }),
        keyword('write', 'net', { origin: 'generated' }),
        // BE가 하위 주제의 키워드를 섞어 줘도 그리지 않는다
        keyword('tcp', 'transport'),
      ],
      edges: [
        { sourceId: 'idem', targetId: 'write' },
        { sourceId: 'write', targetId: 'idem' },
        { sourceId: 'idem', targetId: 'tcp' },
        { sourceId: 'idem', targetId: 'idem' },
      ],
      unassigned: null,
    }
    const { nodes, edges } = galaxyElements(graph, [net], colors)
    expect(nodes.map((n) => [n.data.id, n.data.kind, n.data.colorKey, n.classes])).toEqual([
      ['transport', 'topic', 'topic-1', 'topic has-recommended'],
      ['idem', 'keyword', 'topic-1', 'keyword'],
      ['write', 'keyword', 'topic-1', 'keyword recommended'],
    ])
    expect(nodes.find((n) => n.data.id === 'idem')?.data.size).toBe(keywordDiameter(3))
    // 같은 쌍은 한 번만, 이 단계에 없는 끝(tcp)·자기 자신으로 가는 선은 뺀다
    expect(edges.map((e) => e.data.id)).toEqual(['idem|write'])
  })

  it('색을 모르는 주제는 기타 색', () => {
    const graph: TopicGraph = { topics: [topic('x')], keywords: [], edges: [], unassigned: null }
    expect(galaxyElements(graph, ROOT, colors).nodes[0].data.colorKey).toBe('topic-other')
  })
})

describe('키워드 문서 · 문구', () => {
  const graph: TopicGraph = {
    topics: [],
    keywords: [keyword('idem', 'net'), keyword('tcp', 'transport')],
    edges: [],
    unassigned: null,
  }

  it('누른 키워드의 문서. 이 단계에 없거나 고르지 않았으면 null', () => {
    expect(keywordDocs(graph, [net], 'idem')?.documents).toEqual([
      { noteId: 'note-idem', title: 'idem 노트' },
    ])
    expect(keywordDocs(graph, [net], 'tcp')).toBeNull()
    expect(keywordDocs(graph, [net], null)).toBeNull()
  })

  it('주제 둘째 줄과 상단 요약 (W3-22d·e)', () => {
    expect(topicSubtitle(topic('a', { childTopicCount: 2, keywordCount: 4 }), false)).toBe(
      '하위 주제 2 · 키워드 4',
    )
    expect(topicSubtitle(topic('a', { keywordCount: 5 }), false)).toBe('키워드 5')
    expect(topicSubtitle(topic('a', { keywordCount: 3 }), true)).toBe('하위 주제 · 키워드 3')
    expect(levelSummary(ROOT, 4, 0)).toBe('최상위 주제 4')
    expect(levelSummary([net], 2, 4)).toBe('하위 주제 2 · 키워드 4')
  })

  it('노드 크기는 범위 안에서 커진다', () => {
    expect(topicDiameter(0)).toBeLessThan(topicDiameter(4))
    expect(topicDiameter(100)).toBe(topicDiameter(1000))
    expect(keywordDiameter(0)).toBeLessThan(keywordDiameter(3))
    expect(keywordDiameter(100)).toBe(keywordDiameter(1000))
  })
})

describe('휠 줌으로 들어갈 주제는 마우스 위치로 고른다', () => {
  // 화면 1000×600, 기준 배율 1, pan 0. 가운데 주제(400~600)와 오른쪽 가장자리 주제(850~950)
  const center = { id: 'center', circle: { x: 500, y: 300, r: 100 } }
  const edge = { id: 'edge', circle: { x: 900, y: 300, r: 50 } }
  const topics = [center, edge]
  const viewportCenter = { x: 500, y: 300 }
  /** Cytoscape 휠 줌: 마우스(화면 좌표) 아래의 그래프 점을 고정한 채 zoom배로 확대한 뒤의 pan */
  const panAfterWheel = (mouse: { x: number; y: number }, zoom: number) => ({
    x: mouse.x - mouse.x * zoom,
    y: mouse.y - mouse.y * zoom,
  })

  it('가장자리 주제에 마우스를 두고 기준의 1.8배로 확대하면 그 주제로 들어간다', () => {
    const mouse = { x: 900, y: 300 }
    const zoom = GALAXY_LEVEL_ZOOM
    const pan = panAfterWheel(mouse, zoom)
    expect(
      zoomStep({
        zoom,
        baseZoom: 1,
        point: renderedToModel(mouse, pan, zoom),
        topics,
        canGoUp: false,
      }),
    ).toEqual({ kind: 'enter', topicId: 'edge' })
    // 화면 가운데로 고르면 마우스까지 거리의 일부만 따라가 가장자리 주제에 닿지 못한다 (고치기 전 동작)
    const byCenter = renderedToModel(viewportCenter, pan, zoom)
    expect(byCenter.x).toBeLessThan(edge.circle.x - edge.circle.r)
  })

  it('마우스가 빈 곳이면 들어가지 않는다 (화면 가운데에 주제가 있어도)', () => {
    const mouse = { x: 720, y: 520 }
    const zoom = GALAXY_LEVEL_ZOOM
    const pan = panAfterWheel(mouse, zoom)
    expect(
      zoomStep({
        zoom,
        baseZoom: 1,
        point: renderedToModel(mouse, pan, zoom),
        topics,
        canGoUp: true,
      }),
    ).toBeNull()
  })

  it('− + 버튼은 화면 가운데 기준', () => {
    const zoom = GALAXY_LEVEL_ZOOM
    // 가운데를 고정점으로 확대
    const pan = panAfterWheel(viewportCenter, zoom)
    expect(
      zoomStep({
        zoom,
        baseZoom: 1,
        point: renderedToModel(viewportCenter, pan, zoom),
        topics,
        canGoUp: false,
      }),
    ).toEqual({ kind: 'enter', topicId: 'center' })
  })

  it('기준 배율 근처면 그대로, 1/1.8배 이하로 축소하면 위로 (최상위면 그대로)', () => {
    const point = { x: 900, y: 300 }
    expect(zoomStep({ zoom: 1.5, baseZoom: 1, point, topics, canGoUp: true })).toBeNull()
    expect(
      zoomStep({ zoom: 1 / GALAXY_LEVEL_ZOOM, baseZoom: 1, point, topics, canGoUp: true }),
    ).toEqual({ kind: 'up' })
    expect(zoomStep({ zoom: 0.3, baseZoom: 1, point, topics, canGoUp: false })).toBeNull()
  })
})

describe('미분류 노트의 키워드', () => {
  const colors = new Map<string, TopicColorKey>([['net', 'topic-1']])
  const root: TopicGraph = {
    topics: [topic('net')],
    keywords: [],
    edges: [],
    unassigned: { keywordCount: 2, hasRecommended: false, hasConfused: false },
  }

  it('최상위 끝에 "미분류" 노드(topic-none 색)를 둔다', () => {
    const { nodes } = galaxyElements(root, ROOT, colors)
    expect(nodes.map((n) => [n.data.id, n.data.colorKey, n.data.label])).toEqual([
      ['net', 'topic-1', 'net\n키워드 2'],
      ['none', 'topic-none', '미분류\n키워드 2'],
    ])
    expect(levelTopics(root, ROOT).map((t) => t.name)).toEqual(['net', '미분류'])
  })

  it('미분류 키워드가 없거나 하위 단계면 미분류 노드가 없다', () => {
    expect(
      levelTopics(
        { ...root, unassigned: { keywordCount: 0, hasRecommended: false, hasConfused: false } },
        ROOT,
      ),
    ).toHaveLength(1)
    expect(levelTopics({ ...root, unassigned: null }, ROOT)).toHaveLength(1)
    expect(levelTopics(root, [net])).toHaveLength(1)
  })

  it('미분류에 들어가면 주제가 없는 키워드(topicId null)만, 색은 topic-none', () => {
    const inside: TopicGraph = {
      topics: [],
      keywords: [keyword('cache', 'net'), { ...keyword('ttl', 'net'), topicId: null }],
      edges: [],
      unassigned: null,
    }
    const path = enter(ROOT, { id: 'none', name: '미분류' })
    expect(directKeywords(inside.keywords, 'none').map((k) => k.id)).toEqual(['ttl'])
    const { nodes } = galaxyElements(inside, path, colors)
    expect(nodes.map((n) => [n.data.id, n.data.colorKey])).toEqual([['ttl', 'topic-none']])
  })
})

describe('원 판정은 중심 거리로 (리뷰 7)', () => {
  const big = { id: 'big', circle: { x: 0, y: 0, r: 100 } }
  const small = { id: 'small', circle: { x: 120, y: 0, r: 40 } }

  it('네모 상자의 빈 모서리는 주제가 아니다', () => {
    // (90, 90)은 상자(−100~100) 안이지만 원 밖 (거리 127)
    expect(topicAt({ x: 90, y: 90 }, [big])).toBeNull()
    expect(topicAt({ x: 60, y: 60 }, [big])).toBe('big')
  })

  it('겹치면 중심에 가장 가까운 주제 (id 순이 아니라)', () => {
    // (95, 0): big 중심까지 95, small 중심까지 25
    expect(topicAt({ x: 95, y: 0 }, [big, small])).toBe('small')
    expect(topicAt({ x: 95, y: 0 }, [small, big])).toBe('small')
  })
})

describe('주제 목록은 한 번에 만든다 (리뷰 10)', () => {
  it('주제는 id 순, 미분류는 맨 끝에 하나. 그린 목록을 화면이 그대로 쓴다', () => {
    const graph: TopicGraph = {
      topics: [topic('z'), topic('a')],
      keywords: [],
      edges: [],
      unassigned: { keywordCount: 1, hasRecommended: false, hasConfused: false },
    }
    const elements = galaxyElements(graph, ROOT, new Map())
    expect(elements.topics.map((t) => t.id)).toEqual(['a', 'z', 'none'])
    expect(levelTopics(graph, ROOT).map((t) => t.id)).toEqual(['a', 'z', 'none'])
    // 응답의 주제 배열은 바꾸지 않는다
    expect(graph.topics.map((t) => t.id)).toEqual(['z', 'a'])
  })

  it('그린 키워드 목록(바로 속한 것만)을 함께 준다', () => {
    const graph: TopicGraph = {
      topics: [],
      keywords: [keyword('b', 'net'), keyword('a', 'net'), keyword('x', 'transport')],
      edges: [],
      unassigned: null,
    }
    expect(galaxyElements(graph, [net], new Map()).keywords.map((k) => k.id)).toEqual(['a', 'b'])
  })
})

describe('경로 이름은 받은 데이터 기준 (리뷰 3)', () => {
  const root: TopicGraph = {
    topics: [topic('net', { name: '네트워크(새 이름)' })],
    keywords: [],
    edges: [],
    unassigned: null,
  }
  const netLevel: TopicGraph = {
    topics: [topic('transport', { name: '전송' })],
    keywords: [],
    edges: [],
    unassigned: null,
  }
  const levelOf = (id: string | null) => (id === null ? root : id === 'net' ? netLevel : undefined)

  it('각 칸의 이름을 바로 위 단계의 목록에서 고친다', () => {
    expect(refreshPathNames([net, transport, congestion], levelOf)).toEqual([
      { id: 'net', name: '네트워크(새 이름)' },
      { id: 'transport', name: '전송' },
      // 아직 받지 않은 단계(transport 안)는 그대로
      congestion,
    ])
  })

  it('바뀐 것이 없으면 같은 배열', () => {
    const path = [{ id: 'net', name: '네트워크(새 이름)' }]
    expect(refreshPathNames(path, levelOf)).toBe(path)
  })
})

describe('"이해 안 됨" 응답값을 요소 데이터와 표시로 반영', () => {
  it('키워드는 confused, 주제는 hasConfused, 미분류는 unassigned.hasConfused', () => {
    const root: TopicGraph = {
      topics: [topic('net', { hasConfused: true }), topic('db')],
      keywords: [],
      edges: [],
      unassigned: { keywordCount: 1, hasRecommended: false, hasConfused: true },
    }
    expect(
      galaxyElements(root, ROOT, new Map()).nodes.map((n) => [n.data.id, n.data.confused]),
    ).toEqual([
      ['db', false],
      ['net', true],
      ['none', true],
    ])
    const level: TopicGraph = {
      topics: [],
      keywords: [keyword('a', 'net', { confused: true }), keyword('b', 'net')],
      edges: [],
      unassigned: null,
    }
    const { nodes } = galaxyElements(level, [net], new Map())
    expect(nodes.map((n) => [n.data.id, n.data.confused, n.classes])).toEqual([
      ['a', true, 'keyword confused'],
      ['b', false, 'keyword'],
    ])
  })
})

describe('이해 안 됨 표시 (Issue #49, 12/01: 빨간 바깥 링 + 빨간 문구)', () => {
  it('◆와 주제 색을 유지하며 라벨과 따로 빨간 문구 줄을 더하고 false 응답이면 제거한다', () => {
    const graph: TopicGraph = {
      topics: [],
      keywords: [keyword('k', 'net', { origin: 'generated', confused: true })],
      edges: [],
      unassigned: null,
    }
    const colors = new Map<string, TopicColorKey>([['net', 'topic-1']])
    const marked = galaxyElements(graph, [net], colors).nodes[0]
    expect(marked.classes).toBe('keyword recommended confused')
    // 라벨(한 색)에는 넣지 않고 빨간 줄로 따로 그린다
    expect(marked.data.label).toBe('k')
    expect(marked.data.marks).toEqual([{ kind: 'confused', text: '? 이해 안 됨' }])
    expect(marked.data.colorKey).toBe('topic-1')
    graph.keywords[0].confused = false
    const cleared = galaxyElements(graph, [net], colors).nodes[0]
    expect(cleared.classes).toBe('keyword recommended')
    expect(cleared.data.label).toBe('k')
    expect(cleared.data.marks).toEqual([])
  })

  it('하위 포함 주제와 미분류에 표시하면서 추천 점도 유지한다', () => {
    const graph: TopicGraph = {
      topics: [topic('net', { hasConfused: true, hasRecommended: true })],
      keywords: [],
      edges: [],
      unassigned: { keywordCount: 1, hasRecommended: false, hasConfused: true },
    }
    const nodes = galaxyElements(graph, ROOT, new Map()).nodes
    expect(nodes[0].classes).toBe('topic has-recommended confused')
    expect(nodes[0].data.label).toBe('net\n키워드 2')
    expect(nodes[1].data.label).toBe('미분류\n키워드 1')
    expect(nodes.map((n) => n.data.marks)).toEqual([
      [{ kind: 'confused', text: '? 이해 안 됨' }],
      [{ kind: 'confused', text: '? 이해 안 됨' }],
    ])
  })
})

describe('다른 주제 키워드 (손님, 12/01 결정 B안 · W3-23a·b)', () => {
  const db = { id: 'db', name: 'DB' }
  const evidence = (quote: string) => ({
    noteId: 'note-tx',
    noteTitle: '트랜잭션',
    noteVersion: 3,
    startOffset: 0,
    endOffset: quote.length,
    quote,
  })
  const guest = (id: string, over: Partial<TopicGraphKeyword> = {}) =>
    keyword(id, 'db', { external: true, homePath: [db], ...over })
  const graph = (): TopicGraph => ({
    topics: [topic('transport', { name: '전송 계층' })],
    keywords: [
      keyword('retry', 'net', { label: '재시도' }),
      keyword('idem', 'net', { label: '멱등성' }),
      guest('tx', { label: '트랜잭션' }),
      guest('deadlock', { label: '데드락' }),
    ],
    edges: [
      { sourceId: 'retry', targetId: 'idem' },
      {
        sourceId: 'retry',
        targetId: 'tx',
        relationCount: 2,
        evidence: [evidence('데드락으로 중단된 트랜잭션은 다시 실행한다.')],
      },
      { sourceId: 'tx', targetId: 'idem' },
      { sourceId: 'transport', targetId: 'deadlock' },
      // 손님끼리: BE가 주더라도 그리지 않는다
      { sourceId: 'tx', targetId: 'deadlock' },
    ],
    unassigned: null,
  })
  const colors = new Map<string, TopicColorKey>([
    ['net', 'topic-1'],
    ['db', 'topic-2'],
  ])

  it('손님은 home이 다른 주제여도 이 단계에 그린다. 바로 속한 키워드와 따로 센다', () => {
    const el = galaxyElements(graph(), [net], colors)
    expect(el.keywords.map((k) => k.id)).toEqual(['idem', 'retry'])
    expect(el.guests.map((k) => k.id)).toEqual(['deadlock', 'tx'])
    expect(directKeywords(graph().keywords, 'net').map((k) => k.id)).toContain('tx')
    expect(levelSummary([net], 1, el.keywords.length, el.guests.length)).toBe(
      '하위 주제 1 · 키워드 2 · 다른 주제 키워드 2',
    )
  })

  it('빈 원(guest) + home 최상위 주제 색, 아래 "DB ↗" 줄. 이해 안 됨이면 그 아래 빨간 줄', () => {
    const g = graph()
    g.keywords[2].confused = true
    const tx = galaxyElements(g, [net], colors).nodes.find((n) => n.data.id === 'tx')!
    expect(tx.classes).toBe('keyword guest confused')
    expect(tx.data.colorKey).toBe('topic-2')
    expect(tx.data.label).toBe('트랜잭션')
    expect(tx.data.marks).toEqual([
      { kind: 'home', text: 'DB ↗', colorKey: 'topic-2' },
      { kind: 'confused', text: '? 이해 안 됨' },
    ])
  })

  it('손님과의 선은 cross(점선), 주제 안 선은 실선, 손님끼리의 선은 뺀다', () => {
    const { edges } = galaxyElements(graph(), [net], colors)
    expect(edges.map((e) => [e.data.id, e.classes])).toEqual([
      ['deadlock|transport', 'cross'],
      ['idem|retry', ''],
      ['idem|tx', 'cross'],
      ['retry|tx', 'cross'],
    ])
  })

  it('home 경로: 하위 주제 home이면 그 주제 이름, 미분류면 "미분류", 경로가 없으면 "↗" 줄 없이 기타 색', () => {
    const deep = guest('lock', { homePath: [db, { id: 'conc', name: '동시성' }] })
    expect(guestHomeName(deep)).toBe('동시성')
    expect(guestHomePath(deep)).toEqual([db, { id: 'conc', name: '동시성' }])
    const loose = guest('ttl', { topicId: null, homePath: [{ id: 'none', name: '' }] })
    expect(guestHomeName(loose)).toBe('미분류')
    expect(guestHomePath(loose)).toEqual([{ id: 'none', name: '미분류' }])
    const unknown = guest('x', { homePath: undefined })
    expect(guestHomePath(unknown)).toBeNull()
    const g: TopicGraph = { topics: [], keywords: [unknown, loose], edges: [], unassigned: null }
    const nodes = galaxyElements(g, [net], colors).nodes
    expect(nodes.map((n) => [n.data.id, n.data.colorKey, n.data.marks])).toEqual([
      ['ttl', 'topic-none', [{ kind: 'home', text: '미분류 ↗', colorKey: 'topic-none' }]],
      ['x', 'topic-other', []],
    ])
  })

  it('필드가 없는 지금 BE 응답은 손님 없이 그대로 (external 없음 = 바로 속한 키워드만)', () => {
    const g = graph()
    for (const k of g.keywords) delete k.external
    const el = galaxyElements(g, [net], colors)
    expect(el.guests).toEqual([])
    expect(el.keywords.map((k) => k.id)).toEqual(['idem', 'retry'])
    expect(el.edges.every((e) => e.classes === '')).toBe(true)
  })

  it('손님 팝업의 관계: 그려진 선만, 이름 순, 관계 수·근거. 필드가 없으면 관계 1개·근거 없음', () => {
    const g = graph()
    const el = galaxyElements(g, [net], colors)
    expect(guestRelations(g, el, 'tx')).toEqual([
      { otherId: 'idem', otherLabel: '멱등성', relationCount: 1, evidence: [] },
      {
        otherId: 'retry',
        otherLabel: '재시도',
        relationCount: 2,
        evidence: [evidence('데드락으로 중단된 트랜잭션은 다시 실행한다.')],
      },
    ])
    // 하위 주제 노드와의 관계도 이 주제와의 관계다. 손님끼리(트랜잭션)는 뺀다
    expect(guestRelations(g, el, 'deadlock').map((r) => r.otherLabel)).toEqual(['전송 계층'])
  })
})

describe('"이해가 안 됨" 지식 노드 ◇ (12/01 결정 4 · W3-23c, BE #170 가정)', () => {
  const db = { id: 'db', name: 'DB' }
  const recommendation = {
    id: 'rec-1',
    revision: 1,
    freshness: 'current',
    evidenceA: {
      noteId: 'n1',
      noteTitle: '재시도 정책',
      noteVersion: 1,
      startOffset: 0,
      endOffset: 1,
      quote: 'a',
    },
    evidenceB: {
      noteId: 'n2',
      noteTitle: '트랜잭션',
      noteVersion: 1,
      startOffset: 0,
      endOffset: 1,
      quote: 'b',
    },
    externalKnowledge: null,
    conclusion: '결론',
    relatedKeywords: ['재시도', '트랜잭션'],
  } satisfies Recommendation
  const knowledge = (over: Partial<TopicGraphKeyword> = {}) =>
    keyword('know', 'net', {
      label: '트랜잭션 재실행 조건',
      origin: 'generated',
      understanding: 'confused',
      recommendation,
      ...over,
    })
  const graph = (k: TopicGraphKeyword): TopicGraph => ({
    topics: [],
    keywords: [
      keyword('retry', 'net', { label: '재시도', confused: true }),
      keyword('tx', 'db', { label: '트랜잭션', external: true, homePath: [db], confused: true }),
      k,
    ],
    edges: [
      { sourceId: 'know', targetId: 'retry' },
      { sourceId: 'know', targetId: 'tx' },
    ],
    unassigned: null,
  })

  it('confused 지식은 ◇(knowledge-confused): ◆·빨간 바깥 링이 아니고 "? 이해 안 됨" 줄', () => {
    const node = galaxyElements(graph(knowledge()), [net], new Map()).nodes.find(
      (n) => n.data.id === 'know',
    )!
    expect(node.classes).toBe('keyword knowledge-confused')
    expect(node.data.label).toBe('트랜잭션 재실행 조건')
    expect(node.data.marks).toEqual([{ kind: 'confused', text: '? 이해 안 됨' }])
    expect(isRecommendedKeyword(knowledge())).toBe(false)
  })

  it('경로 키워드와 이어진다: 이 주제 키워드는 실선, 손님이면 점선', () => {
    const { edges } = galaxyElements(graph(knowledge()), [net], new Map())
    expect(edges.map((e) => [e.data.id, e.classes])).toEqual([
      ['know|retry', ''],
      ['know|tx', 'cross'],
    ])
  })

  it('understood로 바뀌면 같은 노드가 ◆(recommended), 챗봇은 열지 않는다', () => {
    const k = knowledge({ understanding: 'understood' })
    const node = galaxyElements(graph(k), [net], new Map()).nodes.find((n) => n.data.id === 'know')!
    expect(node.classes).toBe('keyword recommended')
    expect(node.data.marks).toEqual([])
    expect(knowledgeChatRecommendation(k)).toBeNull()
  })

  it('◇를 누르면 열 추천: confused 지식의 recommendation. 추천을 받지 못했으면 null(문서 팝업)', () => {
    expect(knowledgeChatRecommendation(knowledge())).toBe(recommendation)
    expect(knowledgeChatRecommendation(knowledge({ recommendation: undefined }))).toBeNull()
    // extracted 키워드의 understanding은 보지 않는다
    const extracted = keyword('x', 'net', { understanding: 'confused', recommendation })
    expect(isConfusedKnowledge(extracted)).toBe(false)
    expect(knowledgeChatRecommendation(extracted)).toBeNull()
  })

  it('understanding이 없는 지금 BE 응답의 generated 키워드는 전처럼 ◆', () => {
    const k = knowledge({ understanding: undefined, recommendation: undefined })
    expect(isRecommendedKeyword(k)).toBe(true)
    const node = galaxyElements(graph(k), [net], new Map()).nodes.find((n) => n.data.id === 'know')!
    expect(node.classes).toBe('keyword recommended')
  })
})
