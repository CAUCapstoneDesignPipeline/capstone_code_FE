import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type MutationOptions,
  type QueryClient,
  type QueryObserverOptions,
} from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  canUseAnalysisBatch,
  cancelConversion,
  confirmConversion,
  createNote,
  createNoteLink,
  createTopic,
  deleteAccount,
  deleteExampleNotes,
  deleteNote,
  deleteNoteLink,
  deleteSourceFile,
  deleteTopic,
  dismissReminderKeyword,
  exportAccountNotes,
  finishNoteLinkSync,
  getAnalysisProgress,
  getConversion,
  downloadSourceFile,
  getConversionResult,
  getConversionUsage,
  isConvertHandwritingEnabled,
  getNote,
  getBridgeGraph,
  getCapabilities,
  getFeatures,
  installExampleNotes,
  isConversionEnabled,
  isReminderEnabled,
  getGraph,
  getNoteAnalysis,
  requestNoteAnalysis,
  getRecommendationJob,
  listRecommendations,
  getTopicGraph,
  isApiError,
  listDeveloperFeatures,
  searchGraph,
  listNoteLinks,
  listNoteReminders,
  listNotes,
  listTopics,
  moveNote,
  onSessionChange,
  moveTopic,
  orderConflictCurrent,
  recordReminderEvent,
  reorderTopics,
  requestAnalysisBatch,
  requestRecommendationJob,
  sendNoteLinkSyncFiles,
  sendRecommendationFeedback,
  setDeveloperFeature,
  setSession,
  startConversion,
  startNoteLinkSync,
  updateTopic,
  uploadSourceFile,
  type AnalysisBatch,
  type AnalysisJob,
  type AnalysisProgress,
  type BlobResponse,
  type Capabilities,
  type ConversionConfirmation,
  type ConversionConfirmed,
  type ConversionJob,
  type ConversionResult,
  type ConversionUsage,
  type ExampleNotes,
  type NoteLink,
  type NoteLinkCreate,
  type NoteLinkNotes,
  type NoteLinkSync,
  type NoteLinkSyncFile,
  type NoteLinkSyncFileResults,
  type UploadReceipt,
  type DeveloperFeature,
  type DeveloperFeatureKey,
  type FeatureAudience,
  type Features,
  type Note,
  type NoteCreate,
  type NoteReminders,
  type NoteSummary,
  type Recommendation,
  type RecommendationJob,
  type ReminderEventRequest,
  type Topic,
  type TopicCreate,
  type TopicList,
} from '../api'
import { createAnalysisPoller, isAnalysisActive } from '../lib/analysisPoll'
import { resolveCapabilities } from '../lib/capabilities'
import { analysisCounts, isAnalysisBusy } from '../lib/connectionsHome'
import { analysisDebugLog } from '../lib/debug'
import { createRecommendTrigger, type RecommendTrigger } from './recommendTrigger'
import { isAnalogyPending, type RecommendationAnswer } from '../lib/recommendations'
import { nextUntitledTitle } from '../lib/names'
import { withTerm, type TermUpdate } from '../lib/topicTerm'
import { childrenOf, swappedSiblingIds, topicChildren } from '../lib/topicTree'

/**
 * 쿼리 키. 목록('notes')과 한 건('note')을 나눠 두어, 목록을 새로 고쳐도 편집 중인 노트는 다시 불러오지 않는다.
 * topicId가 null이면 미분류.
 */
export const keys = {
  topics: ['topics'] as const,
  noteLists: ['notes'] as const,
  notesIn: (topicId: string | null) => ['notes', 'in', topicId ?? 'none'] as const,
  search: (q: string) => ['notes', 'search', q] as const,
  notes: ['note'] as const,
  note: (noteId: string) => ['note', noteId] as const,
  noteAnalysis: (noteId: string) => ['noteAnalysis', noteId] as const,
  graph: ['graph'] as const,
  /**
   * Galaxy 그래프 (주제 단계). 페이지 그래프(['graph'])와 따로 두어 노트를 저장할 때는 다시 받지 않는다.
   * 다시 받는 때는 GALAXY_REFRESH_REASONS (refreshGalaxy)
   */
  galaxy: ['galaxy'] as const,
  /** Galaxy의 한 단계. 최상위는 topicId null (문자열로 바꾸지 않아 'root'라는 id의 주제와 겹치지 않는다) */
  topicGraph: (topicId: string | null) => ['galaxy', 'level', { topicId }] as const,
  /**
   * Galaxy에서 보던 단계 (사용자별). 노트를 열었다 돌아와도 이어 보게 캐시에 둔다. 로그아웃하면 캐시가 지워져 사라지고,
   * 다른 사용자로 로그인하면 키가 달라 이전 사용자의 경로를 보지 않는다. ['galaxy'] 밖에 두어 다시 받을 때 지워지지 않는다
   */
  galaxyPath: (userId: string) => ['galaxyPath', userId] as const,
  /**
   * Galaxy 검색 (GET /graph/search, BE #144). ['galaxy'] 밖에 두어 refreshGalaxy로 다시 받지 않는다:
   * 일반 그래프 갱신으로 고른 자리가 밀리지 않게 한다. 피드백 성공 뒤에는 상태 표시를 갱신한다
   */
  graphSearchAll: ['graphSearch'] as const,
  graphSearch: (q: string) => ['graphSearch', q] as const,
  /** 노트의 가장 최근 추천 작업 (이 화면에서 요청한 것). 없으면 null */
  recommendationJob: (noteId: string) => ['recommendationJob', noteId] as const,
  /** 답할 수 있는 추천 전체 (GET /recommendations). 사이드바 개수·"발견"·노트 패널이 함께 쓴다 */
  openRecommendations: ['openRecommendations'] as const,
  /** 노트별로 추천 패널에 쌓인 카드 (보이는 카드 + 대기 카드)와 보고 있는 카드 */
  recommendationDeck: (noteId: string) => ['recommendationDeck', noteId] as const,
  /** 이 화면에서 추천 카드에 남긴 답 (추천 id → 답) */
  recommendationAnswers: ['recommendationAnswers'] as const,
  /** 아직 전송 중인 답의 추천 id (추천 id → 전송 중인 요청 수) */
  recommendationSending: ['recommendationSending'] as const,
  capabilities: ['capabilities'] as const,
  /** 기능 플래그 (GET /features). analogyEnabled·reminderEnabled는 계정에 따라 다르다 */
  features: ['features'] as const,
  /** 노트의 전에 배운 내용 알림 (GET /notes/{noteId}/reminders). 그만 보기는 모든 노트에 걸리므로 이 접두로 한꺼번에 무효화한다 */
  reminders: ['reminders'] as const,
  noteReminders: (noteId: string) => ['reminders', noteId] as const,
  /** 전체 그래프 v2의 연결 (GET /graph/bridges) */
  bridges: ['bridges'] as const,
  /** 분석 진행 현황 (GET /analysis/progress). 노트가 바뀌거나 지워지면 이 접두로 다시 받는다 */
  analysisProgress: ['analysisProgress'] as const,
  /** 폴더 연결 목록 (GET /note-links) */
  noteLinks: ['noteLinks'] as const,
  /** 가져오기 변환 작업 (GET /conversions/{id}). 끝나면 결과도 같은 접두로 둔다 */
  conversion: (conversionId: string) => ['conversion', conversionId] as const,
  conversionResult: (conversionId: string) => ['conversion', conversionId, 'result'] as const,
  /** 이번 달 필기 변환 쪽 수 (GET /conversion-usage, docs #73). 필기 변환 플래그가 켜진 계정에서만 받는다 */
  conversionUsage: ['conversion-usage'] as const,
  /** 올린 원본 파일 (GET /source-files/{fileId}). 확인 화면이 원본 쪽을 보일 때 쓴다 */
  sourceFile: (fileId: string) => ['source-file', fileId] as const,
  /** 개발자 대시보드의 기능 플래그 목록 (사용자별) */
  developerFeatures: (userId: string) => ['developer', userId, 'features'] as const,
}

/**
 * AI 기능을 쓸 수 있는지 (AI-off 계약). 분석이 꺼져 있으면 분석 상태를 폴링하지 않고, 그래프가 꺼져 있으면 그래프를 요청하지 않는다.
 * 받는 중이면 undefined (resolveCapabilities). App이 처음에 한 번 불러 두어 노트를 열 때 기다리지 않게 한다.
 */
export function useCapabilities() {
  const query = useQuery({
    queryKey: keys.capabilities,
    queryFn: ({ signal }) => getCapabilities(signal),
    staleTime: 30_000,
    retry: false,
  })
  return resolveCapabilities(query.data, query.isError, query.isFetching)
}

export function useTopics() {
  return useQuery({ queryKey: keys.topics, queryFn: ({ signal }) => listTopics(signal) })
}

export function useNotesIn(topicId: string | null) {
  return useQuery({
    queryKey: keys.notesIn(topicId),
    queryFn: ({ signal }) => listNotes({ topicId }, signal),
  })
}

/**
 * 모든 노트 (주제 구분 없이). 접힌 주제 줄의 답 대기 합계를 셀 때 노트의 주제를 찾는 데 쓴다.
 * 노트 목록('notes')을 다시 받을 때 함께 다시 받는다. enabled는 답 대기 추천이 있을 때다.
 */
export function useAllNotes(enabled: boolean) {
  return useQuery({
    queryKey: [...keys.noteLists, 'all'] as const,
    queryFn: ({ signal }) => listNotes({}, signal),
    enabled,
  })
}

/** 제목·본문 검색. 검색어가 바뀌는 동안에는 이전 결과를 그대로 보여준다. */
export function useSearchNotes(q: string) {
  return useQuery({
    queryKey: keys.search(q),
    queryFn: ({ signal }) => listNotes({ q }, signal),
    enabled: q !== '',
    placeholderData: keepPreviousData,
  })
}

