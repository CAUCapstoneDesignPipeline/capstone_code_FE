import type { NoteSummary, OpenRecommendation, Topic } from '../../api'
import type { Bridge, BridgeTopicRef } from '../../api/bridges'
import { waitingRecommendations } from '../../lib/openRecommendations'
import type { RecommendationAnswer } from '../../lib/recommendations'
import { descendantIds, topicChildren, topicPath } from '../../lib/topicTree'

/** 주제와 그 하위 주제 전부의 id */
export function subtreeIds(topics: readonly Topic[], topicId: string): Set<string> {
  return new Set([topicId, ...descendantIds(topicChildren(topics), topicId)])
}

/** 주제와 하위 주제의 노트 수 합 (노트 구역 제목의 수) */
export function subtreeNoteCount(topics: readonly Topic[], ids: ReadonlySet<string>): number {
  return topics.filter((t) => ids.has(t.id)).reduce((n, t) => n + t.noteCount, 0)
}

/** 주제의 최상위 주제 id (전체 그래프 v2는 최상위 주제 단위로 그린다) */
export function rootTopicId(topics: readonly Topic[], topicId: string): string {
  return topicPath(topics, topicId)[0]?.id ?? topicId
}

/** 노트 id 중 주제(와 하위 주제)에 속한 것 */
export function notesInSubtree(
  notes: readonly NoteSummary[],
  ids: ReadonlySet<string>,
): Set<string> {
  return new Set(notes.filter((n) => n.topicId !== null && ids.has(n.topicId)).map((n) => n.id))
}

/**
 * 확인할 연결: 이 주제(와 하위 주제)의 노트가 한쪽이라도 근거인 답 대기 추천.
 * 사이드바 주제 줄의 까만 배지(waitingCountsByTopic)와 같은 기준이라 수가 같다.
 */
export function waitingForTopic(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
  noteIds: ReadonlySet<string>,
): OpenRecommendation[] {
  return waitingRecommendations(list, answers).filter(
    (r) => noteIds.has(r.evidenceA.noteId) || noteIds.has(r.evidenceB.noteId),
  )
}

const touches = (b: Bridge, noteIds: ReadonlySet<string>) =>
  noteIds.has(b.a.evidence.noteId) || noteIds.has(b.b.evidence.noteId)

/** 다시 볼 연결: "이해 안 됨"으로 답한 연결 가운데 이 주제의 노트가 근거인 것. 최근에 답한 순 */
export function revisitBridges(bridges: readonly Bridge[], noteIds: ReadonlySet<string>): Bridge[] {
  return bridges
    .filter((b) => b.status === 'confused' && touches(b, noteIds))
    .sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))
}

/**
 * 이어진 과목: 답한 연결로 이어진 다른 과목(최상위 주제)과 그 수. 수가 많은 순, 같으면 이름순.
 * 연결의 주제는 근거 노트가 속한 최상위 주제다 (BridgeSide.topic). rootId는 이 주제의 최상위 주제다
 */
export function connectedSubjects(
  bridges: readonly Bridge[],
  noteIds: ReadonlySet<string>,
  rootId: string,
): { topic: BridgeTopicRef; count: number }[] {
  const counts = new Map<string, { topic: BridgeTopicRef; count: number }>()
  for (const b of bridges) {
    const sides = [b.a, b.b]
    const mine = sides.filter((s) => noteIds.has(s.evidence.noteId))
    if (mine.length === 0) continue
    for (const other of sides) {
      if (noteIds.has(other.evidence.noteId) || other.topic.id === rootId) continue
      const got = counts.get(other.topic.id)
      if (got) got.count++
      else counts.set(other.topic.id, { topic: other.topic, count: 1 })
    }
  }
  return [...counts.values()].sort(
    (x, y) => y.count - x.count || x.topic.name.localeCompare(y.topic.name, 'ko'),
  )
}

/** 이 주제에 바로 속한 노트를 최근에 고친 순으로 */
export function recentNotes(notes: readonly NoteSummary[]): NoteSummary[] {
  return [...notes].sort(
    (x, y) => y.updatedAt.localeCompare(x.updatedAt) || x.id.localeCompare(y.id),
  )
}
