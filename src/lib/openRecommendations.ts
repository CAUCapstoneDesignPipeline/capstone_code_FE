// 답할 수 있는 추천 목록(GET /recommendations)을 화면별로 나누는 순수 함수 (docs api/rules.md "추천 노출과 답").
// 노트 패널의 카드, 사이드바 노트 줄의 답 대기 수, "발견" 목록, 그래프 v2 패널의 카드가 같은 목록을 쓴다.
import type {
  OpenRecommendation,
  OpenRecommendationList,
  Recommendation,
  RecommendationAnalogy,
} from '../api'
import { josaWa } from './korean'
import {
  groupByNotePair,
  MAX_VISIBLE_RECOMMENDATIONS,
  notePairKey,
  type RecommendationAnswer,
} from './recommendations'

/** 미분류를 가리키는 주제 id (BridgeTopicRef와 같다) */
const UNASSIGNED_ID = 'none'

/**
 * 목록 항목에서 카드 모양(Recommendation)만 남긴다. 비슷한 개념 추천의 kind·analogy, 연결형 카드의 link는 온 때만 남긴다
 * (오지 않은 카드는 이 필드가 생기기 전과 같은 모양이다)
 */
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
    ...(r.kind !== undefined && { kind: r.kind }),
    ...(r.analogy !== undefined && { analogy: r.analogy }),
    ...(r.link !== undefined && { link: r.link }),
  }
}

/** 비슷한 개념 카드의 A·B를 바꾼다. 카드의 근거 A·B를 돌릴 때 함께 돌린다 (docs api/rules.md "카드 상한과 기존 필드") */
export function swapAnalogy(analogy: RecommendationAnalogy): RecommendationAnalogy {
  return {
    ...analogy,
    mappings: analogy.mappings.map((m) => ({
      ...m,
      itemA: m.itemB,
      itemB: m.itemA,
      evidenceA: m.evidenceB,
      evidenceB: m.evidenceA,
    })),
    headingPathA: analogy.headingPathB,
    headingPathB: analogy.headingPathA,
  }
}

/**
 * 이 노트가 근거(A·B 어느 쪽이든)인 카드. 근거 A가 이 노트가 되게 돌린다 (카드는 A 쪽 노트에 넣는다).
 * 비슷한 개념 카드는 대응 항목과 제목 경로의 A·B도 함께 돌린다.
 * 같은 두 노트의 카드는 붙여 둔다(묶음은 처음 나온 자리에, #110). 그 밖의 순서는 목록 그대로(새로 나온 순)다.
 * 이해가 안 됨만 남긴 카드도 넣는다 (패널에 남아 최종 답을 받는다).
 */
export function cardsForNote(
  list: readonly OpenRecommendation[],
  noteId: string,
): Recommendation[] {
  const out: Recommendation[] = []
  for (const r of list) {
    if (r.evidenceA.noteId === noteId) out.push(toCard(r))
    else if (r.evidenceB.noteId === noteId)
      out.push({
        ...toCard(r),
        evidenceA: r.evidenceB,
        evidenceB: r.evidenceA,
        ...(r.analogy && { analogy: swapAnalogy(r.analogy) }),
      })
  }
  return groupByNotePair(out).flat()
}

/**
 * 노트 패널에 한 번에 보일 새 결론 추천 묶음 수 (docs api/rules.md "노트별 카드 장수와 순서").
 * 서버가 noteCardLimit(1~5)을 주면 그 값, 없으면(connections_home이 꺼진 계정·옛 서버·아직 받지 못함) 지금처럼 5다.
 * 범위 밖이거나 정수가 아니면 받지 않은 것으로 본다
 */
export function noteCardLimitOf(
  list: Pick<OpenRecommendationList, 'noteCardLimit'> | undefined,
): number {
  return receivedNoteCardLimit(list) ?? MAX_VISIBLE_RECOMMENDATIONS
}

/** 서버가 준 noteCardLimit. 없거나 계약 범위(1~5) 밖이면 null (connections_home이 꺼진 계정) */
export function receivedNoteCardLimit(
  list: Pick<OpenRecommendationList, 'noteCardLimit'> | undefined,
): number | null {
  const limit = list?.noteCardLimit
  return typeof limit === 'number' &&
    Number.isInteger(limit) &&
    limit >= 1 &&
    limit <= MAX_VISIBLE_RECOMMENDATIONS
    ? limit
    : null
}