/**
 * Galaxy 검색 (주제·키워드). 검색어가 바뀌는 동안에는 이전 결과를 그대로 보여준다.
 * 목록을 보는 동안 다시 받지 않는다 (창 포커스·refreshGalaxy로 목록이 바뀌지 않게, keys.graphSearch).
 * 받은 결과는 목록을 닫을 때 지운다 (GalaxySearch)
 */
export function useGraphSearch(q: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.graphSearch(q),
    queryFn: ({ signal }) => searchGraph(q, signal),
    enabled: enabled && q !== '',
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/** 고른 노트의 주제 (사이드바에서 그 주제를 펼칠 때). 노트가 없으면 undefined */
export function useNoteTopicId(noteId: string | null): string | null | undefined {
  const note = useQuery({
    queryKey: keys.note(noteId ?? ''),
    queryFn: ({ signal }) => getNote(noteId!, signal),
    enabled: noteId !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  return noteId === null ? undefined : note.data?.topicId
}

/** 편집기가 쓰는 노트 한 건. 편집을 시작한 뒤에는 편집기가 내용을 들고 있으므로 스스로 다시 불러오지 않는다. */
export function useNote(noteId: string, enabled = true) {
  return useQuery({
    queryKey: keys.note(noteId),
    queryFn: ({ signal }) => getNote(noteId, signal),
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/**
 * 노트의 가장 최근 분석 작업 (F-ANL-01). 대기·진행 중이거나, 저장한 version의 작업이 아직 안 보이는 동안 폴링한다.
 * 숨겨진 탭에서는 멈추고(refetchIntervalInBackground 기본값) 돌아오면 바로 다시 받는다(refetchOnWindowFocus).
 * 같은 노트에서 한 곳만 부른다 (부르는 곳마다 폴링 타이머가 따로 돈다).
 */
export function useNoteAnalysis(noteId: string, enabled = false) {
  const [nextPoll] = useState(() => createAnalysisPoller())
  // 편집기가 저장할 때마다 캐시의 version을 올린다 (useApplySavedNote).
  const savedVersion = useNote(noteId).data?.version
  return useQuery({
    queryKey: keys.noteAnalysis(noteId),
    enabled,
    queryFn: ({ signal }) => getNoteAnalysis(noteId, signal),
    refetchInterval: (query) =>
      // 노트가 지워졌으면 멈춘다
      !enabled ||
      isApiError(query.state.error, 'NOT_FOUND') ||
      isApiError(query.state.error, 'AI_UNAVAILABLE')
        ? false
        : nextPoll(query.state.data, savedVersion),
  })
}

/**
 * 디버그용 분석 요청 (lib/debug.ts). 받은 작업을 분석 상태 캐시에 넣으면, 대기·진행 중인 작업이므로
 * useNoteAnalysis의 폴링이 이어받는다 (폴링이 켜져 있을 때). 자동으로 다시 보내지 않는다:
 * 503 AI_UNAVAILABLE에서 다시 보내거나 캐시를 건드려 폴링을 시작하면 안 된다.
 */
export function noteAnalysisRequestOptions(
  qc: QueryClient,
  noteId: string,
): MutationOptions<AnalysisJob, Error, void> {
  return {
    mutationFn: async () => {
      analysisDebugLog('POST request', { noteId })
      try {
        const job = await requestNoteAnalysis(noteId)
        analysisDebugLog('POST response', job)
        return job
      } catch (e) {
        analysisDebugLog('POST error', e)
        throw e
      }
    },
    retry: false,
    onSuccess: (job) => {
      qc.setQueryData(keys.noteAnalysis(noteId), job)
    },
  }
}

export function useRequestNoteAnalysis(noteId: string) {
  const qc = useQueryClient()
  return useMutation(noteAnalysisRequestOptions(qc, noteId))
}

/** 전체 그래프 (F-VIZ-01). 화면을 열 때와 창에 돌아올 때 다시 받는다. */
export function useGraph(enabled: boolean) {
  return useQuery({
    queryKey: keys.graph,
    queryFn: ({ signal }) => getGraph({ scope: 'all' }, signal),
    enabled,
  })
}

/**
 * Galaxy 그래프를 다시 받는 때. 무효화는 이 목록과 refreshGalaxy 한 곳에서만 한다.
 * 노트 본문 저장은 여기에 없다 (편집할 때마다 그래프가 다시 배치되지 않게).
 * 다시 받아도 같은 단계면 단계는 그대로, 같은 노드면 자리도 그대로다 (GalaxyCanvas).
 */
export const GALAXY_REFRESH_REASONS = {
  /** 추천 작업이 끝남 (pending → completed). onRecommendationJobPolled */
  recommendationCompleted: '추천 작업 완료',
  /** '이해함' 기록 성공 (추천 지식 ◆가 그래프에 들어간다). submitRecommendationAnswer */
  understood: "'이해함' 기록",
  /** 이해 안 됨 표시를 더하거나 해제한다 (#49). submitRecommendationAnswer */
  confused: "'이해가 안 됨' 기록",
  known: "'알고 있던 내용' 기록",
  /** 주제 만들기. afterTopicCreated */
  topicCreated: '주제 생성',
  /** 주제 이름 바꾸기. afterTopicRenamed */
  topicRenamed: '주제 이름 변경',
  /** 주제 지우기 (그 하위 주제·노트는 한 단계 위로). afterTopicDeleted */
  topicDeleted: '주제 삭제',
  /** 주제를 다른 주제 아래로 옮기기 (PUT /topics/{topicId}/parent, BE #141). afterTopicMoved */
  topicMoved: '주제 이동',
  /** 노트 지우기. afterNoteDeleted */
  noteDeleted: '노트 삭제',
  /** 노트를 다른 주제로 옮기기. afterNoteMoved */
  noteMoved: '노트의 주제 이동',
} as const

export type GalaxyRefreshReason = keyof typeof GALAXY_REFRESH_REASONS

/** Galaxy 그래프를 다시 받게 한다. 부르는 곳은 GALAXY_REFRESH_REASONS의 경우뿐이다 */
export function refreshGalaxy(qc: QueryClient, _reason: GalaxyRefreshReason) {
  return qc.invalidateQueries({ queryKey: keys.galaxy })
}

/**
 * 추천 작업 polling 결과: 진행 중이던 작업이 끝났으면(completed) Galaxy를 다시 받는다.
 * 비슷한 개념 추천이 따로 도는 작업(analogyStatus pending)은 그 추천이 끝났을 때(completed가 되거나 필드가 없어짐)
 * 한 번 더 추천 목록과 그래프 연결을 받는다. Galaxy는 작업이 completed가 될 때 이미 받았다 (docs #69)
 */
export function onRecommendationJobPolled(
  qc: QueryClient,
  before: RecommendationJob | null | undefined,
  after: RecommendationJob | null,
) {
  if (before?.status === 'pending' && after?.status === 'completed') {
    void refreshGalaxy(qc, 'recommendationCompleted')
    refreshRecommendationCards(qc)
  } else if (
    isAnalogyPending(before) &&
    after?.status === 'completed' &&
    !isAnalogyPending(after)
  ) {
    refreshRecommendationCards(qc)
  }
}

/** 끝난 분석이 낸 추천이 사이드바 개수·"발견"·패널에 들어간다. 그래프의 확인 전 연결도 바뀐다 */
function refreshRecommendationCards(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  void qc.invalidateQueries({ queryKey: keys.bridges })
}

/** 답할 수 있는 추천을 다시 받는 간격. 다른 기기에서 쓴 노트의 분석이 끝나도 사이드바 개수가 따라온다 */
const OPEN_RECOMMENDATIONS_REFRESH_MS = 60_000

/**
 * 답할 수 있는 추천 전체 (GET /recommendations, docs api/rules.md "추천 노출과 답").
 * 사이드바 노트 줄의 답 대기 수와 "발견" 목록, 열린 노트의 추천 패널이 같은 응답을 쓴다.
 * 답은 바로 반영되도록 화면이 답 기록(useRecommendationAnswers)으로 한 번 더 거른다. enabled는 추천 기능이 켜졌을 때다.
 */
export function useOpenRecommendations(enabled: boolean) {
  return useQuery({
    queryKey: keys.openRecommendations,
    queryFn: ({ signal }) => listRecommendations(signal),
    enabled,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    refetchInterval: enabled ? OPEN_RECOMMENDATIONS_REFRESH_MS : false,
  })
}

/** Galaxy 단계 데이터를 받아 둔다 (검색으로 가는 중). 캐시에 있으면 그대로 쓴다. 실패는 ApiError로 던진다 */
export function prefetchTopicGraph(qc: QueryClient, topicId: string) {
  return qc.ensureQueryData({
    queryKey: keys.topicGraph(topicId),
    queryFn: ({ signal }) => getTopicGraph(topicId, signal),
  })
}

/**
 * Galaxy 그래프의 한 단계 (GET /graph/topics[/{topicId}], BE #143 — src/api/topicGraph.ts).
 * 이전 단계로 돌아갈 때는 캐시를 쓴다. 다시 받는 때는 GALAXY_REFRESH_REASONS.
 */
export function useTopicGraph(topicId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: keys.topicGraph(topicId),
    queryFn: ({ signal }) => getTopicGraph(topicId, signal),
    enabled,
  })
}

/** 기능 플래그 조회 옵션. useFeatures와 useCachedFeatures가 같이 쓴다 */
const featuresOptions = queryOptions({
  queryKey: keys.features,
  queryFn: ({ signal }) => getFeatures(signal),
  staleTime: 60_000,
  refetchOnWindowFocus: true,
  retry: false,
})

/**
 * 기능 플래그 (GET /features — src/api/features.ts). 앱을 시작할 때와 창에 다시 초점이 올 때 읽는다 (staleTime 60초).
 * 받는 중이거나 실패하면 data가 undefined다. 그때는 꺼진 것으로 본다.
 */
export function useFeatures() {
  return useQuery(featuresOptions)
}

/**
 * 기능 플래그를 캐시에서만 읽는다. 요청을 보내지 않고, 다른 곳(App)의 useFeatures가 받은 값이 바뀌면 따라간다.
 * 노트 편집기처럼 자주 다시 만들어지는 곳에서 플래그 하나만 볼 때 쓴다 (열 때마다 /features를 다시 받지 않게).
 * 옵션은 useFeatures와 같고 enabled만 다르다: 같은 쿼리에 붙어도 다시 받기·재시도 설정이 바뀌지 않는다
 */
export function useCachedFeatures() {
  return useQuery({ ...featuresOptions, enabled: false })
}

/**
 * 전체 그래프 v2의 연결 (GET /graph/bridges — src/api/bridges.ts). enabled는 graphEnabled(AI 기능)와 기능 플래그가 모두 켜진 때다.
 * 기능 플래그가 꺼져 있으면 404 NOT_FOUND다 (다시 시도하지 않는다).
 */
export function useBridgeGraph(enabled: boolean) {
  return useQuery({
    queryKey: keys.bridges,
    queryFn: ({ signal }) => getBridgeGraph(signal),
    enabled,
    retry: false,
  })
}

/** 꺼진 계정에서 캐시에 남은 알림을 가린다 (useNoteReminders) */
const hideReminders = () => undefined

/**
 * 노트의 전에 배운 내용 알림 조회 옵션. features는 useFeatures의 data다.
 * reminderEnabled가 켜져 있지 않으면(꺼짐·받는 중·실패) 요청을 보내지 않고, 캐시에 남은 목록도 data로 주지 않는다.
 * 세션 중에 플래그가 꺼지면 그 전에 열어 본 노트의 목록이 캐시(gcTime)에 남아 있어서다.
 */
export function noteRemindersOptions(
  noteId: string | null,
  features: Features | undefined,
): QueryObserverOptions<NoteReminders, Error, NoteReminders | undefined> {
  const enabled = isReminderEnabled(features)
  return {
    queryKey: keys.noteReminders(noteId ?? ''),
    queryFn: ({ signal }) => listNoteReminders(noteId!, signal),
    enabled: enabled && noteId !== null,
    select: enabled ? undefined : hideReminders,
    staleTime: 0,
    retry: false,
  }
}

/**
 * 노트의 전에 배운 내용 알림 (GET /notes/{noteId}/reminders — src/api/reminders.ts). 이 계정에 reminderEnabled가 켜져 있을 때만 요청한다.
 * 꺼져 있거나 아직 받지 못했으면(useFeatures가 받는 중이거나 실패) 요청을 보내지 않고 data도 없다. 서버가 요청마다 계산하므로 캐시를 오래 두지 않는다.
 */
export function useNoteReminders(noteId: string | null) {
  return useQuery(noteRemindersOptions(noteId, useFeatures().data))
}

/**
 * 그만 보기·열람 기록이 404 NOT_FOUND면 이 계정에 플래그가 꺼졌을 수 있다(그만 보기는 꺼졌을 때만 404다).
 * 기능 플래그와 알림을 다시 받아 꺼진 뒤 남은 표시를 지운다
 */
function afterReminderWriteFailed(qc: QueryClient, error: Error) {
  if (!isApiError(error, 'NOT_FOUND')) return
  void qc.invalidateQueries({ queryKey: keys.features })
  void qc.invalidateQueries({ queryKey: keys.reminders })
}

/** "이 키워드는 그만 보기". 성공하면 모든 노트의 알림 조회를 다시 받는다 (그만 보기는 사용자 단위라 다른 노트에서도 빠진다) */
export function dismissReminderKeywordOptions(
  qc: QueryClient,
): MutationOptions<void, Error, string> {
  return {
    mutationFn: (keywordKey) => dismissReminderKeyword(keywordKey),
    retry: false,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.reminders }),
    onError: (e) => afterReminderWriteFailed(qc, e),
  }
}

export function useDismissReminderKeyword() {
  const qc = useQueryClient()
  return useMutation(dismissReminderKeywordOptions(qc))
}

/**
 * 열람 기록 (opened · navigated). 어떤 응답에도 영향을 주지 않으므로 성공해도 아무것도 다시 받지 않는다.
 * 실패해도 화면은 알리지 않는다 (404면 위처럼 플래그와 알림만 다시 받는다)
 */
export function recordReminderEventOptions(
  qc: QueryClient,
): MutationOptions<void, Error, ReminderEventRequest> {
  return {
    mutationFn: (event) => recordReminderEvent(event),
    retry: false,
    onError: (e) => afterReminderWriteFailed(qc, e),
  }
}

export function useRecordReminderEvent() {
  const qc = useQueryClient()
  return useMutation(recordReminderEventOptions(qc))
}

/** 개발자 대시보드의 기능 플래그 목록. 항상 새로 받는다 */
export function useDeveloperFeatures(userId: string) {
  return useQuery({
    queryKey: keys.developerFeatures(userId),
    queryFn: ({ signal }) => listDeveloperFeatures(signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
}

/**
 * 기능 플래그를 켜거나 끈다. 낙관적 갱신은 하지 않는다: 성공한 뒤에만 목록과 이 화면의 기능 플래그(useFeatures)를 서버 값으로 바꾼다.
 * 실패하면 아무것도 바꾸지 않으므로 스위치는 원래 값으로 남는다.
 */
export function useSetDeveloperFeature(userId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      key,
      enabled,
      audience,
    }: {
      key: DeveloperFeatureKey
      enabled: boolean
      /** analogy·reminder에만. 켤 때 보내지 않으면 서버가 저장된 값을 둔다 */
      audience?: FeatureAudience
    }) => setDeveloperFeature(key, enabled, audience),
    onSuccess: (feature: DeveloperFeature) => afterDeveloperFeatureSet(qc, userId, feature),
  })
}

/** 기능 플래그를 바꾼 뒤: 목록의 그 줄을 서버 값으로 바꾸고 이 화면의 기능 플래그를 다시 받는다 */
export function afterDeveloperFeatureSet(
  qc: QueryClient,
  userId: string,
  feature: DeveloperFeature,
) {
  qc.setQueryData<{ features: DeveloperFeature[] }>(keys.developerFeatures(userId), (prev) =>
    prev ? { features: prev.features.map((f) => (f.key === feature.key ? feature : f)) } : prev,
  )
  void qc.invalidateQueries({ queryKey: keys.features })
  // 비슷한 개념 추천을 켜고 끄거나 범위를 바꾸면 추천 목록과 그래프 v2 연결에 그 카드가 들고 난다.
  // 다시 받아 끈 뒤에 비슷한 개념 카드가 남지 않게 한다 (패널은 새 목록에 없는 카드를 뺀다)
  if (feature.key === 'analogy') {
    void qc.invalidateQueries({ queryKey: keys.openRecommendations })
    void qc.invalidateQueries({ queryKey: keys.bridges })
  }
  // 전에 배운 내용 알림을 켜고 끄거나 범위를 바꾸면 노트의 알림이 들고 난다. 추천·그래프에는 영향이 없다
  if (feature.key === 'reminder') void qc.invalidateQueries({ queryKey: keys.reminders })
  // 찾은 연결·폴더 연결 (docs #63): 추천 목록의 noteCardLimit·checkRank, 분석 진행 현황, 연결 목록이 들고 난다.
  // 연결 목록은 플래그와 무관하게 읽을 수 있어 다시 받지 않는다
  if (feature.key === 'connections_home') {
    void qc.invalidateQueries({ queryKey: keys.openRecommendations })
    void qc.invalidateQueries({ queryKey: keys.analysisProgress })
  }
  if (feature.key === 'folder_link') void qc.invalidateQueries({ queryKey: keys.analysisProgress })
}

/** 추천 작업 polling 간격 (FE 선호안: 작업 ID + polling) */
export const RECOMMEND_POLL_MS = 2000

/**
 * 노트의 가장 최근 추천 작업의 현재 상태. 이 화면이 요청해 캐시에 넣어 둔 작업이 있으면 그 작업을 다시 조회한다.
 * 없으면(새로 고침·다른 기기·탭) 노트의 최근 분석 작업을 찾아 그 id로 추천 작업을 조회한다.
 * BE는 추천 작업과 분석 작업에 같은 id를 쓴다. 분석한 적이 없거나 작업을 못 찾으면 null이다.
 * 복원은 보조 동작이라 실패해도 알리지 않고 null로 둔다 (10/30: 실패 비노출).
 */
export async function loadRecommendationJob(
  qc: QueryClient,
  noteId: string,
  signal?: AbortSignal,
): Promise<RecommendationJob | null> {
  const cached = qc.getQueryData<RecommendationJob | null>(keys.recommendationJob(noteId))
  try {
    if (cached) {
      const next = await getRecommendationJob(cached.id, signal)
      // 조회하는 사이 이 화면이 새 작업을 요청해 캐시에 넣었다면 늦게 온 옛 작업의 응답으로 덮지 않는다
      const latest = qc.getQueryData<RecommendationJob | null>(keys.recommendationJob(noteId))
      if (latest && latest.id !== cached.id) return latest
      onRecommendationJobPolled(qc, cached, next)
      return next
    }
    const latest = await getNoteAnalysis(noteId, signal)
    if (!latest) return null
    const restored = await getRecommendationJob(latest.id, signal)
    // 복원하는 사이 이 화면이 새 작업을 요청해 캐시에 넣었다면 그 작업이 최신이다
    return qc.getQueryData<RecommendationJob | null>(keys.recommendationJob(noteId)) ?? restored
  } catch (e) {
    // 이 화면이 요청한 작업을 다시 조회하다 실패하면 그대로 알린다. 보관 기간이 지나 못 찾는 것만 null이다.
    if (cached && !isApiError(e, 'NOT_FOUND')) throw e
    return null
  }
}

/**
 * 노트의 가장 최근 추천 작업 (Figma W3-07~09). 새로 고쳐도 BE에 남은 최근 작업을 다시 불러온다 (loadRecommendationJob).
 * 요청한 적이 없으면 null. pending이면 polling하고 completed면 멈춘다(비슷한 개념 추천이 도는 중이면 이어 간다, recommendationJobOptions).
 * 작업을 못 찾으면(보관 기간이 지남) null로 본다.
 */
export function useRecommendations(noteId: string | null) {
  const qc = useQueryClient()
  return useQuery(recommendationJobOptions(qc, noteId))
}

/**
 * 추천 작업 조회의 옵션. 작업이 진행 중(pending)이거나, 완료됐어도 비슷한 개념 추천이 아직 도는 중(analogyStatus pending)이면
 * 같은 간격으로 이어 간다. 필드가 없으면 completed에서 멈춘다. 숨겨진 탭에서는 멈추고(refetchIntervalInBackground 기본값)
 * 화면이 닫혀 이 조회를 보는 곳이 없어지면 함께 멈춘다.
 */
export function recommendationJobOptions(qc: QueryClient, noteId: string | null) {
  return {
    queryKey: keys.recommendationJob(noteId ?? ''),
    queryFn: ({ signal }: { signal: AbortSignal }) => loadRecommendationJob(qc, noteId!, signal),
    enabled: noteId !== null,
    staleTime: Infinity,
    refetchInterval: (query: { state: { data: RecommendationJob | null | undefined } }) =>
      query.state.data?.status === 'pending' || isAnalogyPending(query.state.data)
        ? RECOMMEND_POLL_MS
        : false,
  }
}

/**
 * 노트별로 추천 패널에 쌓인 카드 (11/04 회의). 카드는 메모리에만 있고, 새로 고치면 답할 수 있는 추천 목록으로 다시 채운다.
 * 카드의 출처는 그 노트가 근거인 답할 수 있는 추천이다 (useOpenRecommendations, docs api/rules.md "추천 노출과 답").
 */
export interface RecommendationDeck {
  /** 쌓인 카드 전체. 기본은 목록 순서, 단 보고 있는 카드와 그 앞은 고정 (mergeRecommendations) */
  cards: Recommendation[]
  /** 보고 있는 카드. 아직 넘기지 않았으면 null (첫 카드) */
  currentId: string | null
  /** 마지막으로 합친 목록의 받은 시각 (dataUpdatedAt). 같은 응답은 두 번 합치지 않는다. 합친 적이 없으면 0 */
  mergedAt: number
  /** 지금까지 이 패널에 들어온 카드 수. 0보다 큰데 남은 카드가 없으면 "모두 확인함"(W3-11)이다 */
  offered: number
  /** noteCardLimit을 받은 계정에서 "더 보기"로 한도 밖의 묶음을 펼쳤다 (panelCardLimit). 없으면 펼치지 않았다 */
  moreShown?: boolean
}

const EMPTY_DECK: RecommendationDeck = {
  cards: [],
  currentId: null,
  mergedAt: 0,
  offered: 0,
}

/**
 * 노트별 추천 카드 목록 (11/04 회의). 다시 분석하는 동안에도 쌓인 카드를 그대로 보이고,
 * 목록이 새로 오면 합친다. 패널과 접힌 패널의 배지(W3-14b)가 함께 쓰도록 캐시(메모리)에만 둔다.
 */
export function useRecommendationDeck(noteId: string | null) {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: keys.recommendationDeck(noteId ?? ''),
    queryFn: () => EMPTY_DECK,
    initialData: EMPTY_DECK,
    staleTime: Infinity,
    gcTime: Infinity,
  })
  const update = useCallback(
    (change: (deck: RecommendationDeck) => RecommendationDeck) => {
      if (noteId === null) return
      qc.setQueryData<RecommendationDeck>(keys.recommendationDeck(noteId), (prev) =>
        change(prev ?? EMPTY_DECK),
      )
    },
    [qc, noteId],
  )
  /** 효과 안에서 쓴다: 렌더 뒤 바뀐 최신 값 */
  const read = useCallback(
    () =>
      (noteId === null
        ? undefined
        : qc.getQueryData<RecommendationDeck>(keys.recommendationDeck(noteId))) ?? EMPTY_DECK,
    [qc, noteId],
  )
  return { deck: noteId === null ? EMPTY_DECK : data, update, read }
}

