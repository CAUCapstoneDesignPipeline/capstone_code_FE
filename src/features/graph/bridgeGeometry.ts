// 전체 그래프 v2의 좌표 계산 (설계서 4.6 "배치와 움직임"). DOM·캔버스에 기대지 않는 순수 함수만 둔다.
// 좌표는 CSS 픽셀이고 원점은 캔버스의 왼쪽 위다. 확대·이동(d3-zoom)은 캔버스가 이 좌표 위에 따로 얹는다.

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** 2차 베지어 곡선 */
export interface Curve {
  from: Point
  control: Point
  to: Point
}

export interface BridgeLayout {
  /** 원의 중심 */
  center: Point
  /** 앵커가 놓이는 원의 반지름 */
  radius: number
  /** 노드 id → 제자리(앵커) */
  anchors: ReadonlyMap<string, Point>
  /** "아직 연결 없음" 글자를 놓을 자리. 아래 줄에 내려간 노드가 없으면 null */
  isolatedLabel: Point | null
  /** 좁은 화면 배치인지 (폭 720px 미만) */
  compact: boolean
}

/** 호버·누르기 판정 대상 */
export interface HitNode {
  id: string
  center: Point
  radius: number
}

export interface HitLink {
  id: string
  curve: Curve
  /** 선 굵기 (px) */
  width: number
}

export type BridgeHit = { kind: 'node'; id: string } | { kind: 'link'; id: string } | null

/** 이 폭보다 좁으면 좁은 화면 배치 (패널을 아래 시트로 내리고 반지름을 줄인다) */
export const BRIDGE_COMPACT_WIDTH = 720

/** 노드 반지름의 범위 (px). 좁은 화면에서는 작게 */
const NODE_RADIUS = { min: 12, max: 34 }
const NODE_RADIUS_COMPACT = { min: 9, max: 22 }

/** 노드 아래 주제 이름이 차지하는 높이와, 가로로 노드 중심에서 뻗는 최대 폭(긴 이름 기준) */
const LABEL_HEIGHT = 22
const LABEL_HALF_WIDTH = 64
const LABEL_HALF_WIDTH_COMPACT = 48
/** 캔버스 가장자리와의 여유 */
const EDGE_GAP = 8
/** 원 위 이웃한 노드 사이에 남길 최소 간격 */
const NODE_GAP = 6
/** "아직 연결 없음" 글자 줄의 높이 */
const ISOLATED_LABEL_HEIGHT = 20
/** 원과 아래 줄 사이 간격 */
const ROW_GAP = 16
/** 곡선의 제어점을 중점에서 원의 중심 쪽으로 당기는 비율 */
const CURVE_PULL = 0.35
/** 곡선 거리 계산의 표본 수 (구간 수) */
const CURVE_SAMPLES = 64
/** 선 굵기 */
const LINK_WIDTH = { min: 2, step: 1.5, max: 8 }

/**
 * 노드의 제자리를 정한다. 같은 입력이면 항상 같은 자리다.
 * - 연결이 있는 노드(connected=true)는 원 위에 고르게 놓는다. 주어진 순서대로 12시 방향부터 시계 방향.
 * - 연결이 없는 노드는 원 아래 한 줄에 놓고 isolatedLabel을 준다.
 * - 연결이 있는 노드가 하나도 없으면(빈 상태) 모든 노드를 원 위에 놓고 isolatedLabel은 null이다.
 * - 노드가 1개면 중심에 놓는다.
 */
export function bridgeLayout(
  nodes: readonly { id: string; connected: boolean }[],
  size: Size,
): BridgeLayout {
  const width = Math.max(0, size.width)
  const height = Math.max(0, size.height)
  const compact = width < BRIDGE_COMPACT_WIDTH
  const nodeMax = (compact ? NODE_RADIUS_COMPACT : NODE_RADIUS).max
  const labelHalf = compact ? LABEL_HALF_WIDTH_COMPACT : LABEL_HALF_WIDTH

  const anyConnected = nodes.some((n) => n.connected)
  const ring = anyConnected ? nodes.filter((n) => n.connected) : [...nodes]
  const row = anyConnected ? nodes.filter((n) => !n.connected) : []

  // 노드 위쪽은 반지름만, 아래쪽은 반지름과 이름, 옆은 반지름과 이름의 절반 폭만큼 비운다
  const marginX = Math.max(nodeMax, labelHalf) + EDGE_GAP
  const marginTop = nodeMax + EDGE_GAP
  const marginBottom = nodeMax + LABEL_HEIGHT + EDGE_GAP
  const rowHeight =
    row.length > 0 ? 2 * nodeMax + LABEL_HEIGHT + ISOLATED_LABEL_HEIGHT + ROW_GAP : 0

  const ringTop = marginTop
  const ringBottom = Math.max(ringTop, height - rowHeight - marginBottom)
  const center: Point = { x: width / 2, y: (ringTop + ringBottom) / 2 }
  const fit = Math.max(0, Math.min((width - 2 * marginX) / 2, (ringBottom - ringTop) / 2))
  // 원 위 이웃한 노드가 겹치지 않는 최소 반지름. 캔버스가 이보다 작으면 겹치지 않는 쪽을 고른다 (확대·이동으로 볼 수 있다)
  const noOverlap = ring.length > 1 ? (nodeMax + NODE_GAP / 2) / Math.sin(Math.PI / ring.length) : 0
  const radius = ring.length > 1 ? Math.max(fit, noOverlap) : fit

  const anchors = new Map<string, Point>()
  if (ring.length === 1 && row.length === 0) {
    anchors.set(ring[0].id, { ...center })
  } else {
    ring.forEach((node, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / ring.length
      anchors.set(node.id, {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      })
    })
  }

  let isolatedLabel: Point | null = null
  if (row.length > 0) {
    const rowY = height - EDGE_GAP - ISOLATED_LABEL_HEIGHT - LABEL_HEIGHT - nodeMax
    const step = (width - 2 * marginX) / row.length
    row.forEach((node, i) => {
      anchors.set(node.id, { x: marginX + step * (i + 0.5), y: rowY })
    })
    isolatedLabel = { x: width / 2, y: height - EDGE_GAP - ISOLATED_LABEL_HEIGHT / 2 }
  }

  return { center, radius, anchors, isolatedLabel, compact }
}

