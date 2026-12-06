// 노트 삭제 확인 창의 문구 (functional-spec 앱이 정하는 문구, docs #63 제안)
import type { OpenRecommendation } from '../../api'

const BASE = '삭제한 노트는 되돌릴 수 없습니다.'

/** 이 노트가 지금 답을 기다리는 추천의 근거(A·B 어느 쪽이든)인지. 답한 추천은 목록에 없어 알 수 없다 */
export function isEvidenceOfOpenRecommendation(
  list: readonly OpenRecommendation[] | undefined,
  noteId: string,
): boolean {
  return (list ?? []).some((r) => r.evidenceA.noteId === noteId || r.evidenceB.noteId === noteId)
}

/**
 * 서버는 추천의 근거로 쓰인 노트도 지우게 한다. 답을 기다리는 추천이 이 노트에 기대고 있으면 그 사실을,
 * 알 수 없으면(답한 추천은 목록에 없다) 그럴 수 있다는 것을 알린다
 */
export function noteDeleteDescription(usedAsEvidence: boolean): string {
  return usedAsEvidence
    ? `${BASE} 이 노트는 추천의 근거로 쓰였습니다. 삭제하면 그 추천은 근거를 잃습니다.`
    : `${BASE} 이 노트가 추천의 근거로 쓰였다면, 삭제하면 그 추천은 근거를 잃습니다.`
}
