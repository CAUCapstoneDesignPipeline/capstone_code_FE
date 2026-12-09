import type {
  Recommendation,
  RecommendationAnalogy,
  RecommendationJob,
  RecommendationKind,
  RecommendationLink,
} from '../api'

/**
 * 일반 결과는 게시됐고 비슷한 개념 추천은 아직 도는 중인 작업 (docs #69, RecommendationJob.analogyStatus).
 * 필드가 없거나 completed면 아니다. 작업이 진행 중이면 서버가 필드를 주지 않으므로 status도 함께 본다.
 */
export function isAnalogyPending(
  job: Pick<RecommendationJob, 'status' | 'analogyStatus'> | null | undefined,
) {
  return job?.status === 'completed' && job.analogyStatus === 'pending'
}

/**
 * 일반 결과는 게시됐고 연결형 카드는 아직 도는 중인 작업 (docs #92, RecommendationJob.linkStatus). 규칙은 isAnalogyPending과 같다.
 * 화면에 따로 대기 표시를 두지 않고, 조회만 이어 가다 끝나면 목록을 다시 받는다
 */
export function isLinkPending(
  job: Pick<RecommendationJob, 'status' | 'linkStatus'> | null | undefined,
) {
  return job?.status === 'completed' && job.linkStatus === 'pending'
}

/** 비슷한 개념 추천 대기 표시를 이어 갈지 정하는 상태 (nextAnalogyWait) */
export interface AnalogyWait {
  noteId: string | null
  /** 직전 렌더에서 대기 중이었다 */
  pending: boolean
  /** 대기가 끝난 직후, 추천 목록을 다시 받는 동안 대기 표시를 유지한다 */
  holding: boolean
}

export const INITIAL_ANALOGY_WAIT: AnalogyWait = { noteId: null, pending: false, holding: false }

/**
 * 대기가 끝나는 순간(pending → completed·필드 없음)에는 새 카드를 담은 목록을 아직 받는 중이다. 그 전에 "추천 없음"이 보이지 않도록
 * 직전에 대기 중이었다면 목록을 받는 동안(fetching) 대기 표시를 유지한다. 대기한 적이 없으면 목록을 받아도 아무것도 바꾸지 않는다.
 * 노트가 바뀌면 처음부터 센다.
 */
export function nextAnalogyWait(
  prev: AnalogyWait,
  noteId: string | null,
  pending: boolean,
  fetching: boolean,
): AnalogyWait {
  const ended = prev.noteId === noteId && prev.pending && !pending
  const kept = prev.noteId === noteId && !pending && prev.holding
  const holding = (ended || kept) && fetching
  return { noteId, pending, holding }
}

/** 추천 카드의 답 (Figma W3-02 버튼 3개, POST /recommendations/{id}/feedback의 action) */
export type RecommendationAnswer = 'understood' | 'known' | 'confused'

/**
 * 추천을 읽고 고르는 답 (Figma W3-22a Recommend/Actions). 버튼 세 개다 (#106).
 * 카드를 노트에 끌어다 놓아도(또는 키보드로 넣어도) 이해함으로 함께 기록된다 (Issue #43).
 * 노트 패널, 그래프 v2 패널, "발견"에서 연 카드가 같은 버튼을 쓴다.
 */
export const ANSWER_BUTTONS: readonly {
  id: RecommendationAnswer
  label: string
}[] = [
  { id: 'understood', label: '이해함' },
  { id: 'known', label: '알고 있던 내용' },
  { id: 'confused', label: '이해가 안 됨' },
]

/**
 * 패널에 남는 추천 (W3-10·11). '이해함'·'알고 있던 내용'으로 답하면 빠지고 다음 카드로 넘어간다.
 * '이해가 안 됨'은 챗봇으로 넘어갈 뿐 답이 끝난 것이 아니라 남긴다. 순서는 받은 목록 그대로다.
 */
export function remainingRecommendations(
  list: readonly Recommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
): Recommendation[] {
  return list.filter((r) => {
    const a = answers[r.id]
    return a === undefined || a === 'confused'
  })
}

