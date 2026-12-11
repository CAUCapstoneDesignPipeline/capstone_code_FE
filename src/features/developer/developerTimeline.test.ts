import { expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type {
  DeveloperAnalysisJob,
  DeveloperAnalysisJobSummary,
  DeveloperLinkRun,
} from '../../api/developer'
import { developerListParams, filterDeveloperJobs, parseNoteIdFilter } from './developerLogs'
import {
  buildJobTimeline,
  detailRefetchInterval,
  detailRefetchOption,
  developerJobLive,
  elapsedText,
  listRefetchInterval,
  listRefetchOption,
} from './developerTimeline'

const NOTE = '0f8fad5b-d9cb-469f-a165-70867728950e'
const base: DeveloperAnalysisJob = {
  id: 'job-1',
  user: { id: 'user-1', email: null },
  noteId: NOTE,
  noteVersion: 3,
  status: 'succeeded',
  lifecycleState: 'succeeded',
  failureCode: null,
  attempt: 1,
  createdAt: '2026-12-11T02:29:00Z',
  startedAt: '2026-12-11T02:29:01Z',
  finishedAt: '2026-12-11T02:29:40Z',
  durationMs: 39000,
  extractor: 'fixture',
  deadline: null,
  stages: [
    {
      stageKey: 'facts:a',
      operation: 'FACTS',
      attempts: 1,
      durationMs: 9000,
      completed: true,
      createdAt: '2026-12-11T02:29:01Z',
    },
    {
      stageKey: 'derive:a',
      operation: 'DERIVE',
      attempts: 1,
      durationMs: 20000,
      completed: true,
      createdAt: '2026-12-11T02:29:15Z',
    },
  ],
  inputs: [],
  results: { total: 1, recommendable: 1, feedback: { understood: 0, known: 0, confused: 0 } },
}
const link: DeveloperLinkRun = {
  status: 'completed',
  reason: null,
  queuedAt: '2026-12-11T02:30:00Z',
  startedAt: '2026-12-11T02:30:05Z',
  finishedAt: '2026-12-11T02:30:50Z',
  sentences: 64,
  candidates: 60,
  useful: 10,
  attempts: 2,
  cards: 2,
  held: 0,
  known: 0,
  heldReasons: {},
  calls: ['2026-12-11T02:30:22Z', '2026-12-11T02:30:38Z'],
}

it('요청부터 카드까지 순서대로 펴고 각 칸에 앞 칸부터 걸린 시간을 붙인다', () => {
  const entries = buildJobTimeline({
    ...base,
    analogy: {
      status: 'completed',
      reason: null,
      queries: 3,
      candidates: 40,
      attempts: 1,
      cards: 1,
      durationMs: 8000,
      queuedAt: '2026-12-11T02:29:40Z',
      startedAt: '2026-12-11T02:29:41Z',
      finishedAt: '2026-12-11T02:29:49Z',
    },
    link,
    cards: [
      {
        kind: 'link',
        otherNoteTitle: '메시지 큐',
        conclusion: '재시도는 멱등 키가 있어야 안전하다',
        createdAt: '2026-12-11T02:30:22Z',
      },
    ],
  })
  expect(entries.map((e) => e.label)).toEqual([
    '요청',
    '시작',
    'FACTS',
    'DERIVE',
    '결과 게시',
    '비슷한 개념 · 줄에 들어감',
    '비슷한 개념 · 시작',
    '비슷한 개념 · 완료',
    '연결형 · 줄에 들어감',
    '연결형 · 시작',
    '카드 만들기 1번째 호출',
    '카드 만들기 2번째 호출',
    '연결형 · 완료',
    '연결형 카드 저장',
  ])
  expect(entries[0].since).toBeNull()
  expect(entries[1].since).toEqual({ ms: 1000, from: null })
  expect(entries[4].since).toEqual({ ms: 25000, from: null })
  expect(entries.find((e) => e.label === '연결형 · 완료')).toMatchObject({
    state: 'done',
    summary: 'link',
    since: { ms: 12000, from: null },
  })
  expect(entries[8].since).toEqual({ ms: 11000, from: null })
  // 연결형 실행이 끝나기 전에 저장한 카드는 그 카드를 만든 호출부터 잰다
  expect(entries.at(-1)!.since).toEqual({ ms: 0, from: '카드 만들기 1번째 호출' })
})

it('연결형 실행이 진행 중·실패면 마지막 칸이 시각 없이 진행 중이거나 실패로 끝난다', () => {
  const running = buildJobTimeline({
    ...base,
    link: { ...link, status: 'running', finishedAt: null, calls: link.calls.slice(0, 1) },
  })
  expect(running.at(-1)).toMatchObject({ label: '연결형 · 실행 중', at: null, state: 'live' })
  expect(running.filter((e) => e.call)).toHaveLength(1)
  const queued = buildJobTimeline({
    ...base,
    link: { ...link, status: 'queued', startedAt: null, finishedAt: null, calls: [] },
  })
  expect(queued.map((e) => e.label).slice(-2)).toEqual(['연결형 · 줄에 들어감', '연결형 · 대기'])
  expect(queued.at(-1)!.state).toBe('waiting')
  const failed = buildJobTimeline({
    ...base,
    link: { ...link, status: 'failed', reason: 'AI_UNAVAILABLE', calls: [] },
  })
  expect(failed.at(-1)).toMatchObject({ label: '연결형 · 실패', state: 'failed' })
})

it('옛 서버 응답(새 필드 없음)도 깨지지 않는다: 실행 시각이 없으면 시각 없는 칸 하나다', () => {
  const entries = buildJobTimeline({
    ...base,
    analogy: {
      status: 'partial',
      reason: 'TIMEOUT',
      queries: 1,
      candidates: 1,
      attempts: 1,
      cards: 0,
      durationMs: 1,
    },
  })
  expect(entries.filter((e) => e.group === 'analogy')).toEqual([
    expect.objectContaining({ label: '비슷한 개념', at: null, state: 'stopped', since: null }),
  ])
  expect(entries.some((e) => e.group === 'link' || e.group === 'card')).toBe(false)
})

it('분석 중이거나 실패한 작업: 게시 칸은 아직이거나 실패 코드다', () => {
  const running = buildJobTimeline({
    ...base,
    status: 'running',
    finishedAt: null,
    stages: [{ ...base.stages[0], completed: false, durationMs: 0 }],
  })
  expect(running.map((e) => e.state)).toEqual(['done', 'done', 'live', 'waiting'])
  const failed = buildJobTimeline({
    ...base,
    status: 'failed',
    failureCode: 'TIMEOUT',
    stages: [{ ...base.stages[0], completed: false }],
  })
  expect(failed.at(-1)).toMatchObject({ label: '실패 · TIMEOUT', state: 'failed' })
  expect(failed[2].state).toBe('failed')
})

it('작업·실행 중 하나라도 끝나지 않았으면 상세는 3초, 목록은 진행 중 작업이 있을 때 10초마다', () => {
  expect(detailRefetchInterval(undefined)).toBe(false)
  expect(detailRefetchInterval(base)).toBe(false)
  expect(detailRefetchInterval({ ...base, status: 'pending' })).toBe(3000)
  expect(detailRefetchInterval({ ...base, link: { ...link, status: 'queued' } })).toBe(3000)
  expect(
    developerJobLive({
      ...base,
      analogy: {
        status: 'running',
        reason: null,
        queries: 0,
        candidates: 0,
        attempts: 0,
        cards: 0,
        durationMs: 0,
      },
    }),
  ).toBe(true)
  expect(detailRefetchInterval({ ...base, link: { ...link, status: 'partial' } })).toBe(false)
  const summary = (status: DeveloperAnalysisJobSummary['status']) => ({ ...base, status })
  expect(listRefetchInterval([summary('succeeded'), summary('failed')])).toBe(false)
  expect(listRefetchInterval([summary('succeeded'), summary('running')])).toBe(10000)
  expect(listRefetchInterval(undefined)).toBe(false)
})

it('자동 갱신: 끝난 응답이나 오류를 받으면 멈춘다', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const key = ['developer', 'fixture', 'job', 'job-1']
  const query = () => qc.getQueryCache().find<DeveloperAnalysisJob>({ queryKey: key })!
  try {
    await qc.fetchQuery({
      queryKey: key,
      queryFn: async () => ({ ...base, link: { ...link, status: 'running' as const } }),
    })
    expect(detailRefetchOption(query())).toBe(3000)
    await qc.fetchQuery({ queryKey: key, queryFn: async () => ({ ...base, link }), staleTime: 0 })
    expect(detailRefetchOption(query())).toBe(false)
    qc.setQueryData(key, { ...base, status: 'running' })
    expect(detailRefetchOption(query())).toBe(3000)
    await qc
      .fetchQuery({
        queryKey: key,
        queryFn: async (): Promise<DeveloperAnalysisJob> => {
          throw new Error('실패')
        },
        staleTime: 0,
      })
      .catch(() => {})
    // 오류 뒤에는 앞서 받은 진행 중 기록이 남아 있어도 더 받지 않는다
    expect(query().state.data?.status).toBe('running')
    expect(query().state.error).not.toBeNull()
    expect(detailRefetchOption(query())).toBe(false)
    const listKey = ['developer', 'fixture', 'jobs']
    await qc.fetchQuery({
      queryKey: listKey,
      queryFn: async () => ({ jobs: [{ ...base, status: 'pending' as const }] }),
    })
    expect(
      listRefetchOption(
        qc.getQueryCache().find<{ jobs: DeveloperAnalysisJobSummary[] }>({ queryKey: listKey })!,
      ),
    ).toBe(10000)
  } finally {
    qc.clear()
  }
})

