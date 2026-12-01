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

function todo(..._args: unknown[]): never {
  throw new Error('아직 구현하지 않았습니다 (feat/graph-v2-data)')
}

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
  return todo(nodes, size)
}

/** 노드 반지름 (px). 노트 수의 제곱근에 비례하고 최소·최대가 있다. maxNoteCount는 화면에 있는 노드 중 가장 큰 값 */
export function nodeRadius(noteCount: number, maxNoteCount: number, compact: boolean): number {
  return todo(noteCount, maxNoteCount, compact)
}

/** 선 굵기 (px). 연결 수가 늘수록 굵어지되 상한이 있다 */
export function linkWidth(count: number): number {
  return todo(count)
}

/** 두 앵커를 잇는 곡선. 제어점은 선분의 중점에서 원의 중심 쪽으로 당긴 점이다 (원의 안쪽으로 휜다) */
export function linkCurve(from: Point, to: Point, center: Point): Curve {
  return todo(from, to, center)
}

/** 곡선 위의 점. t는 0(from) … 1(to) */
export function curvePoint(curve: Curve, t: number): Point {
  return todo(curve, t)
}

/** 점에서 곡선까지의 가장 가까운 거리 (px) */
export function distanceToCurve(curve: Curve, point: Point): number {
  return todo(curve, point)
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
  return todo(point, nodes, links, tolerance)
}
