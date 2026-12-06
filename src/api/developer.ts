// docs main 9c6cb86: DeveloperAnalysisJobList / DeveloperAnalysisJob / DeveloperAnalysisStage.
// 기존 생성 타입을 일괄 갱신하지 않고 Galaxy API처럼 공개 계약의 타입을 이곳에 둔다.
import { request } from './client'

export type DeveloperJobStatus = 'pending' | 'running' | 'succeeded' | 'failed'
export interface DeveloperAnalysisJobSummary {
  id: string
  user: { id: string; email: string | null }
  noteId: string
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
}
export interface DeveloperJobListParams {
  status?: DeveloperJobStatus
  from?: string
  to?: string
  limit?: number
}
export function listDeveloperAnalysisJobs(params: DeveloperJobListParams, signal?: AbortSignal) {
  return request<{ jobs: DeveloperAnalysisJobSummary[] }>('GET', '/developer/analysis-jobs', {
    query: {
      status: params.status,
      from: params.from,
      to: params.to,
      limit: params.limit?.toString(),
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
