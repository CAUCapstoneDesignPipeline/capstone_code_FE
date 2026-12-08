import { describe, expect, it } from 'vitest'
import type { OpenRecommendation } from '../api'
import {
  groupTintTopics,
  type DiscoveryGroup,
  cardsForNote,
  discoveryGroupLabel,
  discoveryGroups,
  discoverySections,
  topicPairId,
  waitingCountsByNote,
  waitingCountsByTopic,
  waitingForSelection,
} from './openRecommendations'
import { ANALOGY, ETHERNET_ID, openAnalogy, SCHEDULING_ID } from '../test/analogyFixture'

const OS = { id: 'os', name: '운영체제' }
const DB = { id: 'db', name: '데이터베이스' }
const NONE = { id: 'none', name: '미분류' }

function rec(
  id: string,
  a: string,
  b: string,
  topicA = OS,
  topicB = DB,
  extra: Partial<OpenRecommendation> = {},
): OpenRecommendation {
  const ev = (noteId: string) => ({
    noteId,
    noteTitle: `${noteId} 제목`,
    noteVersion: 1,
    startOffset: 0,
    endOffset: 2,
    quote: `${noteId} 문장`,
  })
  return {
    id,
    revision: 1,
    freshness: 'current',
    evidenceA: ev(a),
    evidenceB: ev(b),
    externalKnowledge: null,
    conclusion: `${id} 결론`,
    relatedKeywords: [],
    status: 'pending',
    topicA,
    topicB,
    createdAt: '2026-12-01T00:00:00Z',
    answeredSameNotes: 0,
    ...extra,
  }
}

describe('노트 패널의 카드 (cardsForNote)', () => {
  it('근거 B 쪽 노트를 열어도 카드가 오고, 근거 A가 그 노트가 되게 돌린다', () => {
    const list = [rec('r1', 'p', 'q'), rec('r2', 'x', 'y')]
    expect(cardsForNote(list, 'p').map((c) => c.evidenceA.noteId)).toEqual(['p'])
    const fromB = cardsForNote(list, 'q')
    expect(fromB.map((c) => [c.id, c.evidenceA.noteId, c.evidenceB.noteId])).toEqual([
      ['r1', 'q', 'p'],
    ])
    // 목록 항목의 덧붙은 값(status, topicA 등)은 카드에 넣지 않는다
    expect(Object.keys(fromB[0]).sort()).toEqual(
      [
        'conclusion',
        'evidenceA',
        'evidenceB',
        'externalKnowledge',
        'freshness',
        'id',
        'relatedKeywords',
        'revision',
      ].sort(),
    )
  })

  it('비슷한 개념 카드는 kind·analogy를 남긴다. kind만 온 새 결론 카드도 그대로 둔다', () => {
    const [card] = cardsForNote([openAnalogy()], ETHERNET_ID)
    expect(card.kind).toBe('analogy')
    expect(card.analogy).toEqual(ANALOGY)
    const [conclusion] = cardsForNote([rec('r1', 'p', 'q', OS, DB, { kind: 'conclusion' })], 'p')
    expect(conclusion.kind).toBe('conclusion')
    expect('analogy' in conclusion).toBe(false)
  })

  it('B 쪽 노트에서 열면 대응 항목·근거·제목 경로의 A·B도 함께 돌린다', () => {
    const [card] = cardsForNote([openAnalogy()], SCHEDULING_ID)
    expect(card.evidenceA.noteId).toBe(SCHEDULING_ID)
    expect(card.analogy?.headingPathA).toEqual(ANALOGY.headingPathB)
    expect(card.analogy?.headingPathB).toEqual(ANALOGY.headingPathA)
    expect(card.analogy?.mappings.map((m) => [m.itemA, m.itemB])).toEqual([
      ['CPU', '버스'],
      ['time quantum', '프레임 길이 상한 1500바이트'],
    ])
    expect(card.analogy?.mappings.every((m) => m.evidenceA.noteId === SCHEDULING_ID)).toBe(true)
    // 공통 발상과 다른 점은 그대로
    expect(card.analogy?.idea).toBe(ANALOGY.idea)
    expect(card.analogy?.difference).toBe(ANALOGY.difference)
  })

  it('이해가 안 됨만 남긴 추천도 패널에는 남는다', () => {
    const list = [rec('r1', 'p', 'q', OS, DB, { status: 'confused' })]
    expect(cardsForNote(list, 'p')).toHaveLength(1)
  })
})