/**
 * 추천 카드에 남긴 답 (W3-10·11). 패널과 접힌 패널의 배지(W3-14b)가 함께 쓰도록 캐시에 둔다.
 * 답은 화면에 바로 반영하고 POST /recommendations/{id}/feedback으로 보낸다(BE에 아직 없어 가짜 서버만).
 * 보내지 못하면 답을 되돌리고(카드가 다시 보인다) 오류를 던진다. 새로 고치면 캐시는 사라진다.
 * sending은 아직 전송 중인 답의 추천 id다. 추천을 합칠 때 확정되지 않은 답의 카드를 남기는 데 쓴다.
 */
export function useRecommendationAnswers() {
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: keys.recommendationAnswers,
    queryFn: (): Record<string, RecommendationAnswer> => ({}),
    initialData: {},
    staleTime: Infinity,
    gcTime: Infinity,
  })
  const { data: sendingIds } = useQuery({
    queryKey: keys.recommendationSending,
    queryFn: (): Record<string, number> => ({}),
    initialData: {},
    staleTime: Infinity,
    gcTime: Infinity,
  })
  const sending = useMemo(() => new Set(Object.keys(sendingIds)), [sendingIds])
  const answer = useCallback(
    (recommendationId: string, action: RecommendationAnswer, options?: AnswerOptions) =>
      submitRecommendationAnswer(qc, recommendationId, action, options),
    [qc],
  )
  /** 지금 캐시에 있는 답 (비동기 처리가 끝난 시점의 답을 읽을 때) */
  const readAnswers = useCallback(
    () => qc.getQueryData<Record<string, RecommendationAnswer>>(keys.recommendationAnswers) ?? {},
    [qc],
  )
  return { answers: data, sending, answer, readAnswers }
}