/** 노드 반지름 (px). 노트 수의 제곱근에 비례하고 최소·최대가 있다. maxNoteCount는 화면에 있는 노드 중 가장 큰 값 */
export function nodeRadius(noteCount: number, maxNoteCount: number, compact: boolean): number {
  const { min, max } = compact ? NODE_RADIUS_COMPACT : NODE_RADIUS
  if (!(maxNoteCount > 0) || !(noteCount > 0)) return min
  const ratio = Math.min(1, Math.sqrt(noteCount / maxNoteCount))
  return min + (max - min) * ratio
}

/** 선 굵기 (px). 연결 수가 늘수록 굵어지되 상한이 있다 */
export function linkWidth(count: number): number {
  const n = Math.max(1, count)
  return Math.min(LINK_WIDTH.max, LINK_WIDTH.min + LINK_WIDTH.step * Math.log2(n))
}

/** 두 앵커를 잇는 곡선. 제어점은 선분의 중점에서 원의 중심 쪽으로 당긴 점이다 (원의 안쪽으로 휜다) */
export function linkCurve(from: Point, to: Point, center: Point): Curve {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  return {
    from: { ...from },
    control: {
      x: mid.x + (center.x - mid.x) * CURVE_PULL,
      y: mid.y + (center.y - mid.y) * CURVE_PULL,
    },
    to: { ...to },
  }
}

/** 곡선 위의 점. t는 0(from) … 1(to) */
export function curvePoint(curve: Curve, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * curve.from.x + 2 * u * t * curve.control.x + t * t * curve.to.x,
    y: u * u * curve.from.y + 2 * u * t * curve.control.y + t * t * curve.to.y,
  }
}

/** 점에서 선분까지의 거리 */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  const t =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** 점에서 곡선까지의 가장 가까운 거리 (px). 곡선을 잘게 나눈 꺾은선까지의 거리로 잰다 */
export function distanceToCurve(curve: Curve, point: Point): number {
  let best = Infinity
  let prev = curve.from
  for (let i = 1; i <= CURVE_SAMPLES; i++) {
    const next = curvePoint(curve, i / CURVE_SAMPLES)
    best = Math.min(best, distanceToSegment(point, prev, next))
    prev = next
  }
  return best
}

/**
 * 포인터 아래의 노드나 선. 노드가 선보다 먼저다.
 * 노드는 중심까지의 거리가 radius + tolerance 이하, 선은 곡선까지의 거리가 width / 2 + tolerance 이하면 맞은 것이다.
 * 여럿이 맞으면 가장 가까운 것을 고른다.
 */
export function hitTest(
  point: Point,
  nodes: readonly HitNode[],
  links: readonly HitLink[],
  tolerance: number,
): BridgeHit {
  let nodeHit: string | null = null
  let nodeBest = Infinity
  for (const node of nodes) {
    const d = Math.hypot(point.x - node.center.x, point.y - node.center.y)
    if (d <= node.radius + tolerance && d < nodeBest) {
      nodeBest = d
      nodeHit = node.id
    }
  }
  if (nodeHit !== null) return { kind: 'node', id: nodeHit }

  let linkHit: string | null = null
  let linkBest = Infinity
  for (const link of links) {
    const d = distanceToCurve(link.curve, point)
    if (d <= link.width / 2 + tolerance && d < linkBest) {
      linkBest = d
      linkHit = link.id
    }
  }
  return linkHit !== null ? { kind: 'link', id: linkHit } : null
}