/** '이해함'·'알고 있던 내용'으로 답한 카드. 목록에 다시 넣지 않는다 ('이해가 안 됨'은 남는다) */
function isDone(answer: RecommendationAnswer | undefined): boolean {
  return answer !== undefined && answer !== 'confused'
}

/** 패널에 한 번에 보이는 묶음 수 (11/04 회의, #110). 나머지는 대기 목록에서 차례를 기다린다 */
export const MAX_VISIBLE_RECOMMENDATIONS = 5

/** 비슷한 개념 추천은 새 결론 추천과 따로 3묶음까지 보인다 (docs api/rules.md "카드 상한과 기존 필드") */
export const MAX_VISIBLE_ANALOGIES = 3

/** 연결형 카드도 따로 3묶음까지 보인다 (docs api/rules.md "연결형 카드"의 "한도": 노트당 3장) */
export const MAX_VISIBLE_LINKS = 3

/** 종류를 가릴 때 읽는 카드의 부분 */
type KindFields = Pick<Recommendation, 'kind' | 'analogy'>

/**
 * 카드의 종류 (docs api/rules.md "비슷한 개념 추천"·"연결형 카드"). kind가 없으면 새 결론 추천이다.
 * kind가 analogy여도 대응 내용(analogy)이 없으면 그릴 것이 없으므로 새 결론 추천 카드로 그린다.
 * 연결형 카드는 새 결론 추천과 같은 필드로 그릴 수 있어 link가 빠져도 연결형 카드로 센다 (경고만 없다)
 */
export function recommendationKind(r: KindFields): RecommendationKind {
  if (r.kind === 'link') return 'link'
  return r.kind === 'analogy' && r.analogy ? 'analogy' : 'conclusion'
}

/** 연결형 카드의 확인 결과. 연결형 카드가 아니거나 link가 빠졌으면 null */
export function linkOf(
  r: KindFields & { link?: RecommendationLink | undefined },
): RecommendationLink | null {
  return recommendationKind(r) === 'link' ? (r.link ?? null) : null
}

/** 비슷한 개념 카드의 대응 내용. 새 결론 추천이면 null */
export function analogyOf(r: KindFields): RecommendationAnalogy | null {
  return recommendationKind(r) === 'analogy' ? (r.analogy ?? null) : null
}

/**
 * 새 결론 추천을 앞에 둔다 (순서는 종류 안에서 그대로). 패널이 처음 여는 구역은 새 결론 추천이다.
 * 그 뒤는 추천 작업 조회와 같은 순서로 비슷한 개념, 연결형 카드다. 다른 종류가 없으면 받은 목록 그대로다
 */
export function conclusionsFirst<T extends KindFields>(cards: readonly T[]): T[] {
  return [
    ...cards.filter((r) => recommendationKind(r) === 'conclusion'),
    ...cards.filter((r) => recommendationKind(r) === 'analogy'),
    ...cards.filter((r) => recommendationKind(r) === 'link'),
  ]
}

/**
 * 카드의 묶음 key: 두 근거 노트 (순서 없이). 같은 두 노트의 추천은 패널·"발견"에서 한 묶음으로 접힌다 (#110).
 * 같은 두 노트라도 비슷한 개념 추천과 연결형 카드는 새 결론 추천과 다른 추천이라 종류마다 따로 묶는다.
 * 근거가 없는 카드(테스트용 등)는 카드마다 따로 묶는다
 */
export function notePairKey(
  r: Pick<Recommendation, 'id' | 'evidenceA' | 'evidenceB'> & Partial<KindFields>,
): string {
  const a = r.evidenceA?.noteId
  const b = r.evidenceB?.noteId
  if (!a || !b) return `card:${r.id}`
  const pair = a <= b ? `${a}|${b}` : `${b}|${a}`
  const kind = recommendationKind(r)
  return kind === 'conclusion' ? pair : `${kind}:${pair}`
}

