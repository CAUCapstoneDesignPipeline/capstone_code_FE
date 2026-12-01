import { describe, expect, it } from 'vitest'
import {
  BRIDGE_COMPACT_WIDTH,
  bridgeLayout,
  curvePoint,
  distanceToCurve,
  hitTest,
  linkCurve,
  linkWidth,
  nodeRadius,
  type BridgeLayout,
  type Point,
  type Size,
} from './bridgeGeometry'

function nodes(count: number, connected = true) {
  return Array.from({ length: count }, (_, i) => ({ id: `t${i}`, connected }))
}

/** 이름 한 줄의 높이와 노드 가장자리에서 떨어진 거리 (그리는 쪽과 같은 값) */
const LABEL_LINE = 16
const LABEL_GAP = 8

/** 가장 큰 노드(최대 반지름)에 가장 긴 이름(labelWidth)이 붙었을 때 이름이 차지하는 상자 */
function labelBox(layout: BridgeLayout, id: string) {
  const maxR = nodeRadius(1, 1, layout.compact)
  const p = layout.anchors.get(id)!
  const label = layout.labels.get(id)!
  const x = p.x + label.dx * (maxR + LABEL_GAP)
  const y = p.y + label.dy * (maxR + LABEL_GAP)
  const w = layout.labelWidth
  const left = label.align === 'left' ? x : label.align === 'right' ? x - w : x - w / 2
  const top =
    label.baseline === 'top' ? y : label.baseline === 'bottom' ? y - LABEL_LINE : y - LABEL_LINE / 2
  return { left, right: left + w, top, bottom: top + LABEL_LINE }
}

/** 가장 큰 노드(최대 반지름)와 그 이름까지 캔버스 안에 있는지 */
function expectInside(layout: BridgeLayout, size: Size) {
  const maxR = nodeRadius(1, 1, layout.compact)
  for (const [id, p] of layout.anchors) {
    expect(p.x - maxR).toBeGreaterThanOrEqual(0)
    expect(p.x + maxR).toBeLessThanOrEqual(size.width)
    expect(p.y - maxR).toBeGreaterThanOrEqual(0)
    expect(p.y + maxR).toBeLessThanOrEqual(size.height)
    const box = labelBox(layout, id)
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(size.width)
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.bottom).toBeLessThanOrEqual(size.height)
  }
  if (layout.isolatedLabel) {
    expect(layout.isolatedLabel.y).toBeLessThan(size.height)
    expect(layout.isolatedLabel.y).toBeGreaterThan(0)
  }
}

function minDistance(points: Point[]): number {
  let best = Infinity
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++)
      best = Math.min(best, Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y))
  return best
}

const WIDE: Size = { width: 1000, height: 700 }
const NARROW: Size = { width: 375, height: 520 }

