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
  /** 노트 제목을 이웃 제목과 겹치지 않게 세로로 민 거리 (px, 노드 중심 기준). 없으면 0 */
  oy?: number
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
  /** 노트 제목 한 줄의 최대 폭 (px). 넘는 제목은 그리는 쪽이 줄인다 */
  noteLabelWidth: number
  /** 노드 id → 반지름 (px). 펼친 주제는 조금 크다. 노트는 작은 원이다 */
  radii: ReadonlyMap<string, number>
  /** 그릴 것(노드, 이름, 노트 제목)을 모두 담는 상자. 캔버스보다 크면 보기를 줄여 맞춘다 */
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

/** 배치에 넘기는 노드. 노트는 펼친 주제(topicId) 둘레에 놓는다 */
export interface LayoutNode {
  id: string
  connected: boolean
  kind?: 'topic' | 'note'
  /** 노트면 속한 주제 id */
  topicId?: string
  /** 주제: 펼쳐져 있는지 */
  expanded?: boolean
  /** 주제: 노드 크기를 정하는 연결 수 (답한 연결과 확인할 연결) */
  linkCount?: number
  /** 노트: 이어진 다른 주제 id. 노트를 그 방향에 가깝게 놓는다 */
  partners?: readonly string[]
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

/** 노드 반지름의 범위 (px). 좁은 화면에서는 작게. 가장 큰 것이 가장 작은 것의 두 배를 넘지 않는다 */
const NODE_RADIUS = { min: 13, max: 26 }
const NODE_RADIUS_COMPACT = { min: 10, max: 19 }
/** 연결 없는 주제의 작은 점 (px). 누르는 영역은 ISOLATED_HIT까지 넓힌다 */
export const ISOLATED_RADIUS = 5
const ISOLATED_RADIUS_COMPACT = 4
export const ISOLATED_HIT = 13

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

/** 펼친 주제의 원은 이만큼 커진다 */
export const EXPANDED_SCALE = 1.22
/** 노트 노드의 반지름 (px) */
const NOTE_RADIUS = 6
const NOTE_RADIUS_COMPACT = 5
/** 노트 제목의 최대 폭 (px) */
const NOTE_LABEL_WIDTH = 128
const NOTE_LABEL_WIDTH_COMPACT = 96
/** 노트 제목 한 줄의 높이. 같은 쪽 제목끼리 이만큼 떨어뜨린다 */
const NOTE_LABEL_HEIGHT = 17
/** 노트 단 한 줄의 높이 (노트 사이 세로 간격, px) */
const NOTE_ROW = 22
const NOTE_ROW_COMPACT = 20
/** 펼친 주제 가장자리와 노트 단 사이 (px) */
const NOTE_COLUMN_GAP = 16

/** 두 각의 차 (-π … π] */
function angleDiff(a: number, b: number): number {
  let d = a - b
  while (d <= -Math.PI) d += Math.PI * 2
  while (d > Math.PI) d -= Math.PI * 2
  return d
}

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
 * - 연결이 있는 주제(connected=true)는 원 위에 놓는다. 주어진 순서대로 12시 방향부터 시계 방향.
 *   펼친 주제(expanded)는 노트 둘레와 제목까지 차지하는 만큼 원 위 몫을 더 받고, 이웃이 겹치지 않을 만큼 원이 커진다.
 * - 노트(kind=note)는 속한 펼친 주제를 둘러싼 호 위, 원의 안쪽을 향한 쪽에 놓는다. 이어진 다른 주제 쪽에 가까운 순서로 늘어놓고,
 *   제목은 옆(오른쪽 반은 오른쪽, 왼쪽 반은 왼쪽)에 두되 같은 쪽 제목끼리 세로로 밀어 겹치지 않게 한다.
 * - 연결이 없는 주제는 원 아래 줄에 놓고 isolatedLabel을 준다. 한 줄에 다 놓으면 이름이 겹칠 만큼 많으면 여러 줄로 나눈다.
 * - 연결이 있는 주제가 하나도 없으면(빈 상태) 모든 주제를 원 위에 놓고 isolatedLabel은 null이다.
 * - 주제가 1개면 중심에 놓는다. 그 주제를 펼치면 노트가 위쪽 호에 퍼지고 이름은 아래에 남는다.
 * 원의 반지름은 노드와 그 이름(노트 묶음 포함)이 캔버스 안에 들어오는 가장 큰 값이다. 펼친 묶음이 겹치지 않는 쪽이
 * 더 크면 그 값을 쓰고, 이때 bounds가 캔버스를 넘는다(그리는 쪽이 보기를 줄인다).
 * pin이 있으면 그 주제의 각도를 pin.angle에 맞추도록 원 전체를 돌린다 (펼칠 때 누른 주제가 제자리에 머문다).
 */
export function bridgeLayout(
  input: readonly LayoutNode[],
  size: Size,
  pin?: { id: string; angle: number },
): BridgeLayout & { angles: ReadonlyMap<string, number> } {
  const width = Math.max(0, size.width)
  const height = Math.max(0, size.height)
  const compact = width < BRIDGE_COMPACT_WIDTH
  const nodeMax = (compact ? NODE_RADIUS_COMPACT : NODE_RADIUS).max
  const labelHalf = compact ? LABEL_HALF_WIDTH_COMPACT : LABEL_HALF_WIDTH
  const labelWidth = labelHalf * 2
  const noteRadius = compact ? NOTE_RADIUS_COMPACT : NOTE_RADIUS
  const noteLabelWidth = compact ? NOTE_LABEL_WIDTH_COMPACT : NOTE_LABEL_WIDTH

  const topics = input.filter((n) => n.kind !== 'note')
  const notes = input.filter((n) => n.kind === 'note')
  const most = mostLinks(topics)
  const radii = new Map<string, number>()
  for (const n of topics) {
    const r = topicRadius(n, most, compact)
    radii.set(n.id, n.expanded ? r * EXPANDED_SCALE : r)
  }
  for (const n of notes) radii.set(n.id, noteRadius)
  const notesOf = new Map<string, LayoutNode[]>()
  for (const n of notes) {
    const list = notesOf.get(n.topicId ?? '')
    if (list) list.push(n)
    else notesOf.set(n.topicId ?? '', [n])
  }

  const anyConnected = topics.some((n) => n.connected)
  const ring = anyConnected ? topics.filter((n) => n.connected) : [...topics]
  const row = anyConnected ? topics.filter((n) => !n.connected) : []
  const single = ring.length === 1 && row.length === 0

  // 펼친 주제가 노트 묶음까지 차지하는 크기: 중심에서 가로·세로로 뻗는 거리.
  // 노트는 주제 양옆에 두 단으로 서고 제목은 바깥쪽을 향한다. 주제 이름은 위나 아래로 옮긴다
  const noteRow = compact ? NOTE_ROW_COMPACT : NOTE_ROW
  const bundle = new Map<string, { column: number; rows: number; ext: number; extY: number }>()
  for (const n of ring) {
    if (!n.expanded) continue
    const count = notesOf.get(n.id)?.length ?? 0
    const r = radii.get(n.id)!
    // 노트 제목이 위·아래로 옮긴 주제 이름의 폭 밖에서 시작하게 한다 (작은 주제에서도 둘이 겹치지 않게)
    const column = Math.max(
      r + NOTE_COLUMN_GAP + noteRadius,
      labelHalf - noteRadius - LABEL_GAP + 4,
    )
    const rows = Math.ceil(count / 2)
    const nameReach = r + LABEL_GAP + LABEL_HEIGHT * 2
    bundle.set(n.id, {
      column,
      rows,
      ext: column + noteRadius + LABEL_GAP + noteLabelWidth,
      extY: Math.max(((rows - 1) * noteRow) / 2 + NOTE_LABEL_HEIGHT / 2, nameReach),
    })
  }

  // 아래 줄의 폭: 아래 모서리의 확대 막대·범례를 피해 가운데에 모은다.
  // 한 줄에 이름이 읽힐 만큼만 놓고, 넘치면 줄을 늘린다 (그만큼 원이 작아진다)
  const rowFull = Math.max(0, width - 2 * (Math.max(nodeMax, labelHalf) + EDGE_GAP))
  const rowStep = labelWidth * ROW_STEP_RATIO
  // 모서리를 비우고도 한 줄에 둘은 놓을 수 있을 때만 비운다. 그보다 좁으면 폭을 다 쓴다
  const rowInner = width - 2 * ROW_CORNER
  const rowSpan = rowInner >= 2 * rowStep ? Math.min(rowFull, rowInner) : rowFull
  const perLine = Math.max(1, Math.floor(rowSpan / rowStep))
  const lines = Math.ceil(row.length / perLine)
  // 아래 줄은 작은 점이라 줄 높이를 점의 누르는 영역만큼만 쓴다. 남는 높이는 원(연결된 주제)이 가져간다
  const rowReach = ISOLATED_HIT
  const lineHeight = 2 * rowReach + LABEL_HEIGHT + ROW_LINE_GAP
  const rowHeight = lines > 0 ? lines * lineHeight + ISOLATED_LABEL_HEIGHT + ROW_GAP : 0
  const ringTop = EDGE_GAP
  const ringBottom = Math.max(ringTop, height - rowHeight - EDGE_GAP)
  const center: Point = { x: width / 2, y: (ringTop + ringBottom) / 2 }
  const halfW = width / 2 - EDGE_GAP
  const halfH = (ringBottom - ringTop) / 2

  // 원 위의 몫: 접힌 주제는 같은 몫, 펼친 주제는 묶음 크기만큼 더 받는다 (펼친 것이 없으면 지금처럼 고르게)
  const unit = Math.max(nodeMax, labelHalf)
  const weights = ring.map((n) => {
    const b = bundle.get(n.id)
    return b ? Math.max(unit, b.ext) : unit
  })
  const total = weights.reduce((a, w) => a + w, 0)
  const angles: number[] = []
  {
    let at = 0
    ring.forEach((_, i) => {
      angles.push(-Math.PI / 2 + (2 * Math.PI * (at + weights[i] / 2 - weights[0] / 2)) / total)
      at += weights[i]
    })
  }
  if (pin) {
    const i = ring.findIndex((n) => n.id === pin.id)
    if (i >= 0) {
      const turn = angleDiff(pin.angle, angles[i])
      for (let k = 0; k < angles.length; k++) angles[k] += turn
    }
  }
  const ringLabels = angles.map((angle) => ringLabel(angle, compact))

  // 노드마다 "그 노드와 이름(펼친 주제는 노트 묶음)이 캔버스 안에 있으려면 반지름이 얼마까지인가"를 구해 가장 작은 값을 쓴다
  let fit = Infinity
  angles.forEach((angle, i) => {
    const cos = Math.abs(Math.cos(angle))
    const sin = Math.abs(Math.sin(angle))
    const label = ringLabels[i]
    const b = bundle.get(ring[i].id)
    if (b) {
      if (cos > 1e-6) fit = Math.min(fit, (halfW - b.ext) / cos)
      if (sin > 1e-6) fit = Math.min(fit, (halfH - b.extY) / sin)
    } else if (label.align === 'center') {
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
  // 원 위 이웃한 노드가 겹치지 않는 최소 반지름. 펼친 묶음은 묶음 전체(제목 포함)가 이웃과 겹치지 않아야 한다.
  // 캔버스가 이보다 작으면 겹치지 않는 쪽을 고른다 (보기를 줄여 맞춘다)
  let noOverlap = 0
  if (ring.length > 1) {
    const half = (i: number, besideBundle: boolean) => {
      const b = bundle.get(ring[i].id)
      if (b) return b.ext
      return besideBundle ? unit + NODE_GAP : nodeMax + NODE_GAP / 2
    }
    for (let i = 0; i < ring.length; i++) {
      for (let j = i + 1; j < ring.length; j++) {
        const neighbor = j === i + 1 || (i === 0 && j === ring.length - 1)
        const near = bundle.has(ring[i].id) || bundle.has(ring[j].id)
        // 이웃이 아니어도 펼친 묶음은 원 안쪽으로 뻗으므로 맞은편 묶음·주제와 겹치지 않아야 한다
        if (!neighbor && !near) continue
        const gap = Math.abs(angleDiff(angles[j], angles[i])) || Math.PI * 2
        const chord = half(i, near) + half(j, near)
        noOverlap = Math.max(noOverlap, chord / (2 * Math.sin(Math.min(Math.PI, gap) / 2)))
      }
    }
  }
  const radius = ring.length > 1 ? Math.max(fit, noOverlap) : fit

  const anchors = new Map<string, Point>()
  const labels = new Map<string, BridgeLabel>()
  const angleOf = new Map<string, number>()
  if (single) {
    anchors.set(ring[0].id, { ...center })
    labels.set(ring[0].id, { ...LABEL_BELOW })
    angleOf.set(ring[0].id, Math.PI / 2)
  } else {
    ring.forEach((node, i) => {
      anchors.set(node.id, {
        x: center.x + radius * Math.cos(angles[i]),
        y: center.y + radius * Math.sin(angles[i]),
      })
      labels.set(node.id, ringLabels[i])
      angleOf.set(node.id, angles[i])
    })
  }

  let isolatedLabel: Point | null = null
  if (row.length > 0) {
    const lastY = height - EDGE_GAP - ISOLATED_LABEL_HEIGHT - LABEL_HEIGHT - rowReach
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

  // 펼친 주제의 노트: 양옆 두 단. 이어진 주제가 오른쪽에 있으면 오른쪽 단, 왼쪽이면 왼쪽 단에 두고,
  // 단 안에서는 이어진 주제가 위에 있을수록 위에 둔다 (선이 덜 엇갈린다). 두 단의 수는 많아야 하나 차이 난다
  for (const [topicId, b] of bundle) {
    const anchor = anchors.get(topicId)
    if (!anchor) continue
    const list = notesOf.get(topicId) ?? []
    const toward = (n: LayoutNode) => {
      let x = 0
      let y = 0
      for (const p of n.partners ?? []) {
        const at = anchors.get(p)
        if (!at) continue
        const len = Math.hypot(at.x - anchor.x, at.y - anchor.y) || 1
        x += (at.x - anchor.x) / len
        y += (at.y - anchor.y) / len
      }
      return { x, y }
    }
    const keyed = list.map((n, i) => ({ n, i, ...toward(n) }))
    const byX = [...keyed].sort((p, q) => p.x - q.x || p.i - q.i)
    const leftCount = Math.ceil(list.length / 2)
    // 왼쪽으로 기우는 노트가 반을 넘지 않으면 그 수만, 넘으면 반까지만 왼쪽에 둔다
    const leaning = byX.filter((p) => p.x < -1e-6).length
    const split = Math.max(list.length - leftCount, Math.min(leftCount, leaning))
    const sides = [byX.slice(0, split), byX.slice(split)] as const
    sides.forEach((side, k) => {
      const right = k === 1
      side.sort((p, q) => p.y - q.y || p.i - q.i)
      side.forEach((p, row) => {
        anchors.set(p.n.id, {
          x: anchor.x + (right ? b.column : -b.column),
          y: anchor.y + (row - (side.length - 1) / 2) * noteRow,
        })
        labels.set(p.n.id, {
          dx: right ? 1 : -1,
          dy: 0,
          align: right ? 'left' : 'right',
          baseline: 'middle',
          oy: 0,
        })
      })
    })
    // 주제 이름은 노트 단과 겹치지 않게 위(원의 위쪽 반)나 아래(아래쪽 반)에 둔다
    const above = single ? false : anchor.y <= center.y
    labels.set(
      topicId,
      above
        ? { dx: 0, dy: -1, align: 'center', baseline: 'bottom' }
        : { dx: 0, dy: 1, align: 'center', baseline: 'top' },
    )
  }

  // 그릴 것 전체의 상자
  const bounds = { minX: 0, minY: 0, maxX: width, maxY: height }
  for (const [id, at] of anchors) {
    const r = radii.get(id) ?? nodeMax
    const label = labels.get(id)
    const isNote = notes.some((n) => n.id === id)
    const w = isNote ? noteLabelWidth : labelWidth
    let minX = at.x - r
    let maxX = at.x + r
    let minY = at.y - r
    let maxY = at.y + r
    if (label) {
      const reach = r + LABEL_GAP
      const lx = at.x + label.dx * reach
      const ly = at.y + label.dy * reach + (label.oy ?? 0)
      const left = label.align === 'left' ? lx : label.align === 'right' ? lx - w : lx - w / 2
      minX = Math.min(minX, left)
      maxX = Math.max(maxX, left + w)
      minY = Math.min(minY, ly - LABEL_HEIGHT)
      maxY = Math.max(maxY, ly + LABEL_HEIGHT)
    }
    bounds.minX = Math.min(bounds.minX, minX - EDGE_GAP)
    bounds.maxX = Math.max(bounds.maxX, maxX + EDGE_GAP)
    bounds.minY = Math.min(bounds.minY, minY - EDGE_GAP)
    bounds.maxY = Math.max(bounds.maxY, maxY + EDGE_GAP)
  }

  return {
    center,
    radius,
    anchors,
    labels,
    labelWidth,
    isolatedLabel,
    compact,
    noteLabelWidth,
    radii,
    bounds,
    angles: angleOf,
  }
}

/** 노드 반지름 (px). 연결 수의 제곱근에 비례하고 최소·최대가 있다. maxLinkCount는 화면에 있는 연결된 주제 중 가장 큰 값 */
export function nodeRadius(linkCount: number, maxLinkCount: number, compact: boolean): number {
  const { min, max } = compact ? NODE_RADIUS_COMPACT : NODE_RADIUS
  if (!(maxLinkCount > 0) || !(linkCount > 0)) return min
  const ratio = Math.min(1, Math.sqrt(linkCount / maxLinkCount))
  return min + (max - min) * ratio
}

/** 크기를 견줄 가장 큰 연결 수: 연결된 주제 가운데서만 센다 (연결 없는 주제는 작은 점이다) */
export function mostLinks(topics: readonly { connected: boolean; linkCount?: number }[]): number {
  return topics.reduce((m, n) => (n.connected ? Math.max(m, n.linkCount ?? 0) : m), 0)
}

/** 주제 노드의 반지름. 연결 없는 주제는 작은 점이다 (주제색·라벨 설계서 10장) */
export function topicRadius(
  node: { connected: boolean; linkCount?: number },
  most: number,
  compact: boolean,
): number {
  if (!node.connected) return compact ? ISOLATED_RADIUS_COMPACT : ISOLATED_RADIUS
  return nodeRadius(node.linkCount ?? 0, most, compact)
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