export interface AnswerOptions {
  /**
   * 보내지 못하면 이만큼 기다렸다가 같은 답을 다시 보낸다 (차례로, 기본은 다시 보내지 않음).
   * 같은 답 재전송은 BE가 204로 받는다. 다시 보내도 결과가 같은 오류(409·404·401·400)는 다시 보내지 않는다.
   * 다시 보내는 동안에도 답은 반영된 채로 둔다 (카드가 깜박이지 않게).
   */
  retryDelaysMs?: readonly number[]
}

/** 다시 보내도 결과가 같은 오류 */
const FINAL_ANSWER_ERRORS = [
  'RECOMMENDATION_STALE',
  'REVIEW_CONFLICT',
  'NOT_FOUND',
  'UNAUTHENTICATED',
  'VALIDATION_FAILED',
] as const

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** 답을 보낸다. 실패하면 retryDelaysMs대로 다시 보낸다 */
async function sendFeedbackWithRetry(
  recommendationId: string,
  action: RecommendationAnswer,
  retryDelaysMs: readonly number[],
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await sendRecommendationFeedback(recommendationId, action)
    } catch (e) {
      const delay = retryDelaysMs[attempt]
      if (delay === undefined || FINAL_ANSWER_ERRORS.some((code) => isApiError(e, code))) throw e
      await wait(delay)
    }
  }
}

/**
 * 추천 카드에 답한다 (useRecommendationAnswers의 answer). 답을 바로 캐시에 반영하고 보낸다.
 * 실패하면(409 포함) 답을 되돌려 답 기록에 남기지 않고 오류를 던진다. 409(근거가 바뀐 추천)를 어떻게 보일지는 부른 쪽이 정한다.
 */
export async function submitRecommendationAnswer(
  qc: QueryClient,
  recommendationId: string,
  action: RecommendationAnswer,
  options: AnswerOptions = {},
): Promise<void> {
  // 같은 카드에 답이 겹쳐도(예: '이해가 안 됨' 전송 중에 '이해함') 마지막 요청이 끝날 때까지 전송 중으로 센다
  const setSending = (delta: 1 | -1) =>
    qc.setQueryData<Record<string, number>>(keys.recommendationSending, (prev) => {
      const next = { ...prev }
      const count = (next[recommendationId] ?? 0) + delta
      if (count > 0) next[recommendationId] = count
      else delete next[recommendationId]
      return next
    })
  const before = qc.getQueryData<Record<string, RecommendationAnswer>>(
    keys.recommendationAnswers,
  )?.[recommendationId]
  qc.setQueryData<Record<string, RecommendationAnswer>>(keys.recommendationAnswers, (prev) => ({
    ...prev,
    [recommendationId]: action,
  }))
  setSending(1)
  try {
    await sendFeedbackWithRetry(recommendationId, action, options.retryDelaysMs ?? [])
    setSending(-1)
    // 어떤 답이든 이해 안 됨 표시가 바뀔 수 있다. 성공한 서버 상태를 그래프와 검색에 반영한다 (#49)
    // 전체 그래프 v2의 연결도 답으로 생기거나 바뀐다 (확인 전 점선이 줄고 답한 종류의 선이 생긴다).
    // 답할 수 있는 추천 목록에서도 빠진다 (confused는 남는다).
    // 답 전송 전에 시작된 첫 조회(캐시 없음)까지 취소해야 오래된 응답을 재사용하지 않는다.
    await Promise.all([
      qc.cancelQueries({ queryKey: keys.galaxy }),
      qc.cancelQueries({ queryKey: keys.graphSearchAll }),
      qc.cancelQueries({ queryKey: keys.bridges }),
      qc.cancelQueries({ queryKey: keys.openRecommendations }),
    ])
    void refreshGalaxy(qc, action)
    void qc.invalidateQueries({ queryKey: keys.graphSearchAll })
    void qc.invalidateQueries({ queryKey: keys.bridges })
    void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  } catch (e) {
    // 답을 먼저 되돌리고 전송 중 표시를 지운다. 반대로 하면 그 사이 실패한 답이 확정된 답으로 보여
    // 추천을 합칠 때 카드가 빠질 수 있다.
    qc.setQueryData<Record<string, RecommendationAnswer>>(keys.recommendationAnswers, (prev) => {
      // 그 사이 다른 답을 골랐으면 그대로 둔다
      if (prev?.[recommendationId] !== action) return prev
      const next = { ...prev }
      if (before === undefined) delete next[recommendationId]
      else next[recommendationId] = before
      return next
    })
    setSending(-1)
    throw e
  }
}

