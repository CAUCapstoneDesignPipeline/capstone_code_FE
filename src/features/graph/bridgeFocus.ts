// 전체 그래프 v2에서 고르거나 올린 것의 밝기 (주제색·라벨 설계서 11장). 노드·선마다 emph 목표를 정하는 순수 함수만 둔다.
import type { BridgeHit } from './bridgeGeometry'
import type { BridgeSelection } from './bridges'

/** 고른 것의 밝기 단계 (emph 목표). 고른 선의 양 끝·고른 주제는 1, 고른 주제와 이어진 상대 주제는 중간 */
export const FOCUS_LIT = 1
export const FOCUS_PARTNER = 0.55
/** 호버만 있을 때는 같은 조명을 이 비율로 약하게 미리 보인다 */
export const FOCUS_PREVIEW = 0.6

interface FocusNode {
  node: { id: string; kind: 'topic' | 'note' }
  parent: FocusNode | null
  leaving?: boolean
}
interface FocusLink {
  link: { id: string; topicPairId: string }
  a: FocusNode
  b: FocusNode
  leaving?: boolean
}

/**
 * 노드·선마다 밝기 목표. 들지 않은 것은 dimLevel이다 (아무것도 고르거나 올리지 않았으면 0, 호버만이면 약하게 흐림, 고르면 -1).
 * - 선: 그 선(주제 쌍이면 갈라진 노트 사이 선 모두)과 양 끝, 양 끝 노트가 속한 주제까지 밝다
 * - 주제: 그 주제(와 그 노트)는 가장 밝고, 닿은 선과 상대 주제(노트면 그 주제)는 중간이다
 */
export function focusLevels(
  nodes: readonly FocusNode[],
  links: readonly FocusLink[],
  selection: BridgeSelection,
  hover: BridgeHit,
): { nodeLevel: Map<string, number>; linkLevel: Map<string, number>; dimLevel: number } {
  const nodeLevel = new Map<string, number>()
  const linkLevel = new Map<string, number>()
  const raise = (map: Map<string, number>, id: string, level: number) =>
    map.set(id, Math.max(map.get(id) ?? -Infinity, level))
  const raiseNode = (n: FocusNode, level: number) => {
    raise(nodeLevel, n.node.id, level)
    // 노트가 밝으면 그 노트가 속한 주제(사구·별 무리와 이름)도 같은 밝기로 남긴다
    if (n.parent) raise(nodeLevel, n.parent.node.id, level)
  }
  const light = (target: BridgeHit | BridgeSelection, scale: number) => {
    if (!target) return false
    let any = false
    if (target.kind === 'link') {
      for (const l of links) {
        if (l.leaving || (l.link.id !== target.id && l.link.topicPairId !== target.id)) continue
        raise(linkLevel, l.link.id, FOCUS_LIT * scale)
        raiseNode(l.a, FOCUS_LIT * scale)
        raiseNode(l.b, FOCUS_LIT * scale)
        any = true
      }
      return any
    }
    const target_ = nodes.find((n) => n.node.id === target.id && !n.leaving)
    if (!target_) return false
    raiseNode(target_, FOCUS_LIT * scale)
    // 펼친 주제는 그 노트에 닿은 선까지 밝힌다
    const touches = (n: FocusNode) => n.node.id === target.id || n.parent?.node.id === target.id
    for (const l of links) {
      if (l.leaving) continue
      const ta = touches(l.a)
      const tb = touches(l.b)
      if (!ta && !tb) continue
      raise(linkLevel, l.link.id, FOCUS_LIT * scale)
      raiseNode(ta ? l.a : l.b, FOCUS_LIT * scale)
      raiseNode(ta ? l.b : l.a, FOCUS_PARTNER * scale)
    }
    return true
  }
  const picked = light(selection, 1)
  const hovered = light(hover, picked ? 1 : FOCUS_PREVIEW)
  const dimLevel = picked ? -1 : hovered ? -FOCUS_PREVIEW : 0
  return { nodeLevel, linkLevel, dimLevel }
}
