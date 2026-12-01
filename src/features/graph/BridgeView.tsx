import type { RecommendationEvidence } from '../../api'

export interface BridgeViewProps {
  /** 패널의 근거 문장을 눌렀다. App의 openEvidence에 잇는다 (노트를 열고 문장을 강조) */
  onOpenEvidence: (evidence: RecommendationEvidence) => void
  /** 보는 중에 기능 플래그가 꺼졌다 (`GET /graph/bridges`가 404 NOT_FOUND). App이 v1 그래프로 돌려보내고 토스트로 알린다 */
  onUnavailable: () => void
}

/** 전체 그래프 v2 화면 (설계서 4장): 상단 요약, 캔버스, 오른쪽 패널, 빈 상태. App이 lazy로 불러온다 */
export function BridgeView(_props: BridgeViewProps) {
  return null
}