/**
 * 노트 패널이 실제로 쓰는 묶음 수. noteCardLimit을 받은 계정이 "더 보기"를 눌렀으면 한도 없이 모두 보인다
 * (docs api/rules.md "노트별 카드 장수와 순서": 넘는 묶음은 "더 보기"에 둔다). 받지 않은 계정은 moreShown과 무관하게 5다
 */
export function panelCardLimit(
  list: Pick<OpenRecommendationList, 'noteCardLimit'> | undefined,
  moreShown: boolean,
): number {
  const limit = receivedNoteCardLimit(list)
  if (limit === null) return MAX_VISIBLE_RECOMMENDATIONS
  return moreShown ? Infinity : limit
}

/**
 * 목록을 검사 결과 순(checkRank)으로 놓는다 (docs api/rules.md "노트별 카드 장수와 순서"). 패널은 이 순서로 묶어 앞에서 장수만큼 보인다.
 * checkRank가 있는 항목을 작은 값부터 앞에 두고, 없는 항목(비슷한 개념 추천)은 그 뒤에 받은 순서 그대로 둔다.
 * 어느 항목에도 checkRank가 없으면(connections_home이 꺼진 계정) 받은 목록을 그대로 돌려준다
 */
export function byCheckRank<T extends Pick<OpenRecommendation, 'checkRank'>>(
  list: readonly T[],
): readonly T[] {
  if (!list.some((r) => r.checkRank !== undefined)) return list
  const ranked = list.filter((r) => r.checkRank !== undefined)
  ranked.sort((a, b) => a.checkRank! - b.checkRank!)
  return [...ranked, ...list.filter((r) => r.checkRank === undefined)]
}

/**
 * 답 대기 추천을 최근 순으로 둔다 ("찾은 연결" 묶음의 바탕).
 * 서버 목록이 이미 최신순이지만, 같은 시각은 받은 순서를 지키며 createdAt으로 한 번 더 맞춘다
 */
export function recentConnections(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
): OpenRecommendation[] {
  return waitingRecommendations(list, answers).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )
}

/** 아직 답하지 않은 추천인지. 이 화면에서 이미 답했으면(전송 중 포함) 답 대기가 아니다 */
function waiting(
  r: OpenRecommendation,
  answers: Readonly<Record<string, RecommendationAnswer>>,
): boolean {
  return r.status === 'pending' && answers[r.id] === undefined
}

/** 답 대기 추천 (사이드바 개수·"발견"·그래프의 확인 전 연결). 순서는 목록 그대로 */
export function waitingRecommendations(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
): OpenRecommendation[] {
  return list.filter((r) => waiting(r, answers))
}

/** 노트 id → 그 노트가 근거인 답 대기 추천 수 (사이드바 노트 줄, design.md 발견) */
export function waitingCountsByNote(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const r of list) {
    if (!waiting(r, answers)) continue
    for (const noteId of new Set([r.evidenceA.noteId, r.evidenceB.noteId]))
      counts.set(noteId, (counts.get(noteId) ?? 0) + 1)
  }
  return counts
}

/** 같은 두 노트의 답 대기 추천 묶음. 대표는 그 가운데 가장 새 것(첫 항목)이다 (#110) */
export interface NotePairGroup {
  key: string
  items: OpenRecommendation[]
  /** 같은 두 노트에서 이미 최종 답을 받은 추천 수 (BE answeredSameNotes) */
  answered: number
}

/** "발견" 목록의 한 묶음: 주제 쌍과 그 쌍의 답 대기 추천 */
export interface DiscoveryGroup {
  /** 두 주제 id를 정렬해 이은 값 (그래프 v2의 선 id와 같다: bridgeLinkId) */
  id: string
  /** "운영체제 – 데이터베이스" 또는 "운영체제 안" */
  title: string
  /** 같은 주제 안의 연결인지 */
  internal: boolean
  /** 묶음 머리의 주제 (과목 안이면 하나, 과목 사이면 둘. 미분류는 뒤) */
  topics: { id: string; name: string }[]
  items: OpenRecommendation[]
  /** items를 같은 두 노트로 다시 묶은 것. 화면은 대표 하나와 "비슷한 연결 n"으로 접는다 */
  pairs: NotePairGroup[]
}

