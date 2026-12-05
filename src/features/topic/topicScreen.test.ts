import { describe, expect, it } from 'vitest'
import type { NoteSummary, OpenRecommendation, Topic } from '../../api'
import type { Bridge } from '../../api/bridges'
import {
  connectedSubjects,
  notesInSubtree,
  recentNotes,
  revisitBridges,
  rootTopicId,
  subtreeIds,
  subtreeNoteCount,
  waitingForTopic,
} from './topicScreen'

const topic = (id: string, parentId: string | null, noteCount = 0): Topic => ({
  id,
  parentId,
  name: id,
  sortOrder: 0,
  noteCount,
  colorSlot: null,
  createdAt: '2026-12-01T00:00:00Z',
})
const note = (id: string, topicId: string | null, updatedAt = '2026-12-01T00:00:00Z') =>
  ({ id, topicId, title: id, version: 1, snippet: '', updatedAt }) as NoteSummary
const ev = (noteId: string) => ({
  noteId,
  noteTitle: noteId,
  noteVersion: 1,
  startOffset: 0,
  endOffset: 1,
  quote: 'q',
})
const rec = (id: string, a: string, b: string) =>
  ({ id, status: 'pending', evidenceA: ev(a), evidenceB: ev(b) }) as unknown as OpenRecommendation
const bridge = (
  id: string,
  a: [string, string],
  b: [string, string],
  status: Bridge['status'] = 'understood',
  answeredAt = '2026-12-01T00:00:00Z',
) =>
  ({
    id,
    status,
    answeredAt,
    a: { topic: { id: a[1], name: a[1] }, evidence: ev(a[0]) },
    b: { topic: { id: b[1], name: b[1] }, evidence: ev(b[0]) },
  }) as unknown as Bridge

// algo(하위 sub), ai, net
const topics = [
  topic('algo', null, 2),
  topic('sub', 'algo', 3),
  topic('ai', null),
  topic('net', null),
]
const notes = [note('n1', 'algo'), note('n2', 'sub'), note('n3', 'ai'), note('n4', 'net')]

describe('주제 화면 데이터', () => {
  it('하위 주제를 포함한 범위, 노트 수 합, 최상위 주제', () => {
    const ids = subtreeIds(topics, 'algo')
    expect([...ids].sort()).toEqual(['algo', 'sub'])
    expect(subtreeNoteCount(topics, ids)).toBe(5)
    expect([...notesInSubtree(notes, ids)].sort()).toEqual(['n1', 'n2'])
    expect(rootTopicId(topics, 'sub')).toBe('algo')
  })

  it('확인할 연결: 한쪽이라도 이 주제(하위 포함) 노트가 근거면 넣고, 답한 것은 뺀다', () => {
    const noteIds = notesInSubtree(notes, subtreeIds(topics, 'algo'))
    const list = [rec('r1', 'n2', 'n3'), rec('r2', 'n3', 'n4'), rec('r3', 'n1', 'n2')]
    expect(waitingForTopic(list, {}, noteIds).map((r) => r.id)).toEqual(['r1', 'r3'])
    expect(waitingForTopic(list, { r1: 'known' }, noteIds).map((r) => r.id)).toEqual(['r3'])
  })

  it('다시 볼 연결은 이해 안 됨만, 최근에 답한 순', () => {
    const noteIds = notesInSubtree(notes, subtreeIds(topics, 'algo'))
    const list = [
      bridge('b1', ['n1', 'algo'], ['n3', 'ai'], 'confused', '2026-12-01T00:00:00Z'),
      bridge('b2', ['n2', 'algo'], ['n1', 'algo'], 'confused', '2026-12-03T00:00:00Z'),
      bridge('b3', ['n3', 'ai'], ['n4', 'net'], 'confused'),
      bridge('b4', ['n1', 'algo'], ['n4', 'net'], 'understood'),
    ]
    expect(revisitBridges(list, noteIds).map((b) => b.id)).toEqual(['b2', 'b1'])
  })

  it('이어진 과목: 다른 최상위 주제와 수. 주제 안 연결과 같은 과목의 다른 하위 주제는 세지 않는다', () => {
    const list = [
      bridge('b1', ['n1', 'algo'], ['n3', 'ai']),
      bridge('b2', ['n3', 'ai'], ['n2', 'algo'], 'confused'),
      bridge('b3', ['n1', 'algo'], ['n4', 'net'], 'known'),
      bridge('b4', ['n1', 'algo'], ['n2', 'algo']),
      bridge('b5', ['n3', 'ai'], ['n4', 'net']),
    ]
    // 하위 주제 sub 화면: 같은 과목(algo)의 n1은 다른 과목이 아니다
    const subNotes = notesInSubtree(notes, subtreeIds(topics, 'sub'))
    expect(connectedSubjects(list, subNotes, 'algo')).toEqual([
      { topic: { id: 'ai', name: 'ai' }, count: 1 },
    ])
    const algoNotes = notesInSubtree(notes, subtreeIds(topics, 'algo'))
    expect(connectedSubjects(list, algoNotes, 'algo').map((s) => [s.topic.id, s.count])).toEqual([
      ['ai', 2],
      ['net', 1],
    ])
  })

  it('노트는 최근에 고친 순', () => {
    const list = [note('a', 'x', '2026-12-01T00:00:00Z'), note('b', 'x', '2026-12-03T00:00:00Z')]
    expect(recentNotes(list).map((n) => n.id)).toEqual(['b', 'a'])
  })
})