describe('bridgeLayout', () => {
  it('12시 방향부터 시계 방향으로 놓는다', () => {
    const layout = bridgeLayout(nodes(4), WIDE)
    const { center, radius } = layout
    const [a, b, c, d] = ['t0', 't1', 't2', 't3'].map((id) => layout.anchors.get(id)!)
    expect(a.x).toBeCloseTo(center.x)
    expect(a.y).toBeCloseTo(center.y - radius)
    expect(b.x).toBeCloseTo(center.x + radius) // 3시
    expect(c.y).toBeCloseTo(center.y + radius) // 6시
    expect(d.x).toBeCloseTo(center.x - radius) // 9시
  })

  it('같은 입력이면 같은 자리다', () => {
    const input = [
      { id: 'a', connected: true },
      { id: 'b', connected: false },
      { id: 'c', connected: true },
    ]
    const one = bridgeLayout(input, WIDE)
    const two = bridgeLayout(
      input.map((n) => ({ ...n })),
      { ...WIDE },
    )
    expect([...two.anchors]).toEqual([...one.anchors])
    expect(two.isolatedLabel).toEqual(one.isolatedLabel)
  })

  it('원 위 자리는 연결 있는 노드의 순서로만 정해진다 (연결 없는 노드가 끼어도 같다)', () => {
    const plain = bridgeLayout(nodes(3), WIDE)
    const mixed = bridgeLayout(
      [
        { id: 't0', connected: true },
        { id: 'x', connected: false },
        { id: 't1', connected: true },
        { id: 't2', connected: true },
      ],
      WIDE,
    )
    // 아래 줄이 생기면 원이 조금 작아지므로 각도만 비교한다
    for (const id of ['t0', 't1', 't2']) {
      const p = plain.anchors.get(id)!
      const q = mixed.anchors.get(id)!
      const ap = Math.atan2(p.y - plain.center.y, p.x - plain.center.x)
      const aq = Math.atan2(q.y - mixed.center.y, q.x - mixed.center.x)
      expect(aq).toBeCloseTo(ap)
    }
  })

  it('순서를 바꾸면 자리도 순서를 따른다', () => {
    const forward = bridgeLayout(nodes(3), WIDE)
    const reversed = bridgeLayout(nodes(3).reverse(), WIDE)
    expect(reversed.anchors.get('t2')).toEqual(forward.anchors.get('t0'))
  })

  it('크기가 바뀌어도 각도는 같고 캔버스 안에 있다', () => {
    for (const size of [WIDE, NARROW, { width: 1600, height: 900 }, { width: 720, height: 480 }]) {
      const layout = bridgeLayout(nodes(8), size)
      expectInside(layout, size)
      const p = layout.anchors.get('t2')!
      expect(Math.atan2(p.y - layout.center.y, p.x - layout.center.x)).toBeCloseTo(0) // 3시
    }
  })

  it('좁은 화면에서는 compact이고 반지름이 작다', () => {
    const wide = bridgeLayout(nodes(6), WIDE)
    const narrow = bridgeLayout(nodes(6), NARROW)
    expect(wide.compact).toBe(false)
    expect(narrow.compact).toBe(true)
    expect(narrow.radius).toBeLessThan(wide.radius)
    expect(bridgeLayout(nodes(2), { width: BRIDGE_COMPACT_WIDTH, height: 500 }).compact).toBe(false)
    expect(bridgeLayout(nodes(2), { width: BRIDGE_COMPACT_WIDTH - 1, height: 500 }).compact).toBe(
      true,
    )
  })

  it('주제 12개에서도 원 위 노드가 겹치지 않고 캔버스 안에 있다', () => {
    for (const size of [WIDE, NARROW, { width: 800, height: 520 }]) {
      const layout = bridgeLayout(nodes(12), size)
      const maxR = nodeRadius(1, 1, layout.compact)
      expect(minDistance([...layout.anchors.values()])).toBeGreaterThan(2 * maxR)
      expectInside(layout, size)
    }
  })

  it('연결 없는 노드는 원 아래 한 줄에 놓고 isolatedLabel을 준다', () => {
    const input = [...nodes(5), { id: 'x1', connected: false }, { id: 'x2', connected: false }]
    const layout = bridgeLayout(input, WIDE)
    const x1 = layout.anchors.get('x1')!
    const x2 = layout.anchors.get('x2')!
    expect(x1.y).toBe(x2.y)
    expect(x1.x).toBeLessThan(x2.x)
    expect(x1.y).toBeGreaterThan(layout.center.y + layout.radius)
    expect(layout.isolatedLabel).not.toBeNull()
    expect(layout.isolatedLabel!.y).toBeGreaterThan(x1.y)
    expectInside(layout, WIDE)
    expectInside(bridgeLayout(input, NARROW), NARROW)
  })

  it('연결 있는 노드가 없으면 모두 원 위에 놓고 isolatedLabel은 null', () => {
    const layout = bridgeLayout(nodes(5, false), WIDE)
    expect(layout.isolatedLabel).toBeNull()
    for (const p of layout.anchors.values()) {
      expect(Math.hypot(p.x - layout.center.x, p.y - layout.center.y)).toBeCloseTo(layout.radius)
    }
  })

  it('노드가 1개면 중심에 놓는다', () => {
    for (const connected of [true, false]) {
      const layout = bridgeLayout([{ id: 'only', connected }], WIDE)
      expect(layout.anchors.get('only')).toEqual(layout.center)
      expect(layout.isolatedLabel).toBeNull()
    }
  })

  it('원 위 노드의 이름은 원의 바깥쪽에 둔다: 위는 위, 아래는 아래, 넓은 화면의 좌우는 옆', () => {
    const layout = bridgeLayout(nodes(4), WIDE)
    expect(layout.labels.get('t0')).toEqual({ dx: 0, dy: -1, align: 'center', baseline: 'bottom' })
    expect(layout.labels.get('t2')).toEqual({ dx: 0, dy: 1, align: 'center', baseline: 'top' })
    const right = layout.labels.get('t1')!
    expect(right.align).toBe('left')
    expect(right.dx).toBeCloseTo(1)
    const left = layout.labels.get('t3')!
    expect(left.align).toBe('right')
    expect(left.dx).toBeCloseTo(-1)
  })

  it('이름은 원의 중심에서 노드보다 멀리 놓인다 (선이 모이는 안쪽을 피한다)', () => {
    for (const count of [3, 5, 8, 12]) {
      const layout = bridgeLayout(nodes(count), WIDE)
      for (const [id, p] of layout.anchors) {
        const label = layout.labels.get(id)!
        const out = (p.x - layout.center.x) * label.dx + (p.y - layout.center.y) * label.dy
        expect(out).toBeGreaterThan(0)
      }
    }
  })

  it('좁은 화면에서는 이름을 위·아래에만 둔다', () => {
    const layout = bridgeLayout(nodes(12), NARROW)
    for (const [id, p] of layout.anchors) {
      const label = layout.labels.get(id)!
      expect(label.align).toBe('center')
      // 위쪽 절반은 위, 아래쪽 절반과 옆은 아래
      expect(label.dy).toBe(p.y < layout.center.y - 1e-6 ? -1 : 1)
    }
    expect(layout.labelWidth).toBeLessThan(bridgeLayout(nodes(12), WIDE).labelWidth)
  })

  it('아래 줄의 노드와 중심의 단일 노드는 이름을 아래에 둔다', () => {
    const below = { dx: 0, dy: 1, align: 'center', baseline: 'top' }
    const mixed = bridgeLayout([...nodes(4), { id: 'x1', connected: false }], WIDE)
    expect(mixed.labels.get('x1')).toEqual(below)
    expect(bridgeLayout([{ id: 'only', connected: true }], WIDE).labels.get('only')).toEqual(below)
  })

  it('넓은 화면의 아래 줄은 아래 모서리(확대 막대·범례 자리)를 비운다', () => {
    const input = [...nodes(5), { id: 'x1', connected: false }, { id: 'x2', connected: false }]
    const layout = bridgeLayout(input, { width: 1100, height: 760 })
    for (const id of ['x1', 'x2']) {
      const box = labelBox(layout, id)
      expect(box.left).toBeGreaterThanOrEqual(160)
      expect(box.right).toBeLessThanOrEqual(1100 - 160)
    }
  })

  it('아래 줄의 노드가 많으면 줄을 나눠 이름이 읽힐 간격을 지킨다', () => {
    const row = Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, connected: false }))
    for (const size of [
      { width: 800, height: 700 },
      { width: 400, height: 720 },
    ]) {
      const layout = bridgeLayout([...nodes(3), ...row], size)
      const points = row.map((n) => layout.anchors.get(n.id)!)
      const maxR = nodeRadius(1, 1, layout.compact)
      expect(new Set(points.map((p) => p.y)).size).toBeGreaterThan(1)
      expect(minDistance(points)).toBeGreaterThanOrEqual(2 * maxR)
      // 같은 줄의 이웃은 이름 최대 폭의 85% 이상 떨어져 있다
      for (const a of points)
        for (const b of points)
          if (a !== b && a.y === b.y)
            expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(layout.labelWidth * 0.85 - 1e-6)
      expectInside(layout, size)
      // 원은 아래 줄 위에 있다
      const top = Math.min(...points.map((p) => p.y))
      expect(layout.center.y + layout.radius).toBeLessThan(top)
    }
  })

  it('노드가 없어도 던지지 않는다', () => {
    const layout = bridgeLayout([], WIDE)
    expect(layout.anchors.size).toBe(0)
    expect(layout.isolatedLabel).toBeNull()
  })
})

