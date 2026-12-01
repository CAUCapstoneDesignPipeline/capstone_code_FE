import type { Ref } from 'react'
import type { BridgeModel, BridgeSelection } from './bridges'

export interface BridgeCanvasHandle {
  /** 화면 가운데를 기준으로 확대(>1)·축소(<1) */
  zoomBy: (factor: number) => void
  /** 확대·이동을 처음 상태로 되돌린다 */
  resetView: () => void
}

export interface BridgeCanvasProps {
  /** 그릴 노드와 선. "이해 안 됨만 보기"가 켜져 있으면 부른 쪽이 confusedOnlyModel로 거른 것을 준다 */
  model: BridgeModel
  /** 고른 주제나 선. 호버가 끝나도 밝게 남는다. null이 아니면 떠다니는 폭과 빛 점을 줄여 화면을 조용하게 한다 */
  selection: BridgeSelection
  /** 노드·선을 누르면 그 선택, 빈 곳을 누르면 null */
  onSelect: (selection: BridgeSelection) => void
  /**
   * 이 사용자가 지난번에 v2를 본 시각 (RFC 3339). lastAnsweredAt이 이보다 뒤인 선은 들어올 때의 애니메이션 끝에 한 번 반짝인다.
   * 처음 보는 것이면 null (반짝이지 않는다)
   */
  seenAt: string | null
  className?: string
  ref?: Ref<BridgeCanvasHandle>
}

/**
 * 전체 그래프 v2의 캔버스 (설계서 4.6). 배경 캔버스(BridgeBackdrop)와 그래프 캔버스를 자기 안에 겹쳐 그리고,
 * 크기는 부모를 채운다 (ResizeObserver). 테마는 useTheme으로 읽는다. 선 호버의 말풍선도 여기서 그린다.
 * 상단 요약, 패널, 범례, 화면 낭독기용 목록은 BridgeView가 맡는다.
 */
export function BridgeCanvas(_props: BridgeCanvasProps) {
  return null
}