/** 카드를 묶음으로 나눈다. 묶음은 처음 나온 순서, 묶음 안은 받은 순서다 */
export function groupByNotePair<
  T extends Pick<Recommendation, 'id' | 'evidenceA' | 'evidenceB'> & Partial<KindFields>,
>(cards: readonly T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const r of cards) {
    const key = notePairKey(r)
    const group = groups.get(key)
    if (group) group.push(r)
    else groups.set(key, [r])
  }
  return [...groups.values()]
}

/**
 * 쌓인 카드를 보이는 카드와 대기 카드로 나눈다 (W3-09, 11/04 회의).
 * 답한 카드를 뺀 뒤 같은 두 노트의 카드를 한 묶음으로 세어, 앞 limit묶음(기본 5)의 카드가 보이고 나머지는 대기한다 (#110).
 * limit은 서버가 준 노트별 카드 장수다 (noteCardLimitOf, docs #63). 주지 않으면 지금처럼 5다.
 * 비슷한 개념 추천과 연결형 카드는 종류마다 따로 세어 앞 3묶음이 보인다. 새 결론 추천의 5묶음은 줄지 않는다.
 * 한 노트 쌍이 패널을 다 차지하지 않는다. 답해서 묶음이 비면 대기 묶음이 차례로 끝에 붙는다.
 * 답을 보내지 못해 답이 되돌려지면 그 카드는 원래 자리로 돌아온다.
 */
export function splitRecommendations(
  cards: readonly Recommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
  limit: number = MAX_VISIBLE_RECOMMENDATIONS,
): { visible: Recommendation[]; waiting: Recommendation[] } {
  const remaining = remainingRecommendations(cards, answers)
  const groups = groupByNotePair(remaining)
  const ofKind = (kind: RecommendationKind, max: number) =>
    groups.filter((g) => recommendationKind(g[0]) === kind).slice(0, max)
  const shown = new Set(
    [
      ...ofKind('conclusion', limit),
      ...ofKind('analogy', MAX_VISIBLE_ANALOGIES),
      ...ofKind('link', MAX_VISIBLE_LINKS),
    ].map((g) => notePairKey(g[0])),
  )
  return {
    visible: remaining.filter((r) => shown.has(notePairKey(r))),
    waiting: remaining.filter((r) => !shown.has(notePairKey(r))),
  }
}

/**
 * 보이는 카드 중 보고 있는 카드의 자리 (W3-09·10).
 * 보고 있는 카드가 대기 카드에 있으면(마지막 카드에 답해 대기 카드로 넘어갔는데 전송이 실패해 답한 카드가 돌아온 경우)
 * 그 카드와 같은 종류(구역)의 보이는 카드 중 마지막, 곧 제자리로 돌아온 카드를 본다.
 * 같은 종류의 보이는 카드가 없으면 보이는 카드의 마지막. 어디에도 없으면 첫 카드(0).
 */
export function viewingIndex(
  visible: readonly Recommendation[],
  waiting: readonly Recommendation[],
  currentId: string | null,
): number {
  const i = currentId === null ? -1 : visible.findIndex((r) => r.id === currentId)
  if (i >= 0) return i
  const pushed = currentId === null ? undefined : waiting.find((r) => r.id === currentId)
  if (!pushed) return 0
  const kind = recommendationKind(pushed)
  const last = visible.findLastIndex((r) => recommendationKind(r) === kind)
  return last >= 0 ? last : visible.length - 1
}

/**
 * 쌓인 카드와 같은 id로 새로 온 추천을 맞춘다 (11/04 회의). 새로 오는 카드는 모두 답할 수 있다 (근거가 살아 있다).
 * - revision이 더 크다: 결론이나 근거가 바뀌었다. 내용을 바꾸고 알린다 (refreshed).
 * - 그 밖에는 내용만 새 것으로 바꾼다 (근거 offset·제목이 지금 노트를 따른다).
 */
function reconcile(
  old: Recommendation,
  next: Recommendation | undefined,
): { card: Recommendation; refreshed: boolean } {
  if (!next) return { card: old, refreshed: false }
  return { card: next, refreshed: next.revision > old.revision }
}

