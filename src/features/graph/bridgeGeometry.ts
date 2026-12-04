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

/** 주제 이름을 노드의 어느 쪽에 어떻게 맞춰 놓는지 */
export interface BridgeLabel {
  /** 노드 중심에서 이름 쪽으로 가는 단위 방향. 이름은 노드 가장자리에서 이 방향으로 조금 떨어져 놓인다 */
  dx: number
  dy: number
  /** 가로 맞춤: 그 자리에서 이름이 뻗는 쪽 */
  align: 'left' | 'center' | 'right'
  /** 세로 맞춤 */
  baseline: 'top' | 'middle' | 'bottom'
}

export interface BridgeLayout {
  /** 원의 중심 */
  center: Point
  /** 앵커가 놓이는 원의 반지름 */
  radius: number
  /** 노드 id → 제자리(앵커) */
  anchors: ReadonlyMap<string, Point>
  /**
   * 노드 id → 주제 이름의 자리. 원 위의 노드는 원의 바깥쪽(선이 모이는 안쪽의 반대)에 둔다:
   * 위쪽은 위, 아래쪽은 아래, 넓은 화면의 좌우는 옆. 아래 줄의 노드와 중심의 단일 노드는 아래에 둔다
   */
  labels: ReadonlyMap<string, BridgeLabel>
  /** 이름 한 줄의 최대 폭 (px). 배치는 이 폭까지 캔버스 안에 들어오게 자리를 비운다. 넘는 이름은 그리는 쪽이 줄인다 */
  labelWidth: number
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

/** 주제 이름 한 줄의 높이와, 노드 중심에서 가로로 뻗는 최대 폭의 절반(긴 이름 기준) */
const LABEL_HEIGHT = 22
const LABEL_HALF_WIDTH = 64
const LABEL_HALF_WIDTH_COMPACT = 48
/** 노드 가장자리와 이름 사이 */
const LABEL_GAP = 8
/** 원 위에서 이름을 옆에 두는 범위: 수평에서 60° 안쪽 (|cos| ≥ 0.5). 그보다 위·아래면 이름을 위·아래에 둔다 */
const LABEL_SIDE_COS = 0.5
/** 캔버스 가장자리와의 여유 */
const EDGE_GAP = 8
/** 원 위 이웃한 노드 사이에 남길 최소 간격 */
const NODE_GAP = 6
/** "아직 연결 없음" 글자 줄의 높이 */
const ISOLATED_LABEL_HEIGHT = 20
/** 원과 아래 줄 사이 간격 */
const ROW_GAP = 16
/**
 * 아래 줄이 양옆으로 비워 두는 폭. 화면의 아래 모서리에는 확대 막대(왼쪽)와 범례(오른쪽)가 떠 있다.
 * 줄에 다 놓을 수 없으면 줄을 나눈다
 */
const ROW_CORNER = 160
/** 아래 줄에서 이웃한 노드 사이의 최소 간격 (이름 최대 폭에 대한 비율). 이보다 촘촘해지면 줄을 나눈다 */
const ROW_STEP_RATIO = 0.85
/** 아래 줄이 여러 줄일 때 줄 사이 간격 */
const ROW_LINE_GAP = 4
/** 곡선의 제어점을 중점에서 원의 중심 쪽으로 당기는 비율 */
const CURVE_PULL = 0.35
/** 곡선 거리 계산의 표본 수 (구간 수) */
const CURVE_SAMPLES = 64
/** 선 굵기. 좁은 화면에서는 선이 뭉치지 않게 가늘게 */
const LINK_WIDTH = { min: 2, step: 1.5, max: 8 }
const LINK_WIDTH_COMPACT = { min: 1.25, step: 0.6, max: 3.5 }

const LABEL_BELOW: BridgeLabel = { dx: 0, dy: 1, align: 'center', baseline: 'top' }

/** 원 위 angle 자리에 있는 노드의 이름 자리. 좁은 화면에서는 옆에 둘 폭이 없어 위·아래만 쓴다 */
function ringLabel(angle: number, compact: boolean): BridgeLabel {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  if (compact || Math.abs(cos) < LABEL_SIDE_COS) {
    return sin < -1e-6 ? { dx: 0, dy: -1, align: 'center', baseline: 'bottom' } : { ...LABEL_BELOW }
  }
  return { dx: cos, dy: sin, align: cos > 0 ? 'left' : 'right', baseline: 'middle' }
}

/**
 * 노드의 제자리를 정한다. 같은 입력이면 항상 같은 자리다.
 * - 연결이 있는 노드(connected=true)는 원 위에 고르게 놓는다. 주어진 순서대로 12시 방향부터 시계 방향.
 * - 연결이 없는 노드는 원 아래 줄에 놓고 isolatedLabel을 준다. 한 줄에 다 놓으면 이름이 겹칠 만큼 많으면 여러 줄로 나눈다.
 * - 연결이 있는 노드가 하나도 없으면(빈 상태) 모든 노드를 원 위에 놓고 isolatedLabel은 null이다.
 * - 노드가 1개면 중심에 놓는다.
 * 원의 반지름은 가장 큰 노드와 그 이름(labels의 자리, labelWidth 폭)이 캔버스 안에 들어오는 가장 큰 값이다.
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
  const labelWidth = labelHalf * 2

  const anyConnected = nodes.some((n) => n.connected)
  const ring = anyConnected ? nodes.filter((n) => n.connected) : [...nodes]
  const row = anyConnected ? nodes.filter((n) => !n.connected) : []

  // 아래 줄의 폭: 아래 모서리의 확대 막대·범례를 피해 가운데에 모은다.
  // 한 줄에 이름이 읽힐 만큼만 놓고, 넘치면 줄을 늘린다 (그만큼 원이 작아진다)
  const rowFull = Math.max(0, width - 2 * (Math.max(nodeMax, labelHalf) + EDGE_GAP))
  const rowStep = labelWidth * ROW_STEP_RATIO
  // 모서리를 비우고도 한 줄에 둘은 놓을 수 있을 때만 비운다. 그보다 좁으면 폭을 다 쓴다
  const rowInner = width - 2 * ROW_CORNER
  const rowSpan = rowInner >= 2 * rowStep ? Math.min(rowFull, rowInner) : rowFull
  const perLine = Math.max(1, Math.floor(rowSpan / rowStep))
  const lines = Math.ceil(row.length / perLine)
  const lineHeight = 2 * nodeMax + LABEL_HEIGHT + ROW_LINE_GAP
  const rowHeight = lines > 0 ? lines * lineHeight + ISOLATED_LABEL_HEIGHT + ROW_GAP : 0
  const ringTop = EDGE_GAP
  const ringBottom = Math.max(ringTop, height - rowHeight - EDGE_GAP)
  const center: Point = { x: width / 2, y: (ringTop + ringBottom) / 2 }
  const halfW = width / 2 - EDGE_GAP
  const halfH = (ringBottom - ringTop) / 2

  const angles = ring.map((_, i) => -Math.PI / 2 + (2 * Math.PI * i) / ring.length)
  const ringLabels = angles.map((angle) => ringLabel(angle, compact))

  // 노드마다 "그 노드와 이름이 캔버스 안에 있으려면 반지름이 얼마까지인가"를 구해 가장 작은 값을 쓴다
  let fit = Infinity
  angles.forEach((angle, i) => {
    const cos = Math.abs(Math.cos(angle))
    const sin = Math.abs(Math.sin(angle))
    const label = ringLabels[i]
    if (label.align === 'center') {
      // 이름이 위나 아래: 세로로 노드 + 이름, 가로로 노드와 이름 절반 중 넓은 쪽
      if (cos > 1e-6) fit = Math.min(fit, (halfW - Math.max(nodeMax, labelHalf)) / cos)
      if (sin > 1e-6) fit = Math.min(fit, (halfH - nodeMax - LABEL_GAP - LABEL_HEIGHT) / sin)
    } else {
      // 이름이 옆: 가로로 노드 가장자리 너머 이름 전체, 세로로 노드와 (비스듬히 놓인) 이름 중 높은 쪽
      const reach = nodeMax + LABEL_GAP
      fit = Math.min(fit, (halfW - labelWidth) / cos - reach)
      if (sin > 1e-6) {
        fit = Math.min(fit, (halfH - Math.max(nodeMax, reach * sin + LABEL_HEIGHT / 2)) / sin)
      }
    }
  })
  if (!Number.isFinite(fit)) fit = Math.min(halfW, halfH)
  fit = Math.max(0, fit)
  // 원 위 이웃한 노드가 겹치지 않는 최소 반지름. 캔버스가 이보다 작으면 겹치지 않는 쪽을 고른다 (확대·이동으로 볼 수 있다)
  const noOverlap = ring.length > 1 ? (nodeMax + NODE_GAP / 2) / Math.sin(Math.PI / ring.length) : 0
  const radius = ring.length > 1 ? Math.max(fit, noOverlap) : fit

  const anchors = new Map<string, Point>()
  const labels = new Map<string, BridgeLabel>()
  if (ring.length === 1 && row.length === 0) {
    anchors.set(ring[0].id, { ...center })
    labels.set(ring[0].id, { ...LABEL_BELOW })
  } else {
    ring.forEach((node, i) => {
      anchors.set(node.id, {
        x: center.x + radius * Math.cos(angles[i]),
        y: center.y + radius * Math.sin(angles[i]),
      })
      labels.set(node.id, ringLabels[i])
    })
  }

  let isolatedLabel: Point | null = null
  if (row.length > 0) {
    const lastY = height - EDGE_GAP - ISOLATED_LABEL_HEIGHT - LABEL_HEIGHT - nodeMax
    let placed = 0
    for (let line = 0; line < lines; line++) {
      // 남은 노드를 남은 줄에 고르게 나눈다
      const count = Math.ceil((row.length - placed) / (lines - line))
      const step = rowSpan / count
      const left = (width - rowSpan) / 2
      const y = lastY - (lines - 1 - line) * lineHeight
      for (let i = 0; i < count; i++) {
        const node = row[placed + i]
        anchors.set(node.id, { x: left + step * (i + 0.5), y })
        labels.set(node.id, { ...LABEL_BELOW })
      }
      placed += count
    }
    isolatedLabel = { x: width / 2, y: height - EDGE_GAP - ISOLATED_LABEL_HEIGHT / 2 }
  }

  return { center, radius, anchors, labels, labelWidth, isolatedLabel, compact }
}

/** 노드 반지름 (px). 노트 수의 제곱근에 비례하고 최소·최대가 있다. maxNoteCount는 화면에 있는 노드 중 가장 큰 값 */
export function nodeRadius(noteCount: number, maxNoteCount: number, compact: boolean): number {
  const { min, max } = compact ? NODE_RADIUS_COMPACT : NODE_RADIUS
  if (!(maxNoteCount > 0) || !(noteCount > 0)) return min
  const ratio = Math.min(1, Math.sqrt(noteCount / maxNoteCount))
  return min + (max - min) * ratio
}

/** 선 굵기 (px). 연결 수가 늘수록 굵어지되 상한이 있다. 좁은 화면 배치(compact)에서는 범위가 가늘다 */
export function linkWidth(count: number, compact = false): number {
  const { min, step, max } = compact ? LINK_WIDTH_COMPACT : LINK_WIDTH
  const n = Math.max(1, count)
  return Math.min(max, min + step * Math.log2(n))
}

/**
 * 두 앵커를 잇는 곡선. 제어점은 선분의 중점에서 원의 중심 쪽으로 당긴 점이다 (원의 안쪽으로 휜다).
 * pull은 당기는 비율이다. 한 주제 쌍의 가닥이 여럿이면 가닥마다 다르게 당겨 겹치지 않게 한다 (strandPull)
 */
export function linkCurve(from: Point, to: Point, center: Point, pull = CURVE_PULL): Curve {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  return {
    from: { ...from },
    control: {
      x: mid.x + (center.x - mid.x) * pull,
      y: mid.y + (center.y - mid.y) * pull,
    },
    to: { ...to },
  }
}

/** 가닥 수별 당기는 비율. 가운데 가닥은 기본 휨(CURVE_PULL)에 가깝고, 바깥 가닥은 덜·더 휜다 */
const STRAND_PULLS: Record<number, readonly number[]> = {
  1: [CURVE_PULL],
  2: [0.2, 0.52],
  3: [0.1, 0.35, 0.6],
}

/** 한 주제 쌍의 lane번째 가닥(전체 lanes개)의 당기는 비율 */
export function strandPull(lane: number, lanes: number): number {
  const pulls = STRAND_PULLS[lanes] ?? STRAND_PULLS[1]
  return pulls[Math.min(lane, pulls.length - 1)]
}

/** 가는 가닥의 굵기 (px): 알고 있던 내용은 가는 실선, 확인 전은 더 가는 점선 */
const THIN_WIDTH = { known: 1.6, pending: 1.3 }
const THIN_WIDTH_COMPACT = { known: 1.1, pending: 1 }

/** 가닥의 굵기 (px). 이해함·이해 안 됨은 수에 따라 굵어지고, 알고 있던 내용·확인 전은 수와 관계없이 가늘다 */
export function strandWidth(
  kind: 'answered' | 'known' | 'pending',
  count: number,
  compact = false,
): number {
  if (kind === 'answered') return linkWidth(count, compact)
  return (compact ? THIN_WIDTH_COMPACT : THIN_WIDTH)[kind]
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