/** 두 주제 id로 만든 쌍 id. 순서와 관계없이 같다 */
export function topicPairId(a: string, b: string): string {
  return a <= b ? `${a}~${b}` : `${b}~${a}`
}

/**
 * 답 대기 추천을 근거 노트의 최상위 주제 쌍으로 묶는다 ("발견", design.md).
 * 묶음은 추천이 많은 순, 같으면 가장 새 추천이 나중에 나온 순이다. 묶음 안은 새로 나온 순이다.
 */
export function discoveryGroups(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
): DiscoveryGroup[] {
  const groups = new Map<string, DiscoveryGroup>()
  for (const r of waitingRecommendations(list, answers)) {
    const id = topicPairId(r.topicA.id, r.topicB.id)
    let group = groups.get(id)
    if (!group) {
      const internal = r.topicA.id === r.topicB.id
      // 미분류는 뒤에 둔다
      const [first, second] =
        r.topicA.id === UNASSIGNED_ID ? [r.topicB, r.topicA] : [r.topicA, r.topicB]
      group = {
        id,
        title: internal ? `${first.name} 안` : `${first.name} – ${second.name}`,
        internal,
        topics: (internal ? [first] : [first, second]).map((t) => ({ id: t.id, name: t.name })),
        items: [],
        pairs: [],
      }
      groups.set(id, group)
    }
    group.items.push(r)
  }
  for (const g of groups.values())
    g.pairs = groupByNotePair(g.items).map((items) => ({
      key: notePairKey(items[0]),
      items,
      answered: Math.max(...items.map((r) => r.answeredSameNotes)),
    }))
  const newest = (g: DiscoveryGroup) => g.items[0]?.createdAt ?? ''
  return [...groups.values()].sort(
    (x, y) =>
      y.items.length - x.items.length ||
      newest(y).localeCompare(newest(x)) ||
      x.id.localeCompare(y.id),
  )
}

/**
 * "찾은 연결" 묶음 (design.md 찾은 연결, FE #179): "발견"과 같은 주제 쌍 묶음이지만 순서는 최근 순이다.
 * 묶음 안은 새로 나온 순, 묶음은 가장 새 연결이 든 묶음부터다.
 */
export function connectionGroups(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
): DiscoveryGroup[] {
  const newest = (g: DiscoveryGroup) => g.items[0]?.createdAt ?? ''
  return discoveryGroups(recentConnections(list, answers), answers).sort(
    (x, y) => newest(y).localeCompare(newest(x)) || x.id.localeCompare(y.id),
  )
}

/**
 * "발견"의 두 구역 (주제색·라벨 설계서 8장): 과목을 넘는 연결을 위에, 과목 안의 연결을 아래에 둔다.
 * 각 구역 안은 받은 묶음 순서 그대로다 (발견은 많은 순, 찾은 연결은 최근 순).
 */
export function discoverySections(groups: readonly DiscoveryGroup[]): {
  cross: DiscoveryGroup[]
  internal: DiscoveryGroup[]
} {
  return {
    cross: groups.filter((g) => !g.internal),
    internal: groups.filter((g) => g.internal),
  }
}

/** 묶음 머리를 화면 낭독기가 읽는 문장: "컴파일러와 컴퓨터구조의 연결 1개", "알고리즘 안의 연결 3개" */
export function discoveryGroupLabel(group: DiscoveryGroup): string {
  const [a, b] = group.topics
  const what = b ? `${a.name}${josaWa(a.name)} ${b.name}의 연결` : `${a.name} 안의 연결`
  return `${what} ${group.items.length}개`
}

/**
 * 그래프 v2 패널의 답 대기 카드: 고른 주제 쌍(link) 또는 주제(topic)에 닿은 추천.
 * 고른 주제가 근거 A 쪽이 되게 돌린다. 비슷한 개념 카드는 대응 항목과 제목 경로의 A·B도 함께 돌린다. 순서는 목록 그대로다.
 * linkHit을 주면 선(link)에 닿았는지를 그것으로 가린다 (노트 단계에서 선이 노트 쌍일 때). 없으면 주제 쌍 id로 가린다.
 */
