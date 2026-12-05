import { describe, expect, it } from 'vitest'
import type { Topic } from '../api'
import {
  childrenOf,
  descendantIds,
  flattenTopics,
  indentDepth,
  inheritFromRoot,
  MAX_INDENT_DEPTH,
  moveTargets,
  parentOf,
  parentPathName,
  rootTopics,
  swappedSiblingIds,
  topicChildren,
  topicPathName,
} from './topicTree'

const topic = (id: string, parentId: string | null, sortOrder: number, name = id): Topic => ({
  id,
  parentId,
  name,
  sortOrder,
  noteCount: 0,
  colorSlot: null,
  createdAt: '2026-12-01T00:00:00Z',
})

// 네트워크 ─ 전송 계층 ─ 혼잡 제어
//          └ 신뢰성
// DB
const list = [
  topic('db', null, 1, 'DB'),
  topic('rel', 'net', 1, '신뢰성'),
  topic('net', null, 0, '네트워크'),
  topic('cc', 'tr', 0, '혼잡 제어'),
  topic('tr', 'net', 0, '전송 계층'),
]
const children = topicChildren(list)

describe('주제 트리 (parentId)', () => {
  it('부모별로 sortOrder 순, 같으면 이름순', () => {
    expect(childrenOf(children, null).map((t) => t.id)).toEqual(['net', 'db'])
    expect(childrenOf(children, 'net').map((t) => t.id)).toEqual(['tr', 'rel'])
    expect(childrenOf(children, 'cc')).toEqual([])
    const tie = topicChildren([topic('b', null, 0, '나'), topic('a', null, 0, '가')])
    expect(childrenOf(tie, null).map((t) => t.name)).toEqual(['가', '나'])
  })

  it('부모가 목록에 없는 주제는 최상위로 본다', () => {
    const orphan = topicChildren([topic('x', 'gone', 0)])
    expect(childrenOf(orphan, null).map((t) => t.id)).toEqual(['x'])
  })

  it('경로 이름과 부모', () => {
    expect(topicPathName(list, 'cc')).toBe('네트워크 › 전송 계층 › 혼잡 제어')
    expect(topicPathName(list, 'nope')).toBe('')
    expect(parentOf(list, 'tr')).toBe('net')
    expect(parentOf(list, 'net')).toBeNull()
  })

  it('펼친 순서와 깊이', () => {
    expect(flattenTopics(children).map(({ topic: t, depth }) => [t.id, depth])).toEqual([
      ['net', 0],
      ['tr', 1],
      ['cc', 2],
      ['rel', 1],
      ['db', 0],
    ])
  })

  it('하위 주제 전부', () => {
    expect([...descendantIds(children, 'net')].sort()).toEqual(['cc', 'rel', 'tr'])
    expect(descendantIds(children, 'db').size).toBe(0)
  })
})

describe('다른 주제로 이동할 곳', () => {
  it('자기·하위는 빼고 지금 부모는 current, 최상위는 지금 최상위가 아닐 때만', () => {
    const tr = list.find((t) => t.id === 'tr')!
    const targets = moveTargets(children, tr)
    expect(targets.topLevel).toBe(true)
    expect(targets.topics.map(({ topic: t, current }) => [t.id, current])).toEqual([
      ['net', true],
      ['rel', false],
      ['db', false],
    ])
    const net = list.find((t) => t.id === 'net')!
    expect(moveTargets(children, net)).toEqual({
      topLevel: false,
      topics: [{ topic: list[0], depth: 0, current: false }],
    })
  })
})

describe('같은 부모 안 순서 바꾸기', () => {
  const siblings = childrenOf(children, 'net')
  it('한 칸 위·아래 (그 부모의 id 전부)', () => {
    expect(swappedSiblingIds(siblings, 'rel', 'up')).toEqual(['rel', 'tr'])
    expect(swappedSiblingIds(siblings, 'tr', 'down')).toEqual(['rel', 'tr'])
  })
  it('끝이거나 없는 주제면 null', () => {
    expect(swappedSiblingIds(siblings, 'tr', 'up')).toBeNull()
    expect(swappedSiblingIds(siblings, 'rel', 'down')).toBeNull()
    expect(swappedSiblingIds(siblings, 'db', 'up')).toBeNull()
  })
})

describe('주제 색은 최상위 기준', () => {
  it('최상위 주제만 칸을 받고, 하위 주제는 최상위의 값을 물려받는다', () => {
    expect(rootTopics(list).map((t) => t.id)).toEqual(['db', 'net'])
    const colors = inheritFromRoot(list, new Map([['net', 'topic-1']]))
    expect(Object.fromEntries(colors)).toEqual({
      net: 'topic-1',
      tr: 'topic-1',
      cc: 'topic-1',
      rel: 'topic-1',
    })
  })
})

describe('깊은 트리 (FE #66)', () => {
  it('들여쓰기는 MAX_INDENT_DEPTH에서 멈춘다', () => {
    expect([0, 1, MAX_INDENT_DEPTH, MAX_INDENT_DEPTH + 3].map(indentDepth)).toEqual([
      0,
      1,
      MAX_INDENT_DEPTH,
      MAX_INDENT_DEPTH,
    ])
    expect(indentDepth(-1)).toBe(0)
  })

  it('부모 쪽 경로 이름 (같은 이름의 하위 주제 구분)', () => {
    expect(parentPathName(list, 'cc')).toBe('네트워크 › 전송 계층')
    expect(parentPathName(list, 'net')).toBe('')
    expect(parentPathName(list, 'nope')).toBe('')
  })
})