describe('nodeRadius', () => {
  it('노트 수의 제곱근에 비례하고 최소·최대가 있다', () => {
    const min = nodeRadius(0, 10, false)
    const max = nodeRadius(10, 10, false)
    expect(min).toBeLessThan(max)
    expect(nodeRadius(100, 10, false)).toBe(max)
    expect(nodeRadius(1, 0, false)).toBe(min)
    const quarter = nodeRadius(10 / 4, 10, false)
    expect(quarter).toBeCloseTo(min + (max - min) / 2)
  })

  it('좁은 화면에서 더 작다', () => {
    expect(nodeRadius(10, 10, true)).toBeLessThan(nodeRadius(10, 10, false))
    expect(nodeRadius(0, 10, true)).toBeLessThan(nodeRadius(0, 10, false))
  })
})

describe('linkWidth', () => {
  it('좁은 화면에서는 범위가 가늘고 연결 수에 따라 여전히 굵어진다', () => {
    expect(linkWidth(1, true)).toBeLessThan(linkWidth(1))
    expect(linkWidth(8, true)).toBeGreaterThan(linkWidth(1, true))
    expect(linkWidth(1000, true)).toBeLessThanOrEqual(3.5)
    expect(linkWidth(4, false)).toBe(linkWidth(4))
  })

  it('연결 수가 늘수록 굵어지되 상한이 있다', () => {
    expect(linkWidth(2)).toBeGreaterThan(linkWidth(1))
    expect(linkWidth(10)).toBeGreaterThan(linkWidth(2))
    expect(linkWidth(1000)).toBe(linkWidth(100000))
    expect(linkWidth(0)).toBe(linkWidth(1))
  })
})

