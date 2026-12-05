import { describe, expect, it } from 'vitest'
import type { GraphNode, Topic } from '../api'
import { assignTopicSlots, nodeColorKey, slotsToUpload, topicColorKeys } from './topicColors'

const topic = (id: string, createdAt: string, sortOrder = 0): Topic => ({
  id,
  parentId: null,
  name: id,
  sortOrder,
  createdAt,
  noteCount: 0,
  colorSlot: null,
})

const node = (topicId: string | null): GraphNode => ({ id: 'n', title: '노트', topicId })

const keysOf = (topics: Topic[]) => topicColorKeys(topics, assignTopicSlots(topics, {}))

describe('주제 색', () => {
  it('처음에는 만든 순서로 칸을 정해, 주제 순서와 관계없다', () => {
    const a = topic('a', '2026-10-01T00:00:00Z', 1)
    const b = topic('b', '2026-10-02T00:00:00Z', 0)
    expect(keysOf([b, a])).toEqual(
      new Map([
        ['a', 'topic-1'],
        ['b', 'topic-2'],
      ]),
    )
  })

  it('주제를 지워도 남은 주제의 칸은 그대로이고, 빈 칸은 다음 새 주제가 쓴다', () => {
    const a = topic('a', '2026-10-01T00:00:00Z')
    const b = topic('b', '2026-10-02T00:00:00Z')
    const c = topic('c', '2026-10-03T00:00:00Z')
    const first = assignTopicSlots([a, b, c], {})
    const afterDelete = assignTopicSlots([b, c], first)
    expect(afterDelete).toEqual({ b: 2, c: 3 })
    const d = topic('d', '2026-10-04T00:00:00Z')
    expect(assignTopicSlots([b, c, d], afterDelete)).toEqual({ b: 2, c: 3, d: 1 })
  })

  it('25번째 주제부터는 기타. 칸이 비면 그때 칸을 받는다', () => {
    const topics = Array.from({ length: 25 }, (_, i) =>
      topic(`t${i}`, `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z`),
    )
    const slots = assignTopicSlots(topics, {})
    const keys = topicColorKeys(topics, slots)
    expect(keys.get('t8')).toBe('topic-9')
    expect(keys.get('t16')).toBe('topic-17')
    expect(keys.get('t23')).toBe('topic-24')
    expect(keys.get('t24')).toBe('topic-other')
    expect(assignTopicSlots(topics.slice(1), slots).t24).toBe(1)
  })

  it('저장된 값이 깨져 있으면 무시한다', () => {
    const a = topic('a', '2026-10-01T00:00:00Z')
    const b = topic('b', '2026-10-02T00:00:00Z')
    expect(assignTopicSlots([a, b], { a: 99, b: 1 })).toEqual({ b: 1, a: 2 })
    expect(assignTopicSlots([a, b], { a: 1, b: 1 })).toEqual({ a: 1, b: 2 })
  })

  it('페이지 노드 색: 주제 색, 미분류, 모르는 주제', () => {
    const keys = keysOf([topic('a', '2026-10-01T00:00:00Z')])
    expect(nodeColorKey(node('a'), keys)).toBe('topic-1')
    expect(nodeColorKey(node(null), keys)).toBe('topic-none')
    expect(nodeColorKey(node('zzz'), keys)).toBe('topic-other')
  })

  it('서버 칸이 있으면 그대로 쓰고, 다른 주제와 겹쳐도 바꾸지 않는다 (BE #204)', () => {
    const a = { ...topic('a', '2026-10-01T00:00:00Z'), colorSlot: 5 }
    const b = { ...topic('b', '2026-10-02T00:00:00Z'), colorSlot: 5 }
    const c = topic('c', '2026-10-03T00:00:00Z')
    // 브라우저가 기억한 칸보다 서버 칸이 먼저다. 서버 칸이 빈 주제는 기억한 칸, 그 칸이 쓰는 중이면 빈 칸
    expect(assignTopicSlots([a, b, c], { a: 1, c: 5 })).toEqual({ a: 5, b: 5, c: 1 })
  })

  it('서버 칸이 비어 있는 주제만 한 번 올려 보낸다. 필드가 없는 이전 서버에는 보내지 않는다', () => {
    const fromServer = { ...topic('a', '2026-10-01T00:00:00Z'), colorSlot: 3 }
    const legacy = topic('b', '2026-10-02T00:00:00Z')
    const { colorSlot: _, ...oldServer } = topic('c', '2026-10-03T00:00:00Z')
    const topics = [fromServer, legacy, oldServer as Topic]
    const slots = assignTopicSlots(topics, { b: 7 })
    expect(slots).toEqual({ a: 3, b: 7, c: 1 })
    expect(slotsToUpload(topics, slots)).toEqual([['b', 7]])
  })
})
