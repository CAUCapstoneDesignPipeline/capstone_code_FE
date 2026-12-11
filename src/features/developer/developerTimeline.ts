import type { Query } from '@tanstack/react-query'
import type {
  DeveloperAnalogyRun,
  DeveloperAnalysisJob,
  DeveloperAnalysisJobSummary,
  DeveloperAnalysisStage,
  DeveloperJobCard,
  DeveloperLinkRun,
} from '../../api/developer'
import { failureStage } from './developerLogs'

type RunStatus = DeveloperAnalogyRun['status'] | DeveloperLinkRun['status']

/** 비슷한 개념·연결형 실행의 상태 글. 작업의 상태와 따로다(실행이 실패해도 작업은 성공일 수 있다) */
const RUN_STATUS_TEXT: Record<RunStatus, string> = {
  queued: '대기',
  running: '실행 중',
  completed: '완료',
  partial: '도중에 멈춤',
  skipped: '건너뜀',
  failed: '실패',
}
/** 서버가 모르는 값을 주면 받은 값을 그대로 보인다 */
export function runStatusText(status: string): string {
  return (RUN_STATUS_TEXT as Record<string, string | undefined>)[status] ?? status
}
export const CARD_KIND_TEXT: Record<DeveloperJobCard['kind'], string> = {
  conclusion: '새로운 지식',
  analogy: '비슷한 개념',
  link: '연결형',
}

const isRunLive = (status: string) => status === 'queued' || status === 'running'
/** 작업이나 그 뒤의 실행(비슷한 개념·연결형)이 아직 끝나지 않았다 */
export function developerJobLive(job: DeveloperAnalysisJob): boolean {
  return (
    job.status === 'pending' ||
    job.status === 'running' ||
    (job.analogy !== undefined && isRunLive(job.analogy.status)) ||
    (job.link !== undefined && isRunLive(job.link.status))
  )
}
export const DETAIL_REFRESH_MS = 3000
export const LIST_REFRESH_MS = 10_000
/** 상세 자동 갱신 간격. 모두 끝났거나 아직 받은 것이 없으면 멈춘다 */
export function detailRefetchInterval(job: DeveloperAnalysisJob | undefined): number | false {
  return job && developerJobLive(job) ? DETAIL_REFRESH_MS : false
}
/** 목록 자동 갱신 간격. 대기·분석 중 작업이 있을 때만 */
export function listRefetchInterval(
  jobs: readonly DeveloperAnalysisJobSummary[] | undefined,
): number | false {
  return jobs?.some((j) => j.status === 'pending' || j.status === 'running')
    ? LIST_REFRESH_MS
    : false
}

/** useQuery의 refetchInterval. 오류가 나면 멈추고(수동 새로 고침은 그대로), 숨겨진 탭에서는 react-query 기본대로 멈춘다 */
export const detailRefetchOption = (query: Query<DeveloperAnalysisJob, Error>) =>
  query.state.error ? false : detailRefetchInterval(query.state.data)
export const listRefetchOption = (query: Query<{ jobs: DeveloperAnalysisJobSummary[] }, Error>) =>
  query.state.error ? false : listRefetchInterval(query.state.data?.jobs)

/** done 지난 일 · live 진행 중 · waiting 아직 오지 않음 · stopped 도중에 멈춤·건너뜀 · failed 실패 */
export type TimelineState = 'done' | 'live' | 'waiting' | 'stopped' | 'failed'
export interface TimelineEntry {
  key: string
  group: 'job' | 'stage' | 'analogy' | 'link' | 'card'
  label: string
  at: string | null
  state: TimelineState
  /**
   * 앞 칸부터 걸린 시간. 실행 둘은 게시 뒤 함께 돌아 앞 칸이 더 늦을 수 있다.
   * 그때는 이 칸보다 이르거나 같은 가장 가까운 앞 칸부터 재고 from에 그 칸 이름을 둔다(바로 앞 칸이면 null)
   */
  since: { ms: number; from: string | null } | null
  stage?: DeveloperAnalysisStage
  call?: { index: number; total: number }
  card?: DeveloperJobCard
  /** 이 칸에 실행 기록 전체를 붙인다 (그 실행의 마지막 칸) */
  summary?: 'analogy' | 'link'
  /** 연결형 시작 칸에 문장·후보·useful 수를 붙인다 */
  linkCounts?: boolean
}
type Draft = Omit<TimelineEntry, 'since'>

function runState(status: string): TimelineState {
  if (status === 'queued') return 'waiting'
  if (status === 'running') return 'live'
  if (status === 'completed') return 'done'
  if (status === 'failed') return 'failed'
  return 'stopped'
}