const recommendTriggers = new WeakMap<
  QueryClient,
  { trigger: RecommendTrigger; unsubscribe: () => void }
>()

/**
 * 추천 요청 시점을 정하는 트리거 (11/04 회의: 마지막 입력 후 RECOMMEND_IDLE_MS, 계속 입력 중이면 RECOMMEND_MAX_INTERVAL_MS마다).
 * 상태는 QueryClient마다 하나라 노트를 옮기거나 편집기가 사라져도 이전 노트의 타이머가 남는다.
 * 가져오기 트리거는 requestNow(만든 노트의 version을 넘겨 바로 뒤의 중복 요청을 막는다).
 * 추천이 꺼져 있으면(--ai-off 등) 보내지 않고, 실패는 알리지 않는다 (10/30: 실패 비노출).
 * 로그아웃·로그인 만료 때 모든 타이머를 버린다(그 뒤의 요청은 어차피 UNAUTHENTICATED다).
 */
export function useRecommendTrigger(): RecommendTrigger {
  const qc = useQueryClient()
  let entry = recommendTriggers.get(qc)
  if (!entry) {
    const created = createRecommendTrigger({
      enabled: () => qc.getQueryData<Capabilities>(keys.capabilities)?.discoveriesEnabled === true,
      request: async (noteId) => {
        const job = await requestRecommendationJob(noteId)
        qc.setQueryData(keys.recommendationJob(noteId), job)
      },
    })
    const unsubscribe = onSessionChange((session) => {
      if (!session) created.clear()
    })
    entry = { trigger: created, unsubscribe }
    recommendTriggers.set(qc, entry)
  }
  return entry.trigger
}

/**
 * QueryClient의 추천 트리거를 버린다: 남은 타이머를 지우고 로그인 구독을 푼다.
 * 따로 만든 QueryClient를 닫을 때 쓴다 (로그인 튜토리얼의 예시 작업 공간). 앱의 queryClient는 버리지 않는다
 */
export function disposeRecommendTrigger(qc: QueryClient) {
  const entry = recommendTriggers.get(qc)
  if (!entry) return
  recommendTriggers.delete(qc)
  entry.trigger.clear()
  entry.unsubscribe()
}

/**
 * 저장된 노트를 캐시에 반영한다. 사이드바 목록의 제목도 다시 불러오지 않고 바로 바꾼다.
 * 분석이 켜져 있고 폴링 중이 아니면 분석 상태를 한 번 다시 받는다. BE가 저장 때 작업을 만들었으면 거기서 폴링이 시작되고,
 * 아직 없으면 폴링이 새 작업을 기다린다 (createAnalysisPoller). AI-off면 받지 않는다.
 */
export function useApplySavedNote() {
  const qc = useQueryClient()
  return useCallback((note: Note) => afterNoteSaved(qc, note), [qc])
}

/** 노트 본문·제목 저장이 성공한 뒤 (useApplySavedNote). Galaxy는 다시 받지 않는다 */
export function afterNoteSaved(qc: QueryClient, note: Note) {
  qc.setQueryData(keys.note(note.id), note)
  qc.setQueriesData<NoteSummary[]>({ queryKey: keys.noteLists }, (list) =>
    list?.map((n) =>
      n.id === note.id
        ? { ...n, title: note.title, version: note.version, updatedAt: note.updatedAt }
        : n,
    ),
  )
  // 그래프의 근거 노트 제목. 그래프 화면이 닫혀 있으면 표시만 해 두고 열 때 받는다.
  void qc.invalidateQueries({ queryKey: keys.graph })
  // 근거 문장을 지우면 그 추천은 거둬지고, 되돌리면 다시 나온다 (지금 본문과 대조). 사이드바 수와 패널이 따라온다.
  // 그래프 v2의 연결(근거 소실 표시)은 저장마다 받지 않는다. 그래프 화면을 열 때 다시 받는다
  void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  const capabilities = qc.getQueryData<Capabilities>(keys.capabilities)
  const job = qc.getQueryData<AnalysisJob | null>(keys.noteAnalysis(note.id))
  if (capabilities?.analysisEnabled && !isAnalysisActive(job))
    void qc.invalidateQueries({ queryKey: keys.noteAnalysis(note.id) })
}

export function useCreateTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: TopicCreate) => createTopic(input),
    onSuccess: () => afterTopicCreated(qc),
  })
}

/** 주제를 만든 뒤 */
export function afterTopicCreated(qc: QueryClient) {
  void refreshGalaxy(qc, 'topicCreated')
  return qc.invalidateQueries({ queryKey: keys.topics })
}

/** 겹치지 않는 기본 제목으로 노트를 만든다. 그 사이 다른 곳에서 같은 제목을 만들었으면 다음 번호로 다시 시도한다. */
async function createUntitledNote(qc: QueryClient, topicId: string | null): Promise<Note> {
  const existing = await qc.fetchQuery({
    queryKey: keys.notesIn(topicId),
    queryFn: ({ signal }) => listNotes({ topicId }, signal),
    staleTime: 0,
  })
  const taken = new Set(existing.map((n) => n.title))
  for (let attempt = 0; ; attempt++) {
    const title = nextUntitledTitle(taken)
    try {
      return await createNote({ title, topicId })
    } catch (e) {
      if (!isApiError(e, 'NOTE_TITLE_TAKEN') || attempt >= 4) throw e
      taken.add(title)
    }
  }
}

export function useCreateUntitledNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (topicId: string | null) => createUntitledNote(qc, topicId),
    onSuccess: (note) => {
      qc.setQueryData(keys.note(note.id), note)
      void qc.invalidateQueries({ queryKey: keys.noteLists })
      void qc.invalidateQueries({ queryKey: keys.topics })
    },
  })
}

/** 주제(null이면 미분류)에 있는 노트 제목들. 캐시가 있어도 서버에서 새로 받는다 (가져올 때 번호 붙이기). */
export function useFetchTitlesIn() {
  const qc = useQueryClient()
  return useCallback(
    async (topicId: string | null) => {
      const notes = await qc.fetchQuery({
        queryKey: keys.notesIn(topicId),
        queryFn: ({ signal }) => listNotes({ topicId }, signal),
        staleTime: 0,
      })
      return new Set(notes.map((n) => n.title))
    },
    [qc],
  )
}

/**
 * 가져온 파일 하나로 노트를 만든다 (가져오기). 제목은 앱이 정한 그대로 보내고,
 * 겹치면 NOTE_TITLE_TAKEN을 그대로 돌려준다 (번호 붙이기는 가져오기 쪽이 한다).
 */
export function useImportNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: NoteCreate) => createNote(input),
    onSuccess: (note) => {
      qc.setQueryData(keys.note(note.id), note)
      void qc.invalidateQueries({ queryKey: keys.noteLists })
      void qc.invalidateQueries({ queryKey: keys.topics })
    },
  })
}

export function useRenameTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ topicId, name }: { topicId: string; name: string }) =>
      updateTopic(topicId, { name }),
    onSuccess: () => afterTopicRenamed(qc),
  })
}

/** 목록 캐시의 주제 하나를 서버 응답으로 바꾼다 (noteCount는 목록 값을 그대로 둔다) */
function replaceTopic(qc: QueryClient, topic: Topic) {
  qc.setQueryData<TopicList>(keys.topics, (data) =>
    data
      ? {
          ...data,
          topics: data.topics.map((t) =>
            t.id === topic.id ? { ...topic, noteCount: t.noteCount } : t,
          ),
        }
      : data,
  )
}

/**
 * 최상위 주제의 색 칸을 바꾼다 (PATCH colorSlot, BE #204). 사이드바·그래프·전체 요약이 같은 캐시를 보므로
 * 먼저 캐시를 바꿔 새로 고치지 않아도 함께 바뀌게 하고, 실패하면 되돌린다.
 */
export function useSetTopicColor() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ topicId, colorSlot }: { topicId: string; colorSlot: number }) =>
      updateTopic(topicId, { colorSlot }),
    onMutate: async ({ topicId, colorSlot }) => {
      await qc.cancelQueries({ queryKey: keys.topics })
      const previous = qc.getQueryData<TopicList>(keys.topics)
      qc.setQueryData<TopicList>(keys.topics, (data) =>
        data
          ? {
              ...data,
              topics: data.topics.map((t) => (t.id === topicId ? { ...t, colorSlot } : t)),
            }
          : data,
      )
      return { previous }
    },
    onError: (_e, _input, context) => {
      if (context?.previous) qc.setQueryData(keys.topics, context.previous)
    },
    onSuccess: (topic) => replaceTopic(qc, topic),
  })
}

export interface SetTopicTermInput {
  topicId: string
  update: TermUpdate
}

/**
 * 최상위 주제의 수강 학기를 적거나 비운다 (PATCH termYear·term, docs #61). 색 칸처럼 먼저 목록 캐시를 바꾸고 실패하면 되돌린다.
 * 성공하면 주제 목록과 알림 조회를 다시 받는다. 학기가 바뀌면 이 과목의 노트뿐 아니라 이 과목의 노트를 가리키던
 * 다른 과목 노트의 표시와 문구도 달라지므로 알림은 노트를 가리지 않고 모두 무효화한다 (보고 있는 노트만 다시 받는다)
 */
