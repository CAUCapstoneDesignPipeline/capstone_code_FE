import { expect, it } from 'vitest'
import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query'
import {
  developerListParams,
  developerQueryLoading,
  nextDeveloperCursor,
  developerStats,
  filterDeveloperJobs,
  failureStage,
  durationText,
  isDeveloperLogsPath,
} from './developerLogs'
import type { DeveloperAnalysisJob, DeveloperAnalysisJobSummary } from '../../api/developer'

const job = (
  id: string,
  status: DeveloperAnalysisJobSummary['status'],
  durationMs: number | null,
): DeveloperAnalysisJobSummary => ({
  id,
  status,
  durationMs,
  user: { id: 'user-1', email: 'developer@example.test' },
  noteId: 'note-1',
  noteVersion: 2,
  lifecycleState: null,
  failureCode: status === 'failed' ? 'TIMEOUT' : null,
  attempt: 1,
  createdAt: '2026-11-29T00:00:00Z',
  startedAt: null,
  finishedAt: null,
})
it('개발자 화면 경로만 고른다', () => {
  expect(isDeveloperLogsPath('/dev/logs')).toBe(true)
  expect(isDeveloperLogsPath('/dev/logs/')).toBe(true)
  expect(isDeveloperLogsPath('/dev/logs-other')).toBe(false)
  expect(isDeveloperLogsPath('/')).toBe(false)
})
it('기간은 고정된 조회 시각 기준이고 다음 페이지는 createdAt 상한 제외다', () => {
  expect(developerListParams('failed', '24h', '2026-11-29T00:00:00.000Z', null)).toEqual({
    status: 'failed',
    from: '2026-11-28T00:00:00.000Z',
    to: '2026-11-29T00:00:00.000Z',
    limit: 50,
  })
  expect(
    developerListParams('all', 'all', '2026-11-29T00:00:00.000Z', '2026-11-20T00:00:00Z'),
  ).toEqual({ from: undefined, status: undefined, to: '2026-11-20T00:00:00Z', limit: 50 })
})
it('사용자 이메일·노트·작업 id를 현재 페이지에서 검색한다', () => {
  const jobs = [job('task-123', 'failed', 0)]
  for (const q of [' EXAMPLE.TEST ', 'note-1', 'TASK-123', 'user-1'])
    expect(filterDeveloperJobs(jobs, q)).toEqual(jobs)
  expect(filterDeveloperJobs(jobs, '없음')).toEqual([])
})
it('완료 소요가 있는 작업만 평균내고 null과 0을 구분한다', () => {
  expect(
    developerStats([job('a', 'pending', null), job('b', 'succeeded', 0), job('c', 'failed', 2000)]),
  ).toEqual({
    total: 3,
    succeeded: 1,
    failed: 1,
    pending: 1,
    running: 0,
    averageMs: 1000,
    maxMs: 2000,
  })
  expect(durationText(null)).toBe('—')
  expect(durationText(0)).toBe('0.0초')
  expect(developerStats([]).averageMs).toBeNull()
})
it('실패 작업의 마지막 미완료 단계만 실패 위치로 표시한다', () => {
  const detail = {
    ...job('a', 'failed', null),
    stages: [
      {
        stageKey: 'first',
        operation: 'EXTRACT',
        attempts: 1,
        durationMs: 100,
        completed: true,
        createdAt: '',
      },
      {
        stageKey: 'last',
        operation: 'FACTS',
        attempts: 3,
        durationMs: 0,
        completed: false,
        createdAt: '',
      },
    ],
  } as DeveloperAnalysisJob
  expect(failureStage(detail)?.operation).toBe('FACTS')
  expect(failureStage({ ...detail, status: 'running' })).toBeNull()
  expect(failureStage({ ...detail, stages: [] })).toBeNull()
})

it('페이지의 마지막 createdAt이 하한과 같으면 다음 페이지를 요청하지 않는다', () => {
  const jobs = Array.from({ length: 50 }, (_, i) => job(`job-${i}`, 'succeeded', 0))
  expect(nextDeveloperCursor(jobs, '2026-11-29T00:00:00.000Z')).toBeNull()
  expect(nextDeveloperCursor(jobs, '2026-11-28T00:00:00.000Z')).toBe('2026-11-29T00:00:00Z')
  expect(nextDeveloperCursor(jobs.slice(0, 49), undefined)).toBeNull()
})

it('캐시가 있는 비활성 조회를 오프라인에서 다시 열 때 이전 로그를 표시하지 않는다', () => {
  const qc = new QueryClient()
  const queryKey = ['developer', 'fixture', 'jobs']
  qc.setQueryData(queryKey, { jobs: [job('private-old', 'succeeded', 0)] })
  const options = { queryKey, queryFn: async () => ({ jobs: [] }), staleTime: 0, gcTime: 0 }
  const observer = new QueryObserver(qc, { ...options, enabled: false })
  const unsubscribe = observer.subscribe(() => {})
  try {
    onlineManager.setOnline(false)
    observer.setOptions({ ...options, enabled: true })
    const result = observer.getCurrentResult()
    expect(result.status).toBe('success')
    expect(result.fetchStatus).toBe('paused')
    expect(result.isFetching).toBe(false)
    expect(developerQueryLoading(result)).toBe(true)
  } finally {
    unsubscribe()
    qc.clear()
    onlineManager.setOnline(true)
  }
})

it('BE의 밀리초 미만 createdAt도 날짜 하한보다 뒤면 다음 페이지 경계로 유지한다', () => {
  const jobs = Array.from({ length: 50 }, (_, i) => ({
    ...job(`job-${i}`, 'succeeded', 0),
    createdAt: '2026-11-29T00:00:00.000900Z',
  }))
  expect(nextDeveloperCursor(jobs, '2026-11-29T00:00:00.000Z')).toBe('2026-11-29T00:00:00.000900Z')
  expect(nextDeveloperCursor(jobs, '2026-11-29T00:00:00.001Z')).toBeNull()
})