function runEntries(
  group: 'analogy' | 'link',
  name: string,
  run: {
    status: string
    queuedAt?: string
    startedAt?: string | null
    finishedAt?: string | null
  },
  calls: readonly string[] = [],
  stages: readonly Draft[] = [],
): Draft[] {
  const last: Draft = {
    key: `${group}:end`,
    group,
    label: `${name} · ${runStatusText(run.status)}`,
    at: isRunLive(run.status) ? null : (run.finishedAt ?? null),
    state: runState(run.status),
    summary: group,
  }
  // 옛 서버는 실행 시각을 주지 않는다. 시각 없는 칸 하나로 기록만 보인다
  if (run.queuedAt === undefined) return [...stages, { ...last, label: name }]
  const out: Draft[] = [
    {
      key: `${group}:queued`,
      group,
      label: `${name} · 줄에 들어감`,
      at: run.queuedAt,
      state: 'done',
    },
  ]
  if (run.startedAt)
    out.push({
      key: `${group}:started`,
      group,
      label: `${name} · 시작`,
      at: run.startedAt,
      state: 'done',
      linkCounts: group === 'link' || undefined,
    })
  // 이 실행의 AI 단계(analogy:로 시작하는 stages)는 시작 뒤에 둔다
  out.push(...stages)
  calls.forEach((at, index) =>
    out.push({
      key: `${group}:call:${index}`,
      group,
      label: `카드 만들기 ${index + 1}번째 호출`,
      at,
      state: 'done',
      call: { index: index + 1, total: calls.length },
    }),
  )
  out.push(last)
  return out
}

/**
 * 작업 상세를 시간축 한 줄로 편다.
 * 요청 → 시작 → 단계들 → 게시 → 비슷한 개념 실행 → 연결형 실행 → 저장한 카드 순서이고,
 * 각 칸에 앞 칸부터 걸린 시간을 붙인다. 필드가 없는 옛 응답은 그 칸을 빼거나 시각 없이 둔다.
 */
export function buildJobTimeline(job: DeveloperAnalysisJob): TimelineEntry[] {
  const jobLive = job.status === 'pending' || job.status === 'running'
  const failed = failureStage(job)
  const stageDraft = (stage: DeveloperAnalysisStage, i: number): Draft => ({
    key: `stage:${stage.stageKey}:${i}`,
    group: 'stage',
    label: stage.operation,
    at: stage.createdAt,
    state: stage.completed ? 'done' : stage === failed ? 'failed' : jobLive ? 'live' : 'stopped',
    stage,
  })
  const isAnalogyStage = (stage: DeveloperAnalysisStage) =>
    job.analogy !== undefined && stage.stageKey.startsWith('analogy:')
  const drafts: Draft[] = [
    { key: 'job:requested', group: 'job', label: '요청', at: job.createdAt, state: 'done' },
    {
      key: 'job:started',
      group: 'job',
      label: job.startedAt || jobLive ? '시작' : '시작 기록 없음',
      at: job.startedAt,
      state: job.startedAt ? 'done' : jobLive ? 'waiting' : 'stopped',
    },
    ...job.stages.flatMap((stage, i) => (isAnalogyStage(stage) ? [] : [stageDraft(stage, i)])),
    job.status === 'failed'
      ? {
          key: 'job:finished',
          group: 'job',
          label: `실패 · ${job.failureCode ?? '실패 코드 없음'}`,
          at: job.finishedAt,
          state: 'failed',
        }
      : {
          key: 'job:finished',
          group: 'job',
          label: '결과 게시',
          at: job.status === 'succeeded' ? job.finishedAt : null,
          state: job.status === 'succeeded' ? 'done' : 'waiting',
        },
  ]
  if (job.analogy)
    drafts.push(
      ...runEntries(
        'analogy',
        '비슷한 개념',
        job.analogy,
        [],
        job.stages.flatMap((stage, i) => (isAnalogyStage(stage) ? [stageDraft(stage, i)] : [])),
      ),
    )
  if (job.link) drafts.push(...runEntries('link', '연결형', job.link, job.link.calls ?? []))
  for (const [i, card] of (job.cards ?? []).entries())
    drafts.push({
      key: `card:${i}`,
      group: 'card',
      label: `${CARD_KIND_TEXT[card.kind] ?? card.kind} 카드 저장`,
      at: card.createdAt,
      state: 'done',
      card,
    })

  const times = drafts.map((d) => (d.at === null ? NaN : Date.parse(d.at)))
  return drafts.map((d, i) => {
    const at = times[i]
    if (!Number.isFinite(at)) return { ...d, since: null }
    let nearest = -1
    for (let j = i - 1; j >= 0; j--)
      if (Number.isFinite(times[j])) {
        nearest = j
        break
      }
    if (nearest < 0) return { ...d, since: null }
    let ref = nearest
    while (ref >= 0 && !(times[ref] <= at)) ref--
    if (ref < 0) return { ...d, since: null }
    return {
      ...d,
      since: { ms: at - times[ref], from: ref === nearest ? null : drafts[ref].label },
    }
  })
}

/** 칸 사이의 시간. 0이면 같은 시각이라고 쓴다(0.0초를 지어내지 않는다) */
export function elapsedText(ms: number): string {
  if (ms <= 0) return '같은 시각'
  if (ms < 60_000) return `+${(ms / 1000).toFixed(1)}초`
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return `+${minutes}분 ${Math.floor((ms % 60_000) / 1000)}초`
  return `+${Math.floor(minutes / 60)}시간 ${minutes % 60}분`
}
/** 시간축의 시각(시:분:초). 날짜는 title로 준다 */
export function clockText(value: string): string {
  return new Date(value).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