describe('답 대기 수 (사이드바)', () => {
  it('노트마다 그 노트가 근거인 답 대기 추천을 센다. 이해가 안 됨과 이 화면에서 답한 추천은 뺀다', () => {
    const list = [
      rec('r1', 'p', 'q'),
      rec('r2', 'p', 'r'),
      rec('r3', 'p', 'q', OS, DB, { status: 'confused' }),
      rec('r4', 'q', 'r'),
    ]
    const counts = waitingCountsByNote(list, { r4: 'understood' })
    expect(Object.fromEntries(counts)).toEqual({ p: 2, q: 1, r: 1 })
  })

  it('주제 합계는 하위 주제의 노트까지 위로 올려 세고, 한 추천은 한 주제에 한 번만 센다', () => {
    const list = [rec('r1', 'p', 'q'), rec('r2', 'q', 'u')]
    const noteTopic = new Map<string, string | null>([
      ['p', 'mem'],
      ['q', 'os'],
      ['u', null],
    ])
    const parentOf = new Map<string, string | null>([
      ['mem', 'os'],
      ['os', null],
    ])
    const counts = waitingCountsByTopic(list, {}, noteTopic, parentOf)
    expect(Object.fromEntries(counts)).toEqual({ os: 2, mem: 1, none: 1 })
  })
})

describe('"발견" 묶음', () => {
  it('주제 쌍으로 묶고, 많은 묶음부터. 한 주제 안은 "안"으로, 미분류는 뒤에 쓴다', () => {
    const list = [
      rec('r1', 'p', 'q', OS, DB),
      rec('r2', 'p', 'q', DB, OS, { createdAt: '2026-12-02T00:00:00Z' }),
      rec('r3', 'p', 'q', OS, OS),
      rec('r4', 'p', 'q', NONE, DB),
      rec('r5', 'p', 'q', OS, DB, { status: 'confused' }),
    ]
    const groups = discoveryGroups(list, {})
    expect(groups.map((g) => [g.title, g.items.map((r) => r.id)])).toEqual([
      ['운영체제 – 데이터베이스', ['r1', 'r2']],
      ['데이터베이스 – 미분류', ['r4']],
      ['운영체제 안', ['r3']],
    ])
    expect(groups[0].id).toBe(topicPairId('db', 'os'))
  })

  it('구역: 과목을 넘는 연결이 위, 과목 안의 연결이 아래. 구역 안 순서는 그대로', () => {
    const list = [
      rec('r1', 'p', 'q', OS, OS),
      rec('r2', 'p', 'q', OS, OS),
      rec('r3', 'p', 'q', OS, DB),
      rec('r6', 'p', 'q', DB, OS),
      rec('r4', 'p', 'q', NONE, DB),
      rec('r5', 'p', 'q', DB, DB),
    ]
    const { cross, internal } = discoverySections(discoveryGroups(list, {}))
    expect(cross.map((g) => g.topics.map((t) => t.name))).toEqual([
      ['운영체제', '데이터베이스'],
      ['데이터베이스', '미분류'],
    ])
    expect(internal.map((g) => [g.topics.map((t) => t.id), g.items.length])).toEqual([
      [['os'], 2],
      [['db'], 1],
    ])
    expect(discoverySections([])).toEqual({ cross: [], internal: [] })
  })

  it('묶음 머리는 화면 낭독기에 주제 이름과 수로 읽힌다', () => {
    const groups = discoveryGroups(
      [rec('r1', 'p', 'q', OS, DB), rec('r2', 'p', 'q', DB, OS), rec('r3', 'p', 'q', OS, OS)],
      {},
    )
    expect(groups.map(discoveryGroupLabel)).toEqual([
      '운영체제와 데이터베이스의 연결 2개',
      '운영체제 안의 연결 1개',
    ])
  })

  it('답한 추천은 바로 빠진다', () => {
    expect(discoveryGroups([rec('r1', 'p', 'q')], { r1: 'known' })).toEqual([])
  })
})

