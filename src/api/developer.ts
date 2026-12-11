// docs main 9c6cb86: DeveloperAnalysisJobList / DeveloperAnalysisJob / DeveloperAnalysisStage.
// docs #106(9362a9f): noteId 필터, noteTitle, link(DeveloperLinkRun), cards(DeveloperJobCard), 비슷한 개념 실행의 시각.
// 새 필드는 모두 선택이라 옛 서버 응답(필드 없음)도 그대로 받는다.
// 기존 생성 타입을 일괄 갱신하지 않고 Galaxy API처럼 공개 계약의 타입을 이곳에 둔다.
import { request } from './client'

export type DeveloperJobStatus = 'pending' | 'running' | 'succeeded' | 'failed'
export interface DeveloperAnalysisJobSummary {
  id: string
  user: { id: string; email: string | null }
  noteId: string
  /** 요청 노트의 지금 제목. 요청한 개발자 자신의 노트가 아니면 null, 필드가 없으면 옛 서버다 */
  noteTitle?: string | null
  noteVersion: number
  status: DeveloperJobStatus
  lifecycleState: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'superseded' | null
  failureCode: string | null
  attempt: number
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
}
export interface DeveloperAnalysisStage {
  stageKey: string
  operation: string
  attempts: number
  durationMs: number
  completed: boolean
  createdAt: string
}
/** 비슷한 개념 추천 흐름이 한 분석 작업에서 어떻게 끝났는지 (docs #55, 팀 확인 전 제안). 문단·근거·카드 내용은 오지 않는다 */
export interface DeveloperAnalogyRun {
  /**
   * queued 줄에서 기다린다 · running 돌고 있다 (docs #69, 제안. 이 둘이면 reason은 null, 숫자는 0) ·
   * completed 끝까지 돌았다 · partial 도중에 멈췄다(카드는 저장) · skipped 시작하지 않았다 · failed 오류로 카드 없이 끝났다
   */
  status: 'queued' | 'running' | 'completed' | 'partial' | 'skipped' | 'failed'
  /** completed·queued·running이면 null. 그 밖에는 이유 코드(TIME_BUDGET · AI_UNAVAILABLE · NO_PARAGRAPHS · NO_CANDIDATES · CARD_LIMIT · YIELDED · SUPERSEDED · DISABLED · TIMEOUT · INVALID_RESPONSE · UNAVAILABLE · INPUT_LIMIT · PROFILE · AUTHENTICATION · CONFIGURATION · INTERNAL) */
  reason: string | null
  /** 질의로 쓴 문단 수 */
  queries: number
  /** 견준 후보 문단 수 */
  candidates: number
  /** 대응 작성을 부른 횟수 (최대 6) */
  attempts: number
  /** 검사를 통과해 저장한 카드 수 (최대 3) */
  cards: number
  durationMs: number
  /** AI가 알려 준 토큰 합. 알 수 없으면 필드가 없다 */
  inputTokens?: number
  outputTokens?: number
  /** 이 작업이 저장한 비슷한 개념 카드에 남은 피드백 기록 수 */
  feedback?: { understood: number; known: number; confused: number }
  /** 줄에 들어간 시각. 필드가 없으면 옛 서버다 */
  queuedAt?: string
  /** 시작하지 않았으면 null */
  startedAt?: string | null
  /** 끝나지 않았으면 null */
  finishedAt?: string | null
}
/** 연결형 카드 실행 기록 (docs #92·#105). 끝나기 전에는 queued·running이고 수는 그때까지 센 값이다 */
export interface DeveloperLinkRun {
  status: 'queued' | 'running' | 'completed' | 'partial' | 'skipped' | 'failed'
  /** queued·running·completed이면 null */
  reason: string | null
  queuedAt: string
  startedAt: string | null
  finishedAt: string | null
  /** 이 노트에서 뽑은 개념 문장 수 */
  sentences: number
  /** 선별에 보낸 후보 쌍 수 */
  candidates: number
  /** 선별이 useful로 답한 쌍 수 */
  useful: number
  /** 카드 만들기를 부른 횟수 */
  attempts: number
  cards: number
  held: number
  known: number
  heldReasons: Record<string, number>
  inputTokens?: number
  outputTokens?: number
  /** 카드 만들기를 부른 시각, 부른 순 */
  calls: string[]
}
/** 작업이 저장한 카드 한 장. 요청한 개발자 자신의 노트일 때만 온다 */
export interface DeveloperJobCard {
  kind: 'conclusion' | 'analogy' | 'link'
  /** 짝 노트의 지금 제목. 짝이 없거나 지워졌으면 null */
  otherNoteTitle: string | null
  /** 결론(비슷한 개념이면 공통 발상)의 앞 80자 */
  conclusion: string
  createdAt: string
}
export interface DeveloperAnalysisJob extends DeveloperAnalysisJobSummary {
  extractor: string
  deadline: string | null
  stages: DeveloperAnalysisStage[]
  inputs: { noteId: string; factsCacheHit: boolean | null }[]
  results: {
    total: number
    recommendable: number
    feedback: { understood: number; known: number; confused: number }
  }
  /** 비슷한 개념 추천 흐름을 따져 본 작업에만 온다. 플래그를 끈 뒤에도 온다 */
  analogy?: DeveloperAnalogyRun
  /** 연결형 카드 실행을 줄에 넣은 작업에만 온다 */
  link?: DeveloperLinkRun
  /** 이 작업이 저장한 카드. 다른 사용자의 노트이면 필드가 없다 */
  cards?: DeveloperJobCard[]
}
export interface DeveloperJobListParams {
  status?: DeveloperJobStatus
  from?: string
  to?: string
  limit?: number
  /** 이 노트(요청 노트)의 작업만. 정규 UUID가 아니면 서버가 400 */
  noteId?: string
}
export function listDeveloperAnalysisJobs(params: DeveloperJobListParams, signal?: AbortSignal) {
  return request<{ jobs: DeveloperAnalysisJobSummary[] }>('GET', '/developer/analysis-jobs', {
    query: {
      status: params.status,
      from: params.from,
      to: params.to,
      limit: params.limit?.toString(),
      noteId: params.noteId,
    },
    signal,
  })
}
export function getDeveloperAnalysisJob(jobId: string, signal?: AbortSignal) {
  return request<DeveloperAnalysisJob>(
    'GET',
    `/developer/analysis-jobs/${encodeURIComponent(jobId)}`,
    { signal },
  )
}
