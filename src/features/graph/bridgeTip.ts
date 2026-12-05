// 전체 그래프 v2의 선 말풍선 (주제색·라벨 설계서 4장 주제 라벨·연결 기호, 7장 수 배지).
// 엔진이 올린 선의 내용을 이 저장소에 넣으면 LinkTip이 라벨 부품으로 그린다. 자리는 placeTip이 정한다.
import type { TopicColorKey } from '../../lib/topicColors'

/** 선의 한쪽 끝: 주제(라벨)와, 노트 단계면 노트 제목 */
export interface TipEnd {
  topicId: string
  topicName: string
  colorKey: TopicColorKey
  /** 노트 단계의 끝이면 노트 제목, 주제면 null */
  note: string | null
}

export interface LinkTipInfo {
  a: TipEnd
  b: TipEnd
  /** 답한 연결 수 (이해함·이해 안 됨·알고 있던 내용) */
  count: number
  confused: number
  known: number
  lost: number
  /** 확인할 연결 수 (그리지 않은 것 포함) */
  pending: number
}

/** 화면 낭독기와 배지의 뜻 (색만으로 갈리지 않게) */
export const linkCountText = (count: number) => `연결 ${count}개`
export const pendingCountText = (count: number) => `확인할 연결 ${count}개`

/** 말풍선 내용 저장소. 내용이 바뀔 때만 알린다 (포인터를 따라 움직이는 자리는 엔진이 직접 옮긴다) */
export interface TipStore {
  get: () => LinkTipInfo | null
  set: (info: LinkTipInfo | null) => void
  subscribe: (listener: () => void) => () => void
}

export function createTipStore(): TipStore {
  let value: LinkTipInfo | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (info) => {
      if (info === value) return
      value = info
      for (const l of listeners) l()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export interface TipRect {
  left: number
  top: number
  right: number
  bottom: number
}

function overlap(a: TipRect, b: TipRect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return w > 0 && h > 0 ? w * h : 0
}

/**
 * 말풍선의 왼쪽 위 자리 (캔버스 CSS px). 포인터 둘레의 자리들(선에 수직인 양쪽, 위, 아래, 옆)을 화면 안으로 당겨 보고,
 * 가리는 것(선 양 끝의 노드와 이름 상자, 포인터 바로 아래)이 가장 적은 곳을 고른다. 같으면 앞의 후보(선에서 띄운 위쪽)가 먼저다.
 * normal은 포인터 자리에서 선에 수직인 단위 벡터다 (없으면 위·아래·옆만 본다)
 */
export function placeTip(
  pointer: { x: number; y: number },
  size: { width: number; height: number },
  bounds: { width: number; height: number },
  obstacles: readonly TipRect[],
  normal: { x: number; y: number } | null,
  gap = 14,
): { x: number; y: number } {
  const { width: w, height: h } = size
  const margin = 8
  const centers: { x: number; y: number }[] = []
  if (normal) {
    // 위쪽을 보는 법선을 먼저 본다
    const n = normal.y <= 0 ? normal : { x: -normal.x, y: -normal.y }
    for (const s of [1, -1]) {
      const reach = gap + Math.abs(n.x) * (w / 2) + Math.abs(n.y) * (h / 2)
      centers.push({ x: pointer.x + n.x * s * reach, y: pointer.y + n.y * s * reach })
    }
  }
  centers.push(
    { x: pointer.x, y: pointer.y - gap - h / 2 },
    { x: pointer.x, y: pointer.y + gap + 6 + h / 2 },
    { x: pointer.x + gap + w / 2, y: pointer.y },
    { x: pointer.x - gap - w / 2, y: pointer.y },
  )
  // 포인터 바로 아래(손가락·커서가 가리키는 곳)도 가리는 것으로 본다
  const cursor: TipRect = {
    left: pointer.x - 10,
    top: pointer.y - 10,
    right: pointer.x + 10,
    bottom: pointer.y + 10,
  }
  let best: { x: number; y: number } | null = null
  let bestScore = Infinity
  centers.forEach((c, i) => {
    const x = Math.max(margin, Math.min(bounds.width - w - margin, c.x - w / 2))
    const y = Math.max(margin, Math.min(bounds.height - h - margin, c.y - h / 2))
    const rect = { left: x, top: y, right: x + w, bottom: y + h }
    let score = overlap(rect, cursor) * 4
    for (const o of obstacles) score += overlap(rect, o)
    // 같은 점수면 앞의 후보, 화면 안으로 많이 당긴 후보는 조금 뒤로
    score += i * 0.01 + (Math.abs(x - (c.x - w / 2)) + Math.abs(y - (c.y - h / 2))) * 0.001
    if (score < bestScore) {
      bestScore = score
      best = { x, y }
    }
  })
  return best ?? { x: margin, y: margin }
}