/**
 * 답할 수 있는 추천 목록이 새로 왔을 때 쌓인 카드와 합친다 (11/04 회의).
 * - 앞부분 고정: 보고 있는 카드와 그 앞(이미 넘겨 본 카드)은 자리와 순서를 그대로 둔다.
 *   같은 id가 새 목록에 있으면 내용(결론·근거 등)만 새 것으로 바꾼다. 새 목록은 이 노트의 답할 수 있는 추천 전부라,
 *   없으면(근거를 잃어 거뒀거나 다른 곳에서 답함) 고정 구간이어도 뺀다. 보고 있던 카드가 빠지면 그 자리의 다음 카드를 본다.
 *   보고 있는 카드는 currentId로 viewingIndex처럼 정한다 (정하지 않았으면 첫 카드).
 * - 뒤쪽: 나머지는 새 목록의 순서대로 다시 채운다. 답이 확정된 카드('이해가 안 됨' 제외)는 넣지 않는다.
 *   그래서 새 목록에 없는 뒤쪽 카드(근거를 잃어 거둔 추천 등)는 빠진다. 같은 추천은 같은 id로 오므로 id로 중복을 거른다.
 * - 같은 id의 카드는 revision 규칙(reconcile)으로 맞춘다. 고정된 카드도 같다. 자리는 바꾸지 않는다.
 * - 전송 중인 답(sending)의 카드는 확정되지 않았으므로 원래 자리에 남긴다 (화면에서는 답으로 숨긴다).
 *   고정 구간 안에 있으면 그 자리에, 보고 있는 카드 뒤에 있었으면 바로 뒤에 둔다. 전송이 실패해 답이 되돌려지면
 *   그 자리에 다시 보이고("카드를 다시 넣었습니다"), 성공하면 removeRecommendation으로 뺀다.
 * cards는 쌓인 카드 전체(보이는 카드 + 대기 카드)다. 결과에서 보이는 카드는 splitRecommendations로 나눈다.
 * limit은 splitRecommendations와 같은 노트별 묶음 수다 (기본 5).
 * 돌려주는 값:
 * - currentId: 합친 뒤 보고 있는 카드 (카드가 없으면 null)
 * - added: 이전 목록(대기 포함)에 없던 id 수 ("새 추천 N개")
 * - offered: 이번에 다룬 추천 수 (답이 확정돼 넣지 않은 카드 포함). 0보다 크면 카드가 다 빠졌을 때 "모두 확인함"(W3-11)이다
 * - refreshed: 새 revision으로 내용을 바꾼 카드 수 ("내용이 갱신되었습니다")
 */
export function mergeRecommendations(
  cards: readonly Recommendation[],
  currentId: string | null,
  incoming: readonly Recommendation[],
  answers: Readonly<Record<string, RecommendationAnswer>>,
  sending: ReadonlySet<string> = new Set(),
  limit: number = MAX_VISIBLE_RECOMMENDATIONS,
): {
  cards: Recommendation[]
  currentId: string | null
  added: number
  offered: number
  refreshed: number
} {
  const confirmed = (id: string) => isDone(answers[id]) && !sending.has(id)
  const fresh = new Map(incoming.map((r) => [r.id, r]))
  const old = new Map(cards.map((r) => [r.id, r]))
  let refreshed = 0
  const { visible, waiting } = splitRecommendations(cards, answers, limit)
  const viewing = visible[viewingIndex(visible, waiting, currentId)]?.id ?? null
  // 고정 구간은 쌓인 카드에서 보고 있는 카드까지 (숨긴 전송 중 카드 포함)
  const end = viewing === null ? 0 : cards.findIndex((r) => r.id === viewing) + 1

  const out: Recommendation[] = []
  const ids = new Set<string>()
  const push = (r: Recommendation) => {
    if (ids.has(r.id)) return
    const mine = old.get(r.id)
    ids.add(r.id)
    if (!mine) return void out.push(r)
    const next = reconcile(mine, fresh.get(r.id))
    if (next.refreshed) refreshed++
    out.push(next.card)
  }
  const listed = (id: string) => fresh.has(id) || sending.has(id)
  for (const r of cards.slice(0, end)) if (!confirmed(r.id) && listed(r.id)) push(r)
  // 보고 있던 카드가 빠졌으면 고정 구간 바로 뒤, 곧 그 자리에 오는 카드를 본다
  const kept = out.length
  for (const r of cards.slice(end)) if (sending.has(r.id)) push(r)
  for (const r of incoming) if (!confirmed(r.id)) push(r)
  const stillViewing = viewing !== null && ids.has(viewing) ? viewing : null
  return {
    cards: out,
    currentId: stillViewing ?? (viewing !== null ? out[kept]?.id : undefined) ?? out[0]?.id ?? null,
    added: out.filter((r) => !old.has(r.id)).length,
    offered: new Set([...ids, ...fresh.keys()]).size,
    refreshed,
  }
}

