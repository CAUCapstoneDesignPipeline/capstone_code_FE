import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createTipStore, placeTip, type LinkTipInfo, type TipRect } from './bridgeTip'
import { LinkTipBody } from './LinkTip'

const size = { width: 200, height: 60 }
const bounds = { width: 800, height: 600 }
const inside = (r: { x: number; y: number }) =>
  r.x >= 8 &&
  r.y >= 8 &&
  r.x + size.width <= bounds.width - 8 &&
  r.y + size.height <= bounds.height - 8
const rect = (r: { x: number; y: number }): TipRect => ({
  left: r.x,
  top: r.y,
  right: r.x + size.width,
  bottom: r.y + size.height,
})
const hits = (a: TipRect, b: TipRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('placeTip', () => {
  it('가리는 것이 없으면 선에서 띄운 위쪽에 둔다 (포인터를 가리지 않는다)', () => {
    const p = { x: 400, y: 300 }
    const at = placeTip(p, size, bounds, [], { x: 0, y: 1 })
    expect(at.y + size.height).toBeLessThan(p.y)
    expect(inside(at)).toBe(true)
  })

  it('선 양 끝의 노드와 이름 상자를 피한다', () => {
    const p = { x: 400, y: 300 }
    // 위쪽을 막는다
    const above: TipRect = { left: 250, top: 150, right: 550, bottom: 290 }
    const at = placeTip(p, size, bounds, [above], { x: 0, y: -1 })
    expect(hits(rect(at), above)).toBe(false)
    expect(inside(at)).toBe(true)
  })

  it('화면 가장자리에서는 안쪽으로 뒤집어 잘리지 않는다', () => {
    for (const p of [
      { x: 5, y: 5 },
      { x: 795, y: 5 },
      { x: 795, y: 595 },
      { x: 5, y: 595 },
    ]) {
      const at = placeTip(p, size, bounds, [], { x: 0.7, y: 0.7 })
      expect(inside(at)).toBe(true)
      // 위가 모자라면 아래로 뒤집는다
      if (p.y < 100) expect(at.y).toBeGreaterThan(p.y)
    }
  })
})

describe('createTipStore', () => {
  it('내용이 바뀔 때만 알린다', () => {
    const store = createTipStore()
    let calls = 0
    const off = store.subscribe(() => (calls += 1))
    store.set(null)
    expect(calls).toBe(0)
    const info = {} as LinkTipInfo
    store.set(info)
    store.set(info)
    expect(calls).toBe(1)
    off()
  })
})

describe('LinkTipBody', () => {
  const base: LinkTipInfo = {
    a: { topicId: 'a', topicName: '알고리즘·자료구조', colorKey: 'topic-1', note: null },
    b: { topicId: 'b', topicName: '인공지능', colorKey: 'topic-2', note: null },
    count: 1,
    confused: 0,
    known: 0,
    lost: 0,
    pending: 1,
  }

  it('두 주제를 라벨과 양쪽 화살표로 잇고, 수는 배지로 둔다 (보이는 줄표·가운뎃점 없음)', () => {
    const html = renderToStaticMarkup(<LinkTipBody info={base} />)
    expect(html).toContain('알고리즘·자료구조')
    expect(html).toContain('인공지능')
    expect(html).toContain('tipArrow')
    expect(html).not.toContain(' · ')
    expect(html).toContain('연결 1개')
    expect(html).toContain('확인할 연결 1개')
  })

  it('수는 전체 → 확인할 연결 → 이해 안 됨 순이고, 회색 배지에는 "연결" 글자를 붙인다', () => {
    const html = renderToStaticMarkup(
      <LinkTipBody info={{ ...base, count: 7, confused: 1, pending: 1 }} />,
    )
    const at = (text: string) => html.indexOf(text)
    expect(at('>연결<')).toBeGreaterThan(0)
    expect(at('연결 7개')).toBeLessThan(at('확인할 연결 1개'))
    expect(at('확인할 연결 1개')).toBeLessThan(at('이해 안 됨 1'))
  })

  it('0인 수는 적지 않고, 이해 안 됨은 빨간 글자로 덧붙인다', () => {
    const html = renderToStaticMarkup(
      <LinkTipBody info={{ ...base, count: 3, confused: 2, pending: 0 }} />,
    )
    expect(html).toContain('이해 안 됨 2')
    expect(html).toContain('연결 3개')
    expect(html).not.toContain('확인할 연결')
  })

  it('같은 주제의 노트 사이 선은 라벨 하나와 노트 제목 둘이다', () => {
    const html = renderToStaticMarkup(
      <LinkTipBody
        info={{
          ...base,
          a: { ...base.a, note: '퀵 정렬' },
          b: { ...base.a, note: '병합 정렬' },
        }}
      />,
    )
    expect(html.match(/알고리즘·자료구조/g)).toHaveLength(1)
    expect(html).not.toContain('인공지능')
    expect(html).toContain('퀵 정렬')
    expect(html).toContain('병합 정렬')
  })
})