describe('linkCurve / curvePoint', () => {
  const center = { x: 500, y: 350 }
  const from = { x: 500, y: 100 }
  const to = { x: 750, y: 350 }

  it('끝점은 앵커다', () => {
    const curve = linkCurve(from, to, center)
    expect(curvePoint(curve, 0)).toEqual(from)
    expect(curvePoint(curve, 1)).toEqual(to)
  })

  it('원의 안쪽으로 휜다', () => {
    const curve = linkCurve(from, to, center)
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
    const onCurve = curvePoint(curve, 0.5)
    const dist = (p: Point) => Math.hypot(p.x - center.x, p.y - center.y)
    expect(dist(curve.control)).toBeLessThan(dist(mid))
    expect(dist(onCurve)).toBeLessThan(dist(mid))
  })
})

describe('distanceToCurve', () => {
  const curve = linkCurve({ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 200, y: 200 })

  it('곡선 위의 점은 어디서든 거리가 거의 0이다', () => {
    for (let i = 0; i <= 100; i++) {
      expect(distanceToCurve(curve, curvePoint(curve, i / 100))).toBeLessThan(0.05)
    }
  })

  it('곡선에서 떨어진 점은 그만큼 멀다', () => {
    const top = curvePoint(curve, 0.5)
    expect(distanceToCurve(curve, { x: top.x, y: top.y - 10 })).toBeCloseTo(10, 1)
    expect(distanceToCurve(curve, { x: -30, y: 0 })).toBeCloseTo(30, 5)
  })
})

describe('hitTest', () => {
  const center = { x: 200, y: 200 }
  const a = { x: 200, y: 50 }
  const b = { x: 350, y: 200 }
  const nodesHit = [
    { id: 'a', center: a, radius: 20 },
    { id: 'b', center: b, radius: 20 },
  ]
  const linksHit = [{ id: 'ab', curve: linkCurve(a, b, center), width: 4 }]

  it('노드가 선보다 먼저 맞는다', () => {
    // a의 중심은 선의 끝점이기도 하다
    expect(hitTest(a, nodesHit, linksHit, 4)).toEqual({ kind: 'node', id: 'a' })
    expect(hitTest({ x: 215, y: 55 }, nodesHit, linksHit, 4)).toEqual({ kind: 'node', id: 'a' })
  })

  it('선 위 아무 곳이나 맞는다', () => {
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      expect(hitTest(curvePoint(linksHit[0].curve, t), nodesHit, linksHit, 4)).toEqual({
        kind: 'link',
        id: 'ab',
      })
    }
  })

  it('허용 범위 밖이면 null', () => {
    expect(hitTest({ x: 20, y: 380 }, nodesHit, linksHit, 4)).toBeNull()
    // 노드 가장자리 바로 바깥: radius + tolerance 경계
    expect(hitTest({ x: 200, y: 50 - 24 }, nodesHit, [], 4)).toEqual({ kind: 'node', id: 'a' })
    expect(hitTest({ x: 200, y: 50 - 24.5 }, nodesHit, [], 4)).toBeNull()
  })

  it('여럿이 맞으면 가장 가까운 것', () => {
    const overlapping = [
      { id: 'p', center: { x: 0, y: 0 }, radius: 30 },
      { id: 'q', center: { x: 40, y: 0 }, radius: 30 },
    ]
    expect(hitTest({ x: 25, y: 0 }, overlapping, [], 0)).toEqual({ kind: 'node', id: 'q' })
    const curveA = linkCurve({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 0 })
    const curveB = linkCurve({ x: 0, y: 6 }, { x: 100, y: 6 }, { x: 50, y: 6 })
    expect(
      hitTest(
        { x: 50, y: 4 },
        [],
        [
          { id: 'A', curve: curveA, width: 10 },
          { id: 'B', curve: curveB, width: 10 },
        ],
        0,
      ),
    ).toEqual({ kind: 'link', id: 'B' })
  })
})