export function setTopicTermOptions(
  qc: QueryClient,
): MutationOptions<Topic, Error, SetTopicTermInput, { previous: TopicList | undefined }> {
  return {
    mutationFn: ({ topicId, update }) => updateTopic(topicId, update),
    retry: false,
    onMutate: async ({ topicId, update }) => {
      await qc.cancelQueries({ queryKey: keys.topics })
      const previous = qc.getQueryData<TopicList>(keys.topics)
      qc.setQueryData<TopicList>(keys.topics, (data) =>
        data
          ? {
              ...data,
              topics: data.topics.map((t) => (t.id === topicId ? withTerm(t, update) : t)),
            }
          : data,
      )
      return { previous }
    },
    onError: (_e, _input, context) => {
      if (context?.previous) qc.setQueryData(keys.topics, context.previous)
    },
    onSuccess: (topic) => {
      replaceTopic(qc, topic)
      void qc.invalidateQueries({ queryKey: keys.topics })
      void qc.invalidateQueries({ queryKey: keys.reminders })
    },
  }
}

export function useSetTopicTerm() {
  const qc = useQueryClient()
  return useMutation(setTopicTermOptions(qc))
}

/** 이번 탭에서 이미 올려 보낸 주제. 사이드바·그래프가 같은 훅을 함께 써도 한 번만 보낸다 */
const uploadedSlots = new Set<string>()

/**
 * 서버 칸이 비어 있는 이전 주제에 이 브라우저가 쓰던 칸을 한 번 올려 보낸다 (BE #204).
 * 실패해도 이번 화면은 브라우저의 칸으로 그리고, 다시 보내지 않는다 (다음에 열 때 다시 시도한다).
 */
export function useUploadTopicSlots() {
  const qc = useQueryClient()
  return useCallback(
    (pending: readonly (readonly [string, number])[]) => {
      for (const [topicId, colorSlot] of pending) {
        if (uploadedSlots.has(topicId)) continue
        uploadedSlots.add(topicId)
        updateTopic(topicId, { colorSlot }).then(
          (topic) => replaceTopic(qc, topic),
          () => {},
        )
      }
    },
    [qc],
  )
}

/** 주제 이름을 바꾼 뒤 (Galaxy의 노드 이름·경로) */
export function afterTopicRenamed(qc: QueryClient) {
  void refreshGalaxy(qc, 'topicRenamed')
  return qc.invalidateQueries({ queryKey: keys.topics })
}

export interface SwapTopicInput {
  topic: Topic
  direction: 'up' | 'down'
}

/**
 * 주제를 같은 부모 안의 바로 위·아래 주제와 자리를 바꾼다. 그 부모 바로 아래 주제 id 전부를
 * PUT /topics/order {parentId, topicIds} 한 요청으로 보낸다 (BE #141: 부모마다 순서가 따로다).
 * 화면은 먼저 바꿔 두고(sortOrder를 다시 매김), 끝나면 서버 목록으로 맞춘다.
 * 그 사이 다른 곳에서 주제가 추가·삭제·이동됐으면 TOPIC_ORDER_CONFLICT의 현재 목록으로 바로 바꾼다.
 */
export function useSwapTopicOrder() {
  const qc = useQueryClient()
  /** 바꾼 뒤의 같은 부모 주제 id (캐시 기준). 바꿀 수 없으면 null */
  const swapped = ({ topic, direction }: SwapTopicInput) => {
    const topics = qc.getQueryData<TopicList>(keys.topics)?.topics ?? []
    return swappedSiblingIds(childrenOf(topicChildren(topics), topic.parentId), topic.id, direction)
  }
  return useMutation({
    mutationFn: (input: SwapTopicInput) => {
      // onMutate가 이미 자리를 바꿔 두었으므로 지금 캐시의 순서를 그대로 보낸다
      const topics = qc.getQueryData<TopicList>(keys.topics)?.topics ?? []
      const ids = childrenOf(topicChildren(topics), input.topic.parentId).map((t) => t.id)
      return reorderTopics(input.topic.parentId, ids.length ? ids : [input.topic.id])
    },
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: keys.topics })
      const ids = swapped(input)
      if (!ids) return
      const order = new Map(ids.map((id, i) => [id, i]))
      qc.setQueryData<TopicList>(keys.topics, (data) =>
        data
          ? {
              ...data,
              topics: data.topics.map((t) =>
                order.has(t.id) ? { ...t, sortOrder: order.get(t.id)! } : t,
              ),
            }
          : data,
      )
    },
    onSuccess: (list) => qc.setQueryData(keys.topics, list),
    onError: (e) => {
      const current = isApiError(e, 'TOPIC_ORDER_CONFLICT') ? orderConflictCurrent(e) : undefined
      if (current) qc.setQueryData(keys.topics, current)
      else void qc.invalidateQueries({ queryKey: keys.topics })
    },
  })
}

/** 하위 주제와 소속 노트는 서버에서 지운 주제의 부모(최상위면 미분류)로 올라간다. 캐시의 노트도 그렇게 바꿔 둔다. */
export function useDeleteTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (topic: Pick<Topic, 'id' | 'parentId'>) => deleteTopic(topic.id),
    onSuccess: (_, topic) => afterTopicDeleted(qc, topic),
  })
}

/** 주제를 지운 뒤. 그 주제의 노트는 지운 주제의 부모(최상위였으면 미분류)로 올라간다 */
export function afterTopicDeleted(qc: QueryClient, topic: Pick<Topic, 'id' | 'parentId'>) {
  const topicId = topic.id
  qc.setQueriesData<Note>({ queryKey: keys.notes }, (note) =>
    note?.topicId === topicId ? { ...note, topicId: topic.parentId } : note,
  )
  qc.removeQueries({ queryKey: keys.notesIn(topicId) })
  void qc.invalidateQueries({ queryKey: keys.notesIn(topic.parentId) })
  void qc.invalidateQueries({ queryKey: keys.noteLists })
  void qc.invalidateQueries({ queryKey: keys.topics })
  // 근거 노트의 주제가 바뀐다
  void qc.invalidateQueries({ queryKey: keys.graph })
  // 최상위로 올라온 하위 주제는 학기가 없어 그 노트의 알림 선후가 바뀐다 (api/rules.md "시점 규칙")
  void qc.invalidateQueries({ queryKey: keys.reminders })
  void refreshGalaxy(qc, 'topicDeleted')
}

export interface MoveTopicInput {
  topicId: string
  /** null이면 최상위로 */
  parentId: string | null
}

/**
 * 주제를 다른 주제 아래로(null이면 최상위로) 옮긴다 (PUT /topics/{topicId}/parent, BE #141).
 * 하위 주제·노트는 따라가므로 노트의 topicId는 그대로다. 자기·하위 주제 아래면 VALIDATION_FAILED(cycle),
 * 새 부모에 같은 이름이 있으면 TOPIC_NAME_TAKEN
 */
export function useMoveTopic() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ topicId, parentId }: MoveTopicInput) => moveTopic(topicId, parentId),
    onSuccess: () => afterTopicMoved(qc),
  })
}

/** 주제를 옮긴 뒤 (사이드바 트리, Galaxy의 단계·색, 알림). 옮긴 주제의 노트는 새 최상위 주제의 학기를 따른다 */
export function afterTopicMoved(qc: QueryClient) {
  void refreshGalaxy(qc, 'topicMoved')
  void qc.invalidateQueries({ queryKey: keys.reminders })
  return qc.invalidateQueries({ queryKey: keys.topics })
}

export interface MoveNoteInput {
  noteId: string
  /** null이면 미분류로 */
  topicId: string | null
}

/**
 * 노트를 다른 주제로 옮긴다. 옮길 주제에 같은 제목이 있으면 NOTE_TITLE_TAKEN.
 * 제목·본문·version은 바뀌지 않으므로 캐시의 노트는 topicId만 바꾼다 (편집 중인 내용을 덮지 않는다).
 */
export function useMoveNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ noteId, topicId }: MoveNoteInput) => moveNote(noteId, topicId),
    onSuccess: (moved) => afterNoteMoved(qc, moved),
  })
}

/** 노트를 다른 주제로 옮긴 뒤 (그 노트의 키워드가 다른 주제로 간다) */
export function afterNoteMoved(qc: QueryClient, moved: Note) {
  qc.setQueryData<Note>(keys.note(moved.id), (note) =>
    note ? { ...note, topicId: moved.topicId } : note,
  )
  // version은 그대로지만 근거의 주제가 바뀌어 BE가 다시 분석한다.
  void qc.invalidateQueries({ queryKey: keys.noteAnalysis(moved.id) })
  void qc.invalidateQueries({ queryKey: keys.graph })
  void qc.invalidateQueries({ queryKey: keys.noteLists })
  void qc.invalidateQueries({ queryKey: keys.topics })
  // 추천의 근거 노트 주제가 바뀐다 ("발견"의 묶음, 그래프의 주제 쌍)
  void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  void qc.invalidateQueries({ queryKey: keys.bridges })
  // 옮긴 노트는 새 최상위 주제의 수강 학기를 따른다 (알림의 문구와 표시가 달라진다)
  void qc.invalidateQueries({ queryKey: keys.reminders })
  void refreshGalaxy(qc, 'noteMoved')
}

export function useDeleteNote() {
  const qc = useQueryClient()
  const recommendTrigger = useRecommendTrigger()
  return useMutation({
    mutationFn: (noteId: string) => deleteNote(noteId),
    onSuccess: (_, noteId) => {
      // 지운 노트에 남은 추천 타이머가 요청하지 않게 한다
      recommendTrigger.forget(noteId)
      afterNoteDeleted(qc, noteId)
    },
  })
}

/** 노트를 지운 뒤 (그 노트에서만 나온 키워드가 없어진다) */
export function afterNoteDeleted(qc: QueryClient, noteId: string) {
  qc.removeQueries({ queryKey: keys.note(noteId) })
  qc.removeQueries({ queryKey: keys.noteAnalysis(noteId) })
  // 노트별 추천 카드는 세션 내내 메모리에 두므로, 지운 노트의 것은 함께 버린다
  qc.removeQueries({ queryKey: keys.recommendationJob(noteId) })
  qc.removeQueries({ queryKey: keys.recommendationDeck(noteId) })
  void qc.invalidateQueries({ queryKey: keys.graph })
  void qc.invalidateQueries({ queryKey: keys.noteLists })
  void qc.invalidateQueries({ queryKey: keys.topics })
  void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  void qc.invalidateQueries({ queryKey: keys.bridges })
  void refreshGalaxy(qc, 'noteDeleted')
}