/** 답 전송이 성공해 확정된 카드를 쌓인 카드에서 뺀다 */
export function removeRecommendation(
  cards: readonly Recommendation[],
  id: string,
): Recommendation[] {
  return cards.filter((r) => r.id !== id)
}

/** 새 카드가 들어왔을 때 알림 (11/04 회의) */
export function newRecommendationsToast(count: number): string {
  return `새 추천 ${count}개`
}

/** 새 revision으로 카드 내용이 바뀌었을 때 알림 (11/04 회의) */
export const REFRESHED_TOAST = '내용이 갱신되었습니다'

/**
 * 합친 뒤 알림. 알림은 한 번에 하나만 보이므로 새 추천과 내용 갱신을 한 문장으로 합친다. 알릴 것이 없으면 null
 */
export function mergeToast(added: number, refreshed: number): string | null {
  const parts = [
    ...(added > 0 ? [newRecommendationsToast(added)] : []),
    ...(refreshed > 0 ? [REFRESHED_TOAST] : []),
  ]
  return parts.length > 0 ? parts.join(' · ') : null
}

/** 답이 409 REVIEW_CONFLICT일 때: 다른 창 등에서 이미 최종 답을 남긴 추천이라 카드를 뺀다 */
export const ALREADY_ANSWERED_TOAST = '이미 답한 추천입니다.'

/** 답이 409 RECOMMENDATION_STALE로 막혔을 때: 그 사이 근거 문장이 본문에서 사라져 카드를 거둔다 */
export const STALE_ANSWER_TOAST = '근거 문장이 노트에서 사라져 이 추천을 거뒀습니다.'

/** 그래프 v2 패널에서 '이해가 안 됨'으로 답했을 때. 그래프에는 챗봇이 없어 알림으로 남긴다 */
export const CONFUSED_RECORDED_TOAST =
  "'이해가 안 됨'으로 남겼습니다. 근거 노트를 열면 챗봇으로 풀어 볼 수 있습니다."

/** 답한 뒤 알림 (W3-10·11). '이해가 안 됨'은 챗봇으로 넘어가 알리지 않는다 */
export const ANSWER_TOAST: Partial<Record<RecommendationAnswer, string>> = {
  understood: "'이해함'으로 남겼습니다. 지식 그래프에 반영합니다.",
  known: "'알고 있던 내용'으로 남겼습니다.",
}

/** 보고 있는 카드의 자리. 카드를 id로 기억해, 앞의 카드가 빠지거나 되돌아와도 같은 카드를 보인다. 없으면 0 */
export function currentIndex(list: readonly Recommendation[], currentId: string | null): number {
  const i = currentId === null ? -1 : list.findIndex((r) => r.id === currentId)
  return i < 0 ? 0 : i
}