export function waitingForSelection(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
  selection: { kind: 'topic' | 'link'; id: string },
  linkHit?: (recommendation: OpenRecommendation) => boolean,
): OpenRecommendation[] {
  const out: OpenRecommendation[] = []
  for (const r of waitingRecommendations(list, answers)) {
    const pair = topicPairId(r.topicA.id, r.topicB.id)
    const hit =
      selection.kind === 'link'
        ? linkHit
          ? linkHit(r)
          : pair === selection.id
        : r.topicA.id === selection.id || r.topicB.id === selection.id
    if (!hit) continue
    const flip = selection.kind === 'topic' && r.topicA.id !== selection.id
    out.push(
      flip
        ? {
            ...r,
            evidenceA: r.evidenceB,
            evidenceB: r.evidenceA,
            topicA: r.topicB,
            topicB: r.topicA,
            ...(r.analogy && { analogy: swapAnalogy(r.analogy) }),
          }
        : r,
    )
  }
  return out
}

/**
 * 주제 key(주제 id, 미분류는 'none') → 그 주제와 하위 주제의 노트가 근거인 답 대기 추천 수.
 * 접힌 주제 줄의 합계에 쓴다. 한 추천의 두 근거가 같은 주제(또는 같은 위 주제) 아래에 있어도 한 번만 센다.
 * noteTopic은 노트 id → 주제 id(미분류 null), parentOf는 주제 id → 부모 주제 id(최상위 null)다.
 */
export function waitingCountsByTopic(
  list: readonly OpenRecommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
  noteTopic: ReadonlyMap<string, string | null>,
  parentOf: ReadonlyMap<string, string | null>,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const r of list) {
    if (!waiting(r, answers)) continue
    const keys = new Set<string>()
    for (const noteId of [r.evidenceA.noteId, r.evidenceB.noteId]) {
      if (!noteTopic.has(noteId)) continue
      const topicId = noteTopic.get(noteId) ?? null
      if (topicId === null) {
        keys.add(UNASSIGNED_ID)
        continue
      }
      // 위 주제로 올라가며 센다. 계층이 끊겼거나 돌면 멈춘다
      const seen = new Set<string>()
      for (
        let at: string | null = topicId;
        at !== null && !seen.has(at);
        at = parentOf.get(at) ?? null
      ) {
        seen.add(at)
        keys.add(at)
      }
    }
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

/**
 * 묶음 면에 색을 줄 주제 (묶음 id → 주제 id). 화면에 보이는 순서(과목을 넘는 연결, 과목 안의 연결)로 정한다.
 * - focusTopicId가 있으면(주제 화면) 그 주제가 아닌 쪽, 곧 이어지는 과목이다. 과목 안의 연결은 그 주제 그대로다
 * - 없으면("발견"·"찾은 연결") 앞 주제다. 위나 아래 묶음과 앞 주제가 같으면 뒤 주제로 구별한다
 * - 그렇게 고른 색이 바로 위 묶음과 같아지면 반대쪽 주제를 쓴다 (같은 색 면이 붙지 않게)
 */
export function groupTintTopics(
  groups: readonly DiscoveryGroup[],
  focusTopicId?: string,
): Map<string, string> {
  const { cross, internal } = discoverySections(groups)
  const ordered = [...cross, ...internal]
  const tints = new Map<string, string>()
  let previous: string | undefined
  ordered.forEach((group, i) => {
    const [a, b] = group.topics
    let pick = a.id
    if (b && focusTopicId !== undefined) {
      pick = a.id === focusTopicId ? b.id : a.id
    } else if (b) {
      const sharesFirst =
        ordered[i - 1]?.topics[0].id === a.id || ordered[i + 1]?.topics[0].id === a.id
      pick = sharesFirst ? b.id : a.id
      if (pick === previous) pick = pick === a.id ? b.id : a.id
    }
    tints.set(group.id, pick)
    previous = pick
  })
  return tints
}
