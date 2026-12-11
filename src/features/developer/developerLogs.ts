import type {
  DeveloperAnalysisJob,
  DeveloperAnalysisJobSummary,
  DeveloperJobListParams,
  DeveloperJobStatus,
} from '../../api/developer'

export type DeveloperPeriod = '1h' | '24h' | '7d' | 'all'
export const DEVELOPER_PAGE_SIZE = 50
export const isDeveloperLogsPath = (path: string) => path === '/dev/logs' || path === '/dev/logs/'

export function developerListParams(
  status: DeveloperJobStatus | 'all',
  period: DeveloperPeriod,
  anchor: string,
  cursor: string | null,
  noteId: string | null = null,
): DeveloperJobListParams {
  const hours = period === '1h' ? 1 : period === '24h' ? 24 : period === '7d' ? 168 : null
  return {
    status: status === 'all' ? undefined : status,
    from:
      hours === null ? undefined : new Date(Date.parse(anchor) - hours * 3_600_000).toISOString(),
    to: cursor ?? anchor,
    limit: DEVELOPER_PAGE_SIZE,
    noteId: noteId ?? undefined,
  }
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** 노트 거르기 입력. 서버는 정규 UUID가 아니면 400이라 보내기 전에 거른다. 맞으면 소문자로 돌려준다 */
export function parseNoteIdFilter(value: string): string | null {
  const v = value.trim()
  return UUID_RE.test(v) ? v.toLowerCase() : null
}
export function filterDeveloperJobs(jobs: readonly DeveloperAnalysisJobSummary[], query: string) {
  const q = query.trim().normalize('NFC').toLowerCase()
  return jobs.filter((j) =>
    [j.id, j.noteId, j.noteTitle ?? '', j.user.id, j.user.email ?? ''].some((s) =>
      s.normalize('NFC').toLowerCase().includes(q),
    ),
  )
}
export function developerStats(jobs: readonly DeveloperAnalysisJobSummary[]) {
  const durations = jobs.flatMap((j) => (j.durationMs === null ? [] : [j.durationMs]))
  return {
    total: jobs.length,
    succeeded: jobs.filter((j) => j.status === 'succeeded').length,
    failed: jobs.filter((j) => j.status === 'failed').length,
    pending: jobs.filter((j) => j.status === 'pending').length,
    running: jobs.filter((j) => j.status === 'running').length,
    averageMs: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
    maxMs: durations.length ? Math.max(...durations) : null,
  }
}
export const durationText = (ms: number | null) =>
  ms === null ? '—' : `${(ms / 1000).toFixed(1)}초`
export const timeText = (value: string | null) =>
  value === null
    ? '—'
    : new Date(value).toLocaleString('ko-KR', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
export function failureStage(job: DeveloperAnalysisJob) {
  return job.status === 'failed' ? (job.stages.findLast((s) => !s.completed) ?? null) : null
}

/** API는 createdAt 상한을 제외하므로 from과 같은 경계로 더 요청하면 유효하지 않다. */
export function nextDeveloperCursor(
  jobs: readonly DeveloperAnalysisJobSummary[],
  from: string | undefined,
): string | null {
  const last = jobs.at(-1)
  if (jobs.length !== DEVELOPER_PAGE_SIZE || !last) return null
  if (!from) return last.createdAt
  const milliseconds = Date.parse(last.createdAt) - Date.parse(from)
  // Java Instant는 밀리초 미만을 줄 수 있다. JS Date에서 잘린 부분도 비교한다.
  const subMilliseconds = (value: string) =>
    (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(9, '0').slice(3, 9)
  return milliseconds > 0 ||
    (milliseconds === 0 && subMilliseconds(last.createdAt) > subMilliseconds(from))
    ? last.createdAt
    : null
}

/**
 * paused도 아직 권한·내용을 재확인하지 못한 상태다. 캐시가 있어도 표시하지 않는다.
 * keepShown이면(진행 중 작업을 자동 갱신하는 동안) 다시 받는 중에도 이미 보인 기록을 그대로 둔다.
 */
export function developerQueryLoading(
  query: {
    isPending: boolean
    fetchStatus: 'idle' | 'fetching' | 'paused'
  },
  keepShown = false,
): boolean {
  if (query.isPending || query.fetchStatus === 'paused') return true
  return query.fetchStatus === 'fetching' && !keepShown
}
