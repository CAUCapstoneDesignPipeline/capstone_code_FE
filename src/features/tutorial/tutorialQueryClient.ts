// 예시 작업 공간 전용 QueryClient. 전역 queryClient를 쓰지 않는다.
// 모든 조회를 queryKey별로 튜토리얼 상태에서 풀어 네트워크로 나가지 않고, 다시 받지도 않는다.
// 훅을 거치는 쓰기(useMutation)는 서버로 보내지 않고 끝나지 않은 채로 둔다 (아무 일도 일어나지 않는다).
// 넣기·답·챗봇·추천 요청처럼 훅을 거치지 않는 쓰기는 tutorialTransport가 맡는다.
import {
  QueryClient,
  type DefaultError,
  type DefaultedQueryObserverOptions,
  type MutationOptions,
  type QueryKey,
  type QueryObserverOptions,
} from '@tanstack/react-query'
import { ApiError } from '../../api'
import { keys, type RecommendationDeck } from '../../data/queries'
import { cardsForNote, panelCardLimit } from '../../lib/openRecommendations'
import { mergeRecommendations } from '../../lib/recommendations'
import {
  bridgeGraph,
  noteSummaries,
  openRecommendations,
  topicList,
  TUTORIAL_CAPABILITIES,
  TUTORIAL_FEATURES,
  TUTORIAL_START_NOTE_ID,
  type TutorialState,
} from './tutorialData'

/** 메모리에서만 쓰는 조회 (화면의 카드 묶음·답 기록). 원래 queryFn을 그대로 쓴다 */
const LOCAL_KEYS: ReadonlySet<unknown> = new Set([
  'recommendationDeck',
  'recommendationAnswers',
  'recommendationSending',
  'galaxyPath',
])

const notFound = () => new ApiError('NOT_FOUND', '예시 작업 공간에 없는 내용입니다.', 404)

/** 튜토리얼 상태에서 조회 하나를 푼다. 모르는 조회는 NOT_FOUND */
export function resolveTutorialQuery(state: TutorialState, queryKey: QueryKey): unknown {
  const [head, a, b] = queryKey
  switch (head) {
    case 'capabilities':
      return { ...TUTORIAL_CAPABILITIES }
    case 'features':
      return { ...TUTORIAL_FEATURES }
    case 'topics':
      return topicList(state)
    case 'notes':
      if (a === 'in') return noteSummaries(state, { topicId: b === 'none' ? null : String(b) })
      if (a === 'all') return noteSummaries(state)
      if (a === 'search') return noteSummaries(state, { q: String(b) })
      break
    case 'note': {
      const note = typeof a === 'string' ? state.notes.get(a) : undefined
      if (note) return { ...note }
      break
    }
    case 'noteAnalysis':
    case 'recommendationJob':
      return null
    case 'openRecommendations':
      return openRecommendations(state)
    case 'bridges':
      return bridgeGraph(state)
    case 'reminders':
      return { noteVersion: null, items: [] }
    case 'noteLinks':
      return []
  }
  throw notFound()
}

/** 조회를 튜토리얼 상태에서 풀고, 훅을 거치는 쓰기는 보내지 않는 QueryClient */
export class TutorialQueryClient extends QueryClient {
  readonly state: TutorialState

  constructor(state: TutorialState) {
    super({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    this.state = state
  }

  override defaultQueryOptions<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options:
      | QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>
      | DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  ): DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey> {
    const defaulted = super.defaultQueryOptions(options)
    if (LOCAL_KEYS.has(defaulted.queryKey[0])) return defaulted
    const queryKey = defaulted.queryKey
    return {
      ...defaulted,
      queryFn: () => resolveTutorialQuery(this.state, queryKey) as TQueryFnData,
      // 다시 받지 않는다. 무효화(답·저장 뒤)로만 상태에서 다시 푼다.
      // useCapabilities는 다시 받는 중에 AI가 꺼진 것으로 읽으므로 특히 다시 받으면 안 된다
      staleTime: Infinity,
      refetchInterval: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: false,
    }
  }

  override defaultMutationOptions<T extends MutationOptions<any, any, any, any>>(options?: T): T {
    const defaulted = super.defaultMutationOptions(options)
    // 새 노트·주제 편집·가져오기 같은 다른 동작: 서버로 보내지 않고 끝나지 않은 채로 둔다
    return { ...defaulted, mutationFn: () => new Promise<never>(() => {}), retry: false }
  }
}

/** 처음 그릴 때 받는 중이 보이지 않게 넣어 두는 시각. 추천 목록과 첫 노트의 카드 묶음이 같은 시각을 쓴다 */
const SEEDED_AT = 1

/**
 * 튜토리얼 QueryClient를 만들고 첫 화면의 조회를 채워 둔다.
 * 시작 노트의 카드 묶음도 패널이 합치는 것과 같은 방법으로 채워, 처음부터 첫 카드가 보인다
 */
export function createTutorialQueryClient(state: TutorialState): TutorialQueryClient {
  const qc = new TutorialQueryClient(state)
  const seed = (queryKey: QueryKey, data: unknown) =>
    qc.setQueryData(queryKey, data, { updatedAt: SEEDED_AT })
  for (const queryKey of [
    keys.capabilities,
    keys.features,
    keys.topics,
    keys.notesIn(null),
    [...keys.noteLists, 'all'],
    keys.openRecommendations,
    ...state.topics.map((t) => keys.notesIn(t.id)),
    ...[...state.notes.keys()].flatMap((id) => [keys.note(id), keys.recommendationJob(id)]),
  ]) {
    seed(queryKey, resolveTutorialQuery(state, queryKey))
  }
  const list = openRecommendations(state)
  const merged = mergeRecommendations(
    [],
    null,
    cardsForNote(list.recommendations, TUTORIAL_START_NOTE_ID),
    {},
    new Set(),
    panelCardLimit(list, false),
  )
  const deck: RecommendationDeck = {
    cards: merged.cards,
    currentId: merged.currentId,
    mergedAt: SEEDED_AT,
    offered: merged.added,
  }
  seed(keys.recommendationDeck(TUTORIAL_START_NOTE_ID), deck)
  return qc
}
