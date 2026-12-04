// 답할 수 있는 추천 목록(GET /recommendations)을 화면별로 나누는 순수 함수 (docs api/rules.md "추천 노출과 답").
// 노트 패널의 카드, 사이드바 노트 줄의 답 대기 수, "발견" 목록, 그래프 v2 패널의 카드가 같은 목록을 쓴다.
import type { OpenRecommendation, Recommendation } from '../api'

/** 목록 항목에서 카드 모양(Recommendation)만 남긴다 */
function toCard(r: OpenRecommendation): Recommendation {
  return {
    id: r.id,
    revision: r.revision,
    freshness: r.freshness,
    evidenceA: r.evidenceA,
    evidenceB: r.evidenceB,
    externalKnowledge: r.externalKnowledge,
    conclusion: r.conclusion,
    relatedKeywords: r.relatedKeywords,
  }
}

/**
 * 이 노트가 근거(A·B 어느 쪽이든)인 카드. 근거 A가 이 노트가 되게 돌린다 (카드는 A 쪽 노트에 넣는다).
 * 순서는 목록 그대로(새로 나온 순)다. 이해가 안 됨만 남긴 카드도 넣는다 (패널에 남아 최종 답을 받는다).
 */
export function cardsForNote(
  list: readonly OpenRecommendation[],
  noteId: string,
): Recommendation[] {
  const out: Recommendation[] = []
  for (const r of list) {
    if (r.evidenceA.noteId === noteId) out.push(toCard(r))
    else if (r.evidenceB.noteId === noteId)
      out.push({ ...toCard(r), evidenceA: r.evidenceB, evidenceB: r.evidenceA })
  }
  return out
}