// --- 연결한 노트 (docs #63, 팀 확인 전 제안) ---

/** 분석이 도는 동안 진행 현황을 다시 받는 간격 */
export const ANALYSIS_PROGRESS_POLL_MS = 3000

/**
 * 분석 진행 현황 (GET /analysis/progress — src/api/analysis.ts). connections_home과 folder_link가 모두 꺼진 계정은 404라
 * 둘 중 하나가 켜져 있을 때만 요청한다. 대기·진행 중인 노트가 있는 동안에만 다시 받고, 모두 끝나면 멈춘다.
 */
export function analysisProgressOptions(features: Features | undefined) {
  return {
    queryKey: keys.analysisProgress,
    queryFn: ({ signal }: { signal: AbortSignal }) => getAnalysisProgress(signal),
    enabled: canUseAnalysisBatch(features),
    staleTime: 0,
    retry: false,
    refetchInterval: (query: { state: { data: AnalysisProgress | undefined } }) => {
      const progress = query.state.data
      return progress && isAnalysisBusy(progress) ? ANALYSIS_PROGRESS_POLL_MS : false
    },
  } satisfies QueryObserverOptions<
    AnalysisProgress,
    Error,
    AnalysisProgress,
    AnalysisProgress,
    readonly string[]
  >
}

export function useAnalysisProgress(features: Features | undefined) {
  return useQuery(analysisProgressOptions(features))
}

/** 화면에 보이는 분석 비율의 분모와 분자: analyzedCount / (noteCount - excludedCount). 분모가 0이면 total이 0이다 */
export const analysisRatio = analysisCounts

/** 일괄 접수가 끝났다: 돌려준 진행 현황을 바로 캐시에 넣는다(대기·진행 중이 있으면 useAnalysisProgress가 이어서 다시 받는다) */
export function afterAnalysisBatchRequested(qc: QueryClient, batch: AnalysisBatch) {
  qc.setQueryData(keys.analysisProgress, batch.progress)
}

/**
 * 노트를 한꺼번에 분석 대기열에 넣는다. noteIds가 없으면 분석되지 않은 노트 전부다.
 * 404면 이 계정의 플래그가 꺼졌을 수 있어 기능 플래그를 다시 받는다 (503 AI_UNAVAILABLE이면 접수되지 않았다)
 */
export function requestAnalysisBatchOptions(
  qc: QueryClient,
): MutationOptions<AnalysisBatch, Error, string[] | undefined> {
  return {
    mutationFn: (noteIds) => requestAnalysisBatch(noteIds),
    retry: false,
    onSuccess: (batch) => afterAnalysisBatchRequested(qc, batch),
    onError: (e) => {
      if (isApiError(e, 'NOT_FOUND')) void qc.invalidateQueries({ queryKey: keys.features })
    },
  }
}

export function useRequestAnalysisBatch() {
  const qc = useQueryClient()
  return useMutation(requestAnalysisBatchOptions(qc))
}

/** 노트가 들고 나는 일(예시 노트, 연결 동기화·끊기)이 끝난 뒤 다시 받는 것 */
function refreshAfterNotesChanged(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: keys.topics })
  void qc.invalidateQueries({ queryKey: keys.noteLists })
  void qc.invalidateQueries({ queryKey: keys.analysisProgress })
  void qc.invalidateQueries({ queryKey: keys.openRecommendations })
  void qc.invalidateQueries({ queryKey: keys.graph })
  void qc.invalidateQueries({ queryKey: keys.bridges })
  void refreshGalaxy(qc, 'noteDeleted')
}

/** 예시 노트를 넣은 뒤. 넣기는 분석 작업을 만들지 않으므로 화면이 이어서 일괄 접수를 보낸다 */
export function afterExampleNotesInstalled(qc: QueryClient) {
  refreshAfterNotesChanged(qc)
}

/** 예시 노트 넣기. connections_home이 꺼진 계정은 404라 그때는 기능 플래그를 다시 받는다 */
export function installExampleNotesOptions(
  qc: QueryClient,
): MutationOptions<ExampleNotes, Error, void> {
  return {
    mutationFn: () => installExampleNotes(),
    retry: false,
    onSuccess: () => afterExampleNotesInstalled(qc),
    onError: (e) => {
      if (isApiError(e, 'NOT_FOUND')) void qc.invalidateQueries({ queryKey: keys.features })
    },
  }
}

export function useInstallExampleNotes() {
  const qc = useQueryClient()
  return useMutation(installExampleNotesOptions(qc))
}

/** 예시 노트를 모두 지운 뒤. 지운 노트의 캐시를 버리고 목록·추천·그래프를 다시 받는다 */
export function afterExampleNotesDeleted(qc: QueryClient) {
  qc.removeQueries({ queryKey: keys.notes })
  qc.removeQueries({ queryKey: ['recommendationJob'] })
  qc.removeQueries({ queryKey: ['recommendationDeck'] })
  refreshAfterNotesChanged(qc)
}

export function useDeleteExampleNotes() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => deleteExampleNotes(),
    retry: false,
    onSuccess: () => afterExampleNotesDeleted(qc),
  })
}

/**
 * 폴더 연결 목록 (GET /note-links). 플래그를 보지 않는 조회라 folder_link가 꺼진 계정도 읽는다(만든 적이 없으면 빈 목록).
 * enabled는 화면이 이 목록이 필요할 때다
 */
export function useNoteLinks(enabled = true) {
  return useQuery({
    queryKey: keys.noteLinks,
    queryFn: ({ signal }) => listNoteLinks(signal),
    enabled,
    staleTime: 0,
  })
}

/** 연결 하나를 목록에 반영한다 (만들기·동기화 끝내기가 돌려준 값) */
function upsertNoteLink(qc: QueryClient, link: NoteLink) {
  qc.setQueryData<NoteLink[]>(keys.noteLinks, (prev) => {
    if (!prev) return prev
    return prev.some((l) => l.id === link.id)
      ? prev.map((l) => (l.id === link.id ? link : l))
      : [...prev, link]
  })
}

/** 연결 만들기. folder_link가 꺼진 계정은 404, 11개째는 409 NOTE_LINK_LIMIT_EXCEEDED다 */
export function createNoteLinkOptions(
  qc: QueryClient,
): MutationOptions<NoteLink, Error, NoteLinkCreate> {
  return {
    mutationFn: (input) => createNoteLink(input),
    retry: false,
    onSuccess: (link) => {
      upsertNoteLink(qc, link)
      void qc.invalidateQueries({ queryKey: keys.noteLinks })
    },
    onError: (e) => {
      if (isApiError(e, 'NOT_FOUND')) void qc.invalidateQueries({ queryKey: keys.features })
    },
  }
}

export function useCreateNoteLink() {
  const qc = useQueryClient()
  return useMutation(createNoteLinkOptions(qc))
}

/** 연결을 끊은 뒤: 연결 목록과, 노트를 지웠으면(delete) 노트·추천·그래프를 다시 받고 남겼으면(keep) 노트의 연결 표시를 다시 받는다 */
export function afterNoteLinkDeleted(qc: QueryClient, notes: NoteLinkNotes) {
  void qc.invalidateQueries({ queryKey: keys.noteLinks })
  if (notes === 'delete') qc.removeQueries({ queryKey: keys.notes })
  else void qc.invalidateQueries({ queryKey: keys.notes })
  refreshAfterNotesChanged(qc)
}

export function useDeleteNoteLink() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ linkId, notes }: { linkId: string; notes: NoteLinkNotes }) =>
      deleteNoteLink(linkId, notes),
    retry: false,
    onSuccess: (_, { notes }) => afterNoteLinkDeleted(qc, notes),
  })
}

/** 동기화를 시작한다. 진행 중이던 동기화는 새것으로 바뀐다 */
export function useStartNoteLinkSync() {
  return useMutation<NoteLinkSync, Error, string>({
    mutationFn: (linkId) => startNoteLinkSync(linkId),
    retry: false,
  })
}

/** 파일 묶음을 보낸다. 묶음마다 노트가 만들어지거나 바뀌므로 끝낼 때 한꺼번에 다시 받는다 */
export function useSendNoteLinkSyncFiles() {
  return useMutation<
    NoteLinkSyncFileResults,
    Error,
    { linkId: string; syncId: string; files: NoteLinkSyncFile[] }
  >({
    mutationFn: ({ linkId, syncId, files }) => sendNoteLinkSyncFiles(linkId, syncId, files),
    retry: false,
  })
}

/** 동기화를 끝낸 뒤: 갱신된 연결을 목록에 넣고 노트·주제·분석 현황을 다시 받는다. 분석은 화면이 이어서 일괄 접수를 보낸다 */
export function afterNoteLinkSyncFinished(qc: QueryClient, link: NoteLink) {
  upsertNoteLink(qc, link)
  void qc.invalidateQueries({ queryKey: keys.noteLinks })
  void qc.invalidateQueries({ queryKey: keys.notes })
  refreshAfterNotesChanged(qc)
}

export function useFinishNoteLinkSync() {
  const qc = useQueryClient()
  return useMutation<NoteLink, Error, { linkId: string; syncId: string }>({
    mutationFn: ({ linkId, syncId }) => finishNoteLinkSync(linkId, syncId),
    retry: false,
    onSuccess: (link) => afterNoteLinkSyncFinished(qc, link),
  })
}

/** 내 노트를 zip으로 받는다. 저장은 화면이 한다 (파일 이름은 응답에 있다) */
export function useExportAccountNotes() {
  return useMutation<BlobResponse, Error, { includeLinked: boolean }>({
    mutationFn: ({ includeLinked }) => exportAccountNotes(includeLinked),
    retry: false,
  })
}