describe('그래프 v2 패널의 카드 (waitingForSelection)', () => {
  const list = [
    rec('r1', 'p', 'q', OS, DB),
    rec('r2', 'p', 'q', DB, DB),
    rec('r3', 'p', 'q', OS, OS),
  ]

  it('선을 고르면 그 주제 쌍의 답 대기 추천', () => {
    const picked = waitingForSelection(list, {}, { kind: 'link', id: topicPairId('os', 'db') })
    expect(picked.map((r) => r.id)).toEqual(['r1'])
  })

  it('주제를 고르면 그 주제에 닿은 추천. 고른 주제가 근거 A 쪽이 되게 돌린다', () => {
    const picked = waitingForSelection(list, {}, { kind: 'topic', id: 'db' })
    expect(picked.map((r) => [r.id, r.topicA.id, r.evidenceA.noteId])).toEqual([
      ['r1', 'db', 'q'],
      ['r2', 'db', 'p'],
    ])
  })

  it('비슷한 개념 카드를 돌리면 대응 항목·근거·제목 경로의 A·B도 함께 돌린다', () => {
    // openAnalogy는 A = 네트워크(이더넷), B = 운영체제(CPU 스케줄링)
    const [flipped] = waitingForSelection([openAnalogy()], {}, { kind: 'topic', id: 'os' })
    expect(flipped.evidenceA.noteId).toBe(SCHEDULING_ID)
    expect(flipped.analogy?.headingPathA).toEqual(ANALOGY.headingPathB)
    expect(flipped.analogy?.headingPathB).toEqual(ANALOGY.headingPathA)
    expect(flipped.analogy?.mappings.map((m) => [m.itemA, m.itemB])).toEqual([
      ['CPU', '버스'],
      ['time quantum', '프레임 길이 상한 1500바이트'],
    ])
    expect(flipped.analogy?.mappings.every((m) => m.evidenceA.noteId === SCHEDULING_ID)).toBe(true)
    expect(flipped.analogy?.idea).toBe(ANALOGY.idea)
    // 돌리지 않는 쪽(A 주제를 고름, 선을 고름)은 그대로
    const [kept] = waitingForSelection([openAnalogy()], {}, { kind: 'topic', id: 'net' })
    expect(kept.analogy).toBe(ANALOGY)
    const [link] = waitingForSelection(
      [openAnalogy()],
      {},
      { kind: 'link', id: topicPairId('net', 'os') },
    )
    expect(link.analogy).toBe(ANALOGY)
    expect(link.evidenceA.noteId).toBe(ETHERNET_ID)
  })
})

describe('같은 두 노트 묶음 (#110)', () => {
  it('노트 패널의 카드는 같은 두 노트끼리 붙여 둔다 (묶음은 처음 나온 자리)', () => {
    const list = [rec('r1', 'p', 'q'), rec('r2', 'p', 'r'), rec('r3', 'q', 'p')]
    expect(cardsForNote(list, 'p').map((c) => c.id)).toEqual(['r1', 'r3', 'r2'])
  })

  it('"발견"은 주제 쌍 안에서 같은 두 노트를 접고, 이미 답한 수를 함께 준다', () => {
    const list = [
      rec('r1', 'p', 'q', OS, DB, { answeredSameNotes: 2 }),
      rec('r2', 'p', 'r', OS, DB),
      rec('r3', 'q', 'p', DB, OS, { answeredSameNotes: 2 }),
    ]
    const [group] = discoveryGroups(list, {})
    expect(group.items).toHaveLength(3)
    expect(group.pairs.map((p) => [p.items.map((r) => r.id), p.answered])).toEqual([
      [['r1', 'r3'], 2],
      [['r2'], 0],
    ])
  })
})

describe('묶음 면의 색 (groupTintTopics)', () => {
  const group = (a: string, b?: string): DiscoveryGroup => ({
    id: b ? `${a}~${b}` : `${a}~${a}`,
    title: '',
    internal: !b,
    topics: (b ? [a, b] : [a]).map((id) => ({ id, name: id })),
    items: [],
    pairs: [],
  })
  const picks = (groups: DiscoveryGroup[], focus?: string) => [
    ...groupTintTopics(groups, focus).values(),
  ]

  it('앞 주제의 색을 쓴다', () => {
    expect(picks([group('os', 'db'), group('net', 'ai')])).toEqual(['os', 'net'])
  })

  it('위나 아래 묶음과 앞 주제가 같으면 뒤 주제로 구별한다', () => {
    expect(picks([group('auto', 'asm'), group('auto', 'arch'), group('net', 'ai')])).toEqual([
      'asm',
      'arch',
      'net',
    ])
  })

  it('고른 색이 바로 위 묶음과 같아지면 반대쪽 주제를 쓴다', () => {
    expect(
      picks([
        group('auto', 'asm'),
        group('auto', 'arch'),
        group('auto', 'ds'),
        group('arch', 'ds'),
        group('arch', 'asm'),
      ]),
    ).toEqual(['asm', 'arch', 'ds', 'arch', 'asm'])
  })

  it('과목 안의 연결은 그 주제의 색이고, 과목을 넘는 연결 뒤에 온다', () => {
    const tints = groupTintTopics([group('os'), group('os', 'db')])
    expect([...tints.keys()]).toEqual(['os~db', 'os~os'])
    expect(tints.get('os~os')).toBe('os')
  })

  it('주제 화면에서는 이어지는 과목의 색을 쓴다', () => {
    expect(picks([group('pl', 'db'), group('db', 'comp'), group('db')], 'db')).toEqual([
      'pl',
      'comp',
      'db',
    ])
  })
})