it('칸 사이 시간 글과 노트 거르기 입력', () => {
  expect(elapsedText(0)).toBe('같은 시각')
  expect(elapsedText(1500)).toBe('+1.5초')
  expect(elapsedText(86_400)).toBe('+1분 26초')
  expect(elapsedText(3_720_000)).toBe('+1시간 2분')
  expect(parseNoteIdFilter(`  ${NOTE.toUpperCase()} `)).toBe(NOTE)
  expect(parseNoteIdFilter('note-1')).toBeNull()
  expect(developerListParams('all', 'all', '2026-12-11T00:00:00.000Z', null, NOTE).noteId).toBe(
    NOTE,
  )
  expect(developerListParams('all', 'all', '2026-12-11T00:00:00.000Z', null).noteId).toBeUndefined()
  // 노트 제목으로도 찾는다(옛 서버에는 제목이 없다)
  expect(filterDeveloperJobs([{ ...base, noteTitle: '재시도 정책' }, base], '재시도')).toHaveLength(
    1,
  )
})

it('비슷한 개념 실행의 AI 단계는 작업 단계가 아니라 그 실행의 시작 뒤에 둔다', () => {
  const entries = buildJobTimeline({
    ...base,
    stages: [
      ...base.stages,
      {
        ...base.stages[0],
        stageKey: 'analogy:map:1',
        operation: 'ANALOGY_MAPPINGS',
        createdAt: '2026-12-11T02:29:42Z',
      },
    ],
    analogy: {
      status: 'completed',
      reason: null,
      queries: 1,
      candidates: 1,
      attempts: 1,
      cards: 0,
      durationMs: 5000,
      queuedAt: '2026-12-11T02:29:40Z',
      startedAt: '2026-12-11T02:29:41Z',
      finishedAt: '2026-12-11T02:29:46Z',
    },
  })
  expect(entries.map((e) => e.label).slice(4)).toEqual([
    '결과 게시',
    '비슷한 개념 · 줄에 들어감',
    '비슷한 개념 · 시작',
    'ANALOGY_MAPPINGS',
    '비슷한 개념 · 완료',
  ])
  expect(entries.every((e) => e.since === null || e.since.from === null)).toBe(true)
})