/** 탈퇴가 끝난 뒤: 서버가 쿠키를 만료시켰으므로 메모리의 토큰과 캐시를 지운다 (AuthGate의 accountDeleted가 부르고 로그인 화면으로 보낸다) */
export function afterAccountDeleted(qc: QueryClient) {
  setSession(null)
  qc.clear()
}

/**
 * 탈퇴 요청. confirm은 사용자가 확인 창에 직접 입력한 값이다 (되돌릴 수 없다).
 * 성공하면 onDeleted(세션 정리)를 부른다. mutate() 단위 콜백과 달리 요청 중에 창이 내려가도 불린다
 */
export function useDeleteAccount(onDeleted: () => void) {
  return useMutation(deleteAccountOptions(onDeleted))
}

export function deleteAccountOptions(onDeleted: () => void): MutationOptions<void, Error, string> {
  return {
    mutationFn: (confirm) => deleteAccount(confirm),
    onSuccess: () => onDeleted(),
    retry: false,
  }
}

// --- 가져오기 변환 (PDF 텍스트, docs #63, 팀 확인 전 제안) ---

/** 변환 작업을 다시 받는 간격 */
export const CONVERSION_POLL_MS = 1500
/** 상태 조회가 이만큼 연달아 실패하면 더 기다리지 않고 알린다 (한 번의 실패는 넘긴다) */
export const CONVERSION_POLL_FAILURES = 3

/** 상태 조회를 더 이어 봐야 소용없는가: 작업이 없거나(NOT_FOUND) 연달아 여러 번 실패했다 */
export function conversionPollGaveUp(error: unknown, failures: number): boolean {
  return error != null && (isApiError(error, 'NOT_FOUND') || failures >= CONVERSION_POLL_FAILURES)
}

/** 변환 작업 상태를 다시 받을 간격. 끝났거나 포기했으면 false */
export function conversionRefetchInterval(query: {
  state: { data: ConversionJob | undefined; error: unknown; fetchFailureCount: number }
}): number | false {
  const { data, error, fetchFailureCount } = query.state
  if (data?.status !== 'queued' && data?.status !== 'running') return false
  return conversionPollGaveUp(error, fetchFailureCount) ? false : CONVERSION_POLL_MS
}

/** 이 서버가 파일 변환을 시작할 수 있을 때만 입구를 낸다 (GET /features의 conversionEnabled) */
export function canImportFiles(features: Features | undefined): boolean {
  return isConversionEnabled(features)
}

/**
 * 파일 올리기 → 변환 시작을 한 번에 한다. 반환한 작업을 useConversion으로 이어서 본다.
 * handwritten은 true일 때만 서버에 보낸다(startConversion). 끝나면 사용량(useConversionUsage)을 다시 받는다
 */
export function useStartConversionFromFile() {
  return useMutation(startConversionFromFileOptions(useQueryClient()))
}

export type StartConversionFromFileInput = {
  file: Blob
  filename?: string
  idempotencyKey: string
  handwritten?: boolean
}

export function startConversionFromFileOptions(
  qc: QueryClient,
): MutationOptions<
  { receipt: UploadReceipt; job: ConversionJob },
  Error,
  StartConversionFromFileInput
> {
  return {
    mutationFn: async ({ file, filename, idempotencyKey, handwritten }) => {
      const receipt = await uploadSourceFile(file, filename)
      try {
        return { receipt, job: await startConversion(receipt.fileId, idempotencyKey, handwritten) }
      } catch (e) {
        // 변환을 시작하지 못했으면 올린 원본을 남기지 않는다 (지우기가 실패해도 시작 실패를 알린다)
        await deleteSourceFile(receipt.fileId).catch(() => {})
        throw e
      }
    },
    retry: false,
    // 시작하면 쪽을 잡아 두고, 한도 오류(409)여도 서버가 말한 사용량이 화면의 것과 다를 수 있다. 성공·실패 모두 사용량을 다시 받는다
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.conversionUsage }),
  }
}

/** 변환 작업 상태 조회 설정. 끝나기(succeeded·failed·cancelled) 전까지 다시 받는다 */
export function conversionQuery(conversionId: string | null) {
  return {
    queryKey: keys.conversion(conversionId ?? ''),
    queryFn: ({ signal }: { signal: AbortSignal }) => getConversion(conversionId as string, signal),
    enabled: conversionId !== null,
    staleTime: 0,
    retry: false as const,
    refetchInterval: conversionRefetchInterval,
  }
}

/**
 * 변환 작업 상태. 필기 변환 작업이 끝나면(성공·실패·취소) 쪽 수가 정산되므로 사용량(useConversionUsage)도 다시 받는다
 * (플래그가 꺼진 계정은 사용량 쿼리가 없어 아무 요청도 나가지 않는다)
 */
export function useConversion(conversionId: string | null) {
  const qc = useQueryClient()
  const query = useQuery<ConversionJob>(conversionQuery(conversionId))
  const status = query.data?.status
  const handwritten = query.data?.handwritten === true
  const settled = status === 'succeeded' || status === 'failed' || status === 'cancelled'
  useEffect(() => {
    if (handwritten && settled) void qc.invalidateQueries({ queryKey: keys.conversionUsage })
  }, [qc, handwritten, settled])
  return query
}

/** 이번 달 필기 변환 쪽 수 조회 설정. features는 useFeatures의 data다 */
export function conversionUsageOptions(
  features: Features | undefined,
): QueryObserverOptions<ConversionUsage, Error, ConversionUsage | undefined> {
  const enabled = isConvertHandwritingEnabled(features)
  return {
    queryKey: keys.conversionUsage,
    queryFn: ({ signal }) => getConversionUsage(signal),
    enabled,
    // 꺼진 계정에 캐시가 남아 있으면(세션 중에 플래그가 꺼짐) 값을 주지 않는다
    select: enabled ? undefined : () => undefined,
    // 서버가 요청마다 마감 지난 작업을 정산해 답한다(캐시 없음). 오래 두지 않는다
    staleTime: 0,
    retry: false,
  }
}

/**
 * 이번 달 필기 변환 쪽 수와 한도 (GET /conversion-usage — src/api/conversions.ts). 이 계정에 convertHandwritingEnabled가 켜져 있을 때만
 * 요청한다. 꺼져 있거나 아직 받지 못했으면(useFeatures가 받는 중이거나 실패) 요청이 나가지 않고 data도 없다(꺼진 계정은 404라서).
 * 변환 시작·확정·취소와 필기 변환 작업이 끝날 때 다시 받는다. 남은 쪽 수는 limitPages - usedPages - pendingPages(0 미만은 0)이고 limitPages가 0이면 한도가 없다.
 * externalProvider가 없으면 서버가 필기 변환을 받지 않는 상태라 필기 여부를 묻지 않는다
 */
export function useConversionUsage() {
  return useQuery(conversionUsageOptions(useFeatures().data))
}

/** 올린 원본 파일 조회 설정 (GET /source-files/{fileId}). fileId가 없으면 요청하지 않는다. 내용은 바뀌지 않아 다시 받지 않는다 */
export function sourceFileQuery(fileId: string | null) {
  return {
    queryKey: keys.sourceFile(fileId ?? ''),
    queryFn: ({ signal }: { signal: AbortSignal }) => downloadSourceFile(fileId as string, signal),
    enabled: fileId !== null,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false as const,
  }
}

/** 확인 화면이 보일 원본 파일. 받은 Blob은 화면이 URL.createObjectURL로 쓰고 닫을 때 revoke한다 */
export function useSourceFile(fileId: string | null) {
  return useQuery<BlobResponse>(sourceFileQuery(fileId))
}

/** 끝난 변환의 결과 조회 설정. 작업이 succeeded일 때만 요청한다 */
export function conversionResultQuery(conversionId: string | null, job: ConversionJob | undefined) {
  return {
    queryKey: keys.conversionResult(conversionId ?? ''),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getConversionResult(conversionId as string, signal),
    enabled: conversionId !== null && job?.status === 'succeeded',
    staleTime: Infinity,
    retry: false as const,
  }
}

export function useConversionResult(conversionId: string | null, job: ConversionJob | undefined) {
  return useQuery<ConversionResult>(conversionResultQuery(conversionId, job))
}

/** 변환 결과로 노트를 만든다. 만든 노트는 직접 쓴 노트와 같고, 이어서 노트 목록과 주제를 다시 받는다 */
export function useConfirmConversion() {
  return useMutation(confirmConversionOptions(useQueryClient()))
}

export function confirmConversionOptions(
  qc: QueryClient,
): MutationOptions<
  ConversionConfirmed,
  Error,
  { conversionId: string; input: ConversionConfirmation }
> {
  return {
    mutationFn: ({ conversionId, input }) => confirmConversion(conversionId, input),
    retry: false,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.topics })
      void qc.invalidateQueries({ queryKey: keys.noteLists })
      void qc.invalidateQueries({ queryKey: keys.analysisProgress })
      // 쪽 수는 작업이 끝날 때 센다. 확정해도 달라지지 않지만 화면이 열려 있는 동안 늦게 정산된 값을 다시 받는다
      void qc.invalidateQueries({ queryKey: keys.conversionUsage })
    },
  }
}

/** 진행 중인 변환을 취소한다 */
export function useCancelConversion() {
  return useMutation(cancelConversionOptions(useQueryClient()))
}

export function cancelConversionOptions(qc: QueryClient): MutationOptions<void, Error, string> {
  return {
    mutationFn: (conversionId) => cancelConversion(conversionId),
    retry: false,
    onSuccess: (_, conversionId) => {
      // 취소하면 잡아 둔 쪽을 돌려받는다
      void qc.invalidateQueries({ queryKey: keys.conversionUsage })
      return qc.invalidateQueries({ queryKey: keys.conversion(conversionId) })
    },
  }
}
