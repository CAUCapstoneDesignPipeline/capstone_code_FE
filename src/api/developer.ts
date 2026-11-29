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
