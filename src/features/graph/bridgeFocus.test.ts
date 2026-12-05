import { describe, expect, it } from 'vitest'
import { FOCUS_LIT, FOCUS_PARTNER, FOCUS_PREVIEW, focusLevels } from './bridgeFocus'

type N = { node: { id: string; kind: 'topic' | 'note' }; parent: N | null }
const topic = (id: string): N => ({ node: { id, kind: 'topic' }, parent: null })
const note = (id: string, parent: N): N => ({ node: { id, kind: 'note' }, parent })
const link = (a: N, b: N, pair = `${a.node.id}~${b.node.id}`) => ({
  link: { id: `${a.node.id}~${b.node.id}`, topicPairId: pair },
  a,
  b,
})

const os = topic('os')
const db = topic('db')
const net = topic('net')
const ai = topic('ai')
const nodes = [os, db, net, ai]
const links = [link(os, db), link(db, net)]

describe('focusLevels', () => {
  it('아무것도 고르거나 올리지 않으면 모두 보통이다', () => {
    const f = focusLevels(nodes, links, null, null)
    expect(f.dimLevel).toBe(0)
    expect(f.nodeLevel.size).toBe(0)
  })

  it('선을 고르면 양 끝 두 주제가 가장 밝고 나머지는 흐리다', () => {
    const f = focusLevels(nodes, links, { kind: 'link', id: 'os~db' }, null)
    expect(f.nodeLevel.get('os')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.get('db')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.has('net')).toBe(false)
    expect(f.linkLevel.get('os~db')).toBe(FOCUS_LIT)
    expect(f.dimLevel).toBe(-1)
  })

  it('노트 사이 선을 고르면 노트와 그 노트가 속한 두 주제를 밝게 남긴다', () => {
    const a = note('n1', os)
    const b = note('n2', db)
    const f = focusLevels(
      [...nodes, a, b],
      [link(a, b, 'os~db')],
      { kind: 'link', id: 'os~db' },
      null,
    )
    for (const id of ['n1', 'n2', 'os', 'db']) expect(f.nodeLevel.get(id)).toBe(FOCUS_LIT)
    expect(f.nodeLevel.has('net')).toBe(false)
  })

  it('주제를 고르면 그 주제가 가장 밝고 이어진 상대 주제는 중간이다', () => {
    const f = focusLevels(nodes, links, { kind: 'topic', id: 'db' }, null)
    expect(f.nodeLevel.get('db')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.get('os')).toBe(FOCUS_PARTNER)
    expect(f.nodeLevel.get('net')).toBe(FOCUS_PARTNER)
    expect(f.nodeLevel.has('ai')).toBe(false)
    expect(FOCUS_PARTNER).toBeLessThan(FOCUS_LIT)
  })

  it('펼친 주제를 고르면 노트에 닿은 선의 상대 노트가 속한 주제도 중간이다', () => {
    const n1 = note('n1', db)
    const n2 = note('n2', ai)
    const f = focusLevels(
      [...nodes, n1, n2],
      [link(n1, n2, 'ai~db')],
      { kind: 'topic', id: 'db' },
      null,
    )
    expect(f.nodeLevel.get('db')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.get('n1')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.get('n2')).toBe(FOCUS_PARTNER)
    expect(f.nodeLevel.get('ai')).toBe(FOCUS_PARTNER)
  })

  it('호버만 있으면 같은 조명을 약하게 미리 보인다', () => {
    const f = focusLevels(nodes, links, null, { kind: 'link', id: 'os~db' })
    expect(f.nodeLevel.get('os')).toBeCloseTo(FOCUS_LIT * FOCUS_PREVIEW)
    expect(f.dimLevel).toBeCloseTo(-FOCUS_PREVIEW)
  })

  it('고른 것이 있으면 호버한 것도 고른 것만큼 밝고, 나머지는 흐리다', () => {
    const f = focusLevels(nodes, links, { kind: 'link', id: 'os~db' }, { kind: 'node', id: 'net' })
    expect(f.nodeLevel.get('net')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.get('os')).toBe(FOCUS_LIT)
    expect(f.nodeLevel.has('ai')).toBe(false)
    expect(f.dimLevel).toBe(-1)
  })
})