/**
 * 보고 있는 카드에 답해 카드가 빠지면 볼 카드 (W3-10): 같은 두 노트의 카드가 남았으면 그 카드, 아니면 같은 자리에 오는
 * 다음 카드, 마지막이었으면 앞 카드. 다음·앞 카드는 같은 종류(구역)에서 먼저 찾고, 그 구역이 비면 다른 구역의 카드로 간다.
 * list에 대기 카드까지 넘기면, 보이는 카드의 마지막에 답했을 때 그 자리에 붙는 대기 카드를 본다.
 */
export function cardAfterAnswer(
  list: readonly Recommendation[],
  answeredId: string,
): string | null {
  const i = list.findIndex((r) => r.id === answeredId)
  if (i < 0) return null
  // 같은 두 노트의 카드가 남아 있으면 그 묶음에 머문다 (#110). 덱에서 떨어져 있어도("발견"에서 앞세운 카드) 그 카드로 간다
  const key = notePairKey(list[i])
  const sibling = list.find((r, j) => j !== i && notePairKey(r) === key)
  if (sibling) return sibling.id
  const kind = recommendationKind(list[i])
  const section = list.filter((r, j) => j === i || recommendationKind(r) === kind)
  const k = section.indexOf(list[i])
  const near = section[k + 1] ?? section[k - 1]
  if (near) return near.id
  return (list[i + 1] ?? list[i - 1])?.id ?? null
}

/** 카드를 빼고 다음 카드로 넘길 때 필요한 덱의 부분 */
interface DeckView {
  cards: readonly Recommendation[]
  currentId: string | null
}

/**
 * 카드 id에 답할 때 볼 카드 (W3-10, 11/04: 응답 후 다음 카드로). 부르는 순간의 덱으로 정한다.
 * 그 카드를 보고 있지 않았으면(그 사이 다른 카드로 넘겼으면) 보던 카드를 그대로 본다.
 * 보고 있었으면 남은 카드(답이 확정된 카드는 뺀다) 중 같은 자리의 다음 카드, 마지막이면 앞 카드.
 */
export function viewAfterAnswer(
  deck: DeckView,
  id: string,
  answers: Readonly<Record<string, RecommendationAnswer>>,
): string | null {
  if (deck.currentId !== null && deck.currentId !== id) return deck.currentId
  const remaining = deck.cards.filter((r) => r.id === id || !isDone(answers[r.id]))
  return cardAfterAnswer(remaining, id)
}

/**
 * 답이 확정된(또는 409로 닫는) 카드를 덱에서 빼고, 그 카드를 보고 있었으면 다음 카드로 넘긴다.
 * 답 버튼과 노트에 끌어다 놓기가 함께 쓴다. 부르는 순간의 덱으로 정한다(setQueryData의 updater 안에서 부른다).
 */
export function closeCard<D extends DeckView>(
  deck: D,
  id: string,
  answers: Readonly<Record<string, RecommendationAnswer>>,
): D {
  return {
    ...deck,
    cards: removeRecommendation(deck.cards, id),
    currentId: viewAfterAnswer(deck, id, answers),
  }
}

/**
 * 카드 하나를 맨 앞에 두고 그 카드를 본다 ("발견"에서 고른 추천을 패널에 보일 때, #107).
 * 이미 쌓여 있으면 자리만 옮기고, 없으면 넣는다. 맨 앞이라 보이는 5장 안에 들고, 뒤에 합쳐도 자리가 고정된다.
 */
export function focusCard<D extends DeckView>(deck: D, card: Recommendation): D {
  return {
    ...deck,
    cards: [card, ...deck.cards.filter((r) => r.id !== card.id)],
    currentId: card.id,
  }
}

/** 답을 보내지 못했을 때 (빠졌던 카드는 원래 자리로 돌아온다) */
export const ANSWER_FAILED_TOAST = '답을 보내지 못했습니다. 카드를 다시 넣었습니다.'
/** '이해가 안 됨'을 보내지 못했을 때. 카드가 빠지지 않았고 챗봇은 그대로 연다 */
export const CONFUSED_FAILED_TOAST = '답을 보내지 못했습니다.'

// --- 카드를 노트에 끌어다 놓기 (Issue #43, Figma W3-22a~c) ---
// Figma에 있는 문구: DRAG_HINT, INSERTED_TOAST. 나머지는 Figma에 없어 기존 말투("…하지 못했습니다")를 따랐다.

/** W3-22a Recommend/DragHint */
export const DRAG_HINT = '카드를 노트로 끌어 놓으면 이해함으로 기록'

/** W3-22c: 노트에 넣고 저장한 뒤 '이해함'까지 남겼을 때 */
export const INSERTED_TOAST = '노트에 넣고 이해함으로 기록했어요'

/** 저장이 멈춰 있어(제목 문제·충돌·삭제·로그인 만료) 노트에 넣지 않았을 때 */
export const INSERT_BLOCKED_TOAST = '노트 저장이 멈춰 있어 카드를 넣지 않았습니다.'

/** 노트에 넣었지만 저장하지 못해 '이해함'을 보내지 않았을 때 (충돌이면 편집기에 충돌 안내가 함께 뜬다) */
export const INSERT_SAVE_FAILED_TOAST = "노트를 저장하지 못해 '이해함'으로 남기지 않았습니다."

/** 노트에는 넣었지만 '이해함'이 409 RECOMMENDATION_STALE로 막혀 카드를 닫을 때 */
export const INSERTED_STALE_TOAST =
  "노트에는 넣었지만 근거 문장이 사라진 추천이라 '이해함'으로 남기지 못했습니다."

/** 노트에는 넣었지만 '이해함'을 끝내 보내지 못했을 때 카드 위에 보인다 */
export const UNRECORDED_NOTICE = {
  title: "노트에는 넣었지만 '이해함'은 기록하지 못했습니다",
  description: '다시 시도하면 노트에 다시 넣지 않고 답만 보냅니다.',
}

/** 노트에 넣었지만 저장하지 못했을 때 카드 위에 보인다. 다시 시도는 저장을 확인한 뒤에 '이해함'을 보낸다 */
export const UNSAVED_NOTICE = {
  title: '노트에는 넣었지만 아직 저장되지 않았어요',
  description: "다시 시도하면 노트를 저장한 뒤 '이해함'을 보냅니다. 노트에 다시 넣지는 않습니다.",
}

/** 다시 시도할 때 넣은 노트가 열려 있지 않으면 저장을 확인할 수 없다 */
export const OPEN_INSERTED_NOTE_TOAST = '카드를 넣은 노트를 연 뒤 다시 시도하세요.'

/** 다시 보내기 간격 (Issue #43: 같은 요청을 다시 보낸다. 같은 답은 BE가 204로 받는다) */
export const INSERT_ANSWER_RETRY_MS = [1000, 2000] as const

/** 키보드로 넣을 자리를 고를 때 알리는 문장 */
export function insertPlaceMessage(index: number, count: number, before: string | null): string {
  const where =
    before === null ? '맨 앞' : `'${before.length > 30 ? `${before.slice(0, 30)}…` : before}' 다음`
  return `넣을 자리 ${index + 1}/${count}: ${where}`
}

/** 키보드 사용법 (끌기 손잡이의 설명) */
export const DRAG_KEYBOARD_HELP =
  'Space나 Enter로 카드를 집고, 위·아래 화살표로 넣을 자리를 고른 뒤 Enter로 넣습니다. Esc로 취소합니다.'

/** 카드는 그 추천 패널의 노트에만 넣는다. 다른 노트가 열려 있을 때 카드의 툴팁 */
/** 열린 노트가 읽기 전용(폴더에서 읽어 온 노트)이라 카드를 넣을 수 없을 때. 답은 버튼으로 한다 */
export const READ_ONLY_INSERT_MESSAGE =
  '폴더에서 읽어 온 노트에는 카드를 넣을 수 없습니다. 아래 버튼으로 답해 주세요.'

export function insertOnlyIntoMessage(noteTitle: string): string {
  return noteTitle
    ? `이 추천은 '${noteTitle}' 노트에만 넣을 수 있습니다.`
    : '이 추천은 추천을 받은 노트에만 넣을 수 있습니다.'
}
