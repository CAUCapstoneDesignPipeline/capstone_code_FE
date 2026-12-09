import { environmentManager, focusManager, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  getNoteAnalysis,
  getRecommendationJob,
  type AnalysisJob,
  type RecommendationJob,
} from '../api'
import { keys, loadRecommendationJob, RECOMMEND_POLL_MS, recommendationJobOptions } from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getNoteAnalysis: vi.fn(),
  getRecommendationJob: vi.fn(),
}))

const analysis = vi.mocked(getNoteAnalysis)
const recommendation = vi.mocked(getRecommendationJob)

const analysisJob: AnalysisJob = {
  id: 'job-old',
  noteId: 'n1',
  noteVersion: 4,
  status: 'succeeded',
  createdAt: '2026-12-01T10:11:14Z',
}

const completed: RecommendationJob = {
  id: 'job-old',
  noteId: 'n1',
  status: 'completed',
  outcome: 'RECOMMENDED',
  recommendations: [],
  createdAt: '2026-12-01T10:11:14Z',
  completedAt: '2026-12-01T10:14:12Z',
}

describe('loadRecommendationJob', () => {
  let qc: QueryClient

  beforeEach(() => {
    qc = new QueryClient()
    analysis.mockReset()
    recommendation.mockReset()
  })

  it('캐시에 작업이 없으면 최근 분석 작업의 id로 추천 작업을 불러온다 (새로 고침 뒤 복원)', async () => {
    analysis.mockResolvedValue(analysisJob)
    recommendation.mockResolvedValue(completed)
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toEqual(completed)
    expect(recommendation).toHaveBeenCalledWith('job-old', undefined)
  })

  it('분석한 적이 없으면 null이고 추천 작업을 조회하지 않는다', async () => {
    analysis.mockResolvedValue(null)
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toBeNull()
    expect(recommendation).not.toHaveBeenCalled()
  })

  it('복원 조회가 실패하면 알리지 않고 null이다 (AI 꺼짐·작업 보관 기간 지남)', async () => {
    analysis.mockRejectedValue(new ApiError('AI_UNAVAILABLE', 'off', 503))
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toBeNull()
    analysis.mockResolvedValue(analysisJob)
    recommendation.mockRejectedValue(new ApiError('NOT_FOUND', 'gone', 404))
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toBeNull()
  })

  it('캐시에 작업이 있으면 분석 작업을 찾지 않고 그 작업만 다시 조회한다', async () => {
    const pending: RecommendationJob = {
      ...completed,
      id: 'job-new',
      status: 'pending',
      outcome: null,
    }
    qc.setQueryData(keys.recommendationJob('n1'), pending)
    recommendation.mockResolvedValue({ ...completed, id: 'job-new' })
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toMatchObject({ id: 'job-new' })
    expect(analysis).not.toHaveBeenCalled()
    expect(recommendation).toHaveBeenCalledWith('job-new', undefined)
  })

  it('캐시의 작업을 다시 조회하다 NOT_FOUND가 아닌 오류가 나면 던진다', async () => {
    qc.setQueryData(keys.recommendationJob('n1'), {
      ...completed,
      status: 'pending',
      outcome: null,
    })
    recommendation.mockRejectedValue(new ApiError('INTERNAL', 'x', 500))
    await expect(loadRecommendationJob(qc, 'n1')).rejects.toMatchObject({ code: 'INTERNAL' })
  })

  it('복원하는 사이 이 화면이 새 작업을 요청했다면 새 작업을 돌려준다', async () => {
    const requested: RecommendationJob = {
      ...completed,
      id: 'job-new',
      status: 'pending',
      outcome: null,
    }
    analysis.mockResolvedValue(analysisJob)
    recommendation.mockImplementation(async () => {
      qc.setQueryData(keys.recommendationJob('n1'), requested)
      return completed
    })
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toEqual(requested)
  })
})

/** 비슷한 개념 추천이 따로 도는 작업의 조회 (docs #69, analogyStatus) */
describe('추천 작업 조회: 비슷한 개념 추천 대기 (analogyStatus)', () => {
  let qc: QueryClient
  let unsubscribe: () => void
  const pendingAnalogy: RecommendationJob = {
    ...completed,
    outcome: 'NO_RECOMMENDATIONS',
    analogyStatus: 'pending',
  }
  const polled = () => recommendation.mock.calls.length
  const tick = (ms = RECOMMEND_POLL_MS) => vi.advanceTimersByTimeAsync(ms)
  const observe = () => {
    const observer = new QueryObserver(qc, recommendationJobOptions(qc, 'n1'))
    unsubscribe = observer.subscribe(() => {})
    return observer
  }
  /** 이전 추천 목록·그래프 연결을 받아 둔 상태 */
  const seed = () => {
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    qc.setQueryData(keys.bridges, { topics: [], bridges: [] })
  }
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

  beforeEach(() => {
    vi.useFakeTimers()
    // 서버 환경(node)에서는 react-query가 조회 간격 타이머를 만들지 않는다. 브라우저처럼 돌린다
    environmentManager.setIsServer(() => false)
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    analysis.mockReset().mockResolvedValue(analysisJob)
    recommendation.mockReset()
    seed()
  })
  afterEach(() => {
    unsubscribe?.()
    focusManager.setFocused(undefined)
    environmentManager.setIsServer(() => typeof window === 'undefined')
    vi.useRealTimers()
  })

  it('필드가 없는 완료 응답이면 조회를 멈춘다 (지금과 같다)', async () => {
    recommendation.mockResolvedValue(completed)
    observe()
    await tick(0)
    expect(polled()).toBe(1)
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(1)
    expect(stale(keys.openRecommendations)).toBe(false)
  })

  it('analogyStatus가 처음부터 completed여도 멈춘다', async () => {
    recommendation.mockResolvedValue({ ...completed, analogyStatus: 'completed' })
    observe()
    await tick(0)
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(1)
  })

  it('완료 + pending이면 같은 간격으로 조회를 이어 간다', async () => {
    recommendation.mockResolvedValue(pendingAnalogy)
    observe()
    await tick(0)
    expect(polled()).toBe(1)
    await tick()
    expect(polled()).toBe(2)
    await tick(RECOMMEND_POLL_MS * 3)
    expect(polled()).toBe(5)
    // 이어 가는 동안은 추천 목록·그래프 연결을 다시 받지 않는다
    expect(stale(keys.openRecommendations)).toBe(false)
    expect(stale(keys.bridges)).toBe(false)
  })

  it.each([
    ['completed가 되면', { ...completed, outcome: 'RECOMMENDED', analogyStatus: 'completed' }],
    ['필드가 없어지면', { ...completed, outcome: 'RECOMMENDED' }],
  ] as const)(
    'pending이던 작업이 %s 조회를 멈추고 추천 목록·그래프 연결을 다시 받는다',
    async (_, ended) => {
      recommendation.mockResolvedValueOnce(pendingAnalogy).mockResolvedValue(ended)
      observe()
      await tick(0)
      expect(stale(keys.openRecommendations)).toBe(false)
      await tick()
      expect(polled()).toBe(2)
      expect(stale(keys.openRecommendations)).toBe(true)
      expect(stale(keys.bridges)).toBe(true)
      await tick(RECOMMEND_POLL_MS * 5)
      expect(polled()).toBe(2)
    },
  )

  it('작업이 진행 중이다가 완료 + pending이 되면 완료 때의 다시 받기를 하고, 추천이 끝나면 한 번 더 받는다', async () => {
    const pending: RecommendationJob = {
      ...completed,
      status: 'pending',
      outcome: null,
      completedAt: null,
    }
    qc.setQueryData(keys.recommendationJob('n1'), pending)
    recommendation
      .mockResolvedValueOnce(pendingAnalogy)
      .mockResolvedValue({ ...completed, analogyStatus: 'completed' })
    observe()
    // 캐시에 작업이 있으면 처음에는 받지 않고 간격마다 받는다
    await tick()
    expect(polled()).toBe(1)
    expect(stale(keys.openRecommendations)).toBe(true)
    // 완료 때의 다시 받기를 받은 것으로 치고, 추천이 끝날 때 또 표시되는지 본다
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    qc.setQueryData(keys.bridges, { topics: [], bridges: [] })
    await tick()
    expect(polled()).toBe(2)
    expect(stale(keys.openRecommendations)).toBe(true)
    expect(stale(keys.bridges)).toBe(true)
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(2)
  })

  it('조회를 보는 곳이 없어지면(패널이 닫히거나 다른 노트로 바뀌면) 대기가 길어도 더 조회하지 않는다', async () => {
    recommendation.mockResolvedValue(pendingAnalogy)
    observe()
    await tick(0)
    await tick(RECOMMEND_POLL_MS * 3)
    const before = polled()
    unsubscribe()
    await tick(RECOMMEND_POLL_MS * 60)
    expect(polled()).toBe(before)
  })

  it('탭이 숨겨진 동안은 조회하지 않고, 돌아오면 이어 간다 (지금의 추천 작업 조회와 같다)', async () => {
    expect(recommendationJobOptions(qc, 'n1')).not.toHaveProperty('refetchIntervalInBackground')
    recommendation.mockResolvedValue(pendingAnalogy)
    observe()
    await tick(0)
    focusManager.setFocused(false)
    const before = polled()
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(before)
    focusManager.setFocused(true)
    await tick()
    expect(polled()).toBeGreaterThan(before)
  })

  it('요청 하나가 실패해도 남은 data로 pending을 알아 다음 간격에 조회를 이어 간다', async () => {
    recommendation
      .mockResolvedValueOnce(pendingAnalogy)
      .mockRejectedValueOnce(new ApiError('INTERNAL', 'x', 500))
      .mockResolvedValue({ ...completed, analogyStatus: 'completed' })
    const observer = observe()
    await tick(0)
    await tick()
    // 재시도 없이 실패로 끝났지만 이전 응답이 남아 있다
    expect(polled()).toBe(2)
    expect(observer.getCurrentResult().isError).toBe(true)
    expect(observer.getCurrentResult().data).toMatchObject({ analogyStatus: 'pending' })
    expect(stale(keys.openRecommendations)).toBe(false)
    await tick()
    expect(polled()).toBe(3)
    expect(stale(keys.openRecommendations)).toBe(true)
    await tick(RECOMMEND_POLL_MS * 4)
    expect(polled()).toBe(3)
  })

  it('조회하는 사이 새 작업이 캐시에 들어오면 늦게 온 옛 작업의 응답으로 덮지 않는다', async () => {
    const fresh: RecommendationJob = {
      ...completed,
      id: 'job-new',
      status: 'pending',
      outcome: null,
      completedAt: null,
    }
    qc.setQueryData(keys.recommendationJob('n1'), pendingAnalogy)
    let answer!: (job: RecommendationJob) => void
    recommendation.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const loading = loadRecommendationJob(qc, 'n1')
    // 사용자가 입력해 새 작업이 요청된 상황 (useRecommendTrigger)
    qc.setQueryData(keys.recommendationJob('n1'), fresh)
    answer({ ...completed, analogyStatus: 'completed' })
    await expect(loading).resolves.toEqual(fresh)
    expect(qc.getQueryData(keys.recommendationJob('n1'))).toEqual(fresh)
    // 옛 작업이 끝난 것으로 보고 다시 받지도 않는다
    expect(stale(keys.openRecommendations)).toBe(false)
    expect(stale(keys.bridges)).toBe(false)
  })

  it('완료 + pending이던 노트가 다시 분석되어 새 작업이 pending이면 새 작업을 이어 조회하고, 끝나면 멈춘다', async () => {
    const fresh: RecommendationJob = {
      ...completed,
      id: 'job-new',
      status: 'pending',
      outcome: null,
      completedAt: null,
    }
    recommendation.mockImplementation(async (id) =>
      id === 'job-old' ? pendingAnalogy : polled() < 5 ? fresh : { ...completed, id },
    )
    observe()
    await tick(0)
    expect(recommendation).toHaveBeenLastCalledWith('job-old', expect.anything())
    qc.setQueryData(keys.recommendationJob('n1'), fresh)
    await tick()
    expect(recommendation).toHaveBeenLastCalledWith('job-new', expect.anything())
    // 새 작업이 진행 중인 동안 이어 가다가, 필드 없이 완료되면 멈춘다
    await tick(RECOMMEND_POLL_MS * 2)
    expect(polled()).toBe(4)
    await tick()
    expect(polled()).toBe(5)
    expect(stale(keys.openRecommendations)).toBe(true)
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(5)
  })
})

/** 연결형 카드가 따로 도는 작업의 조회 (docs #92, linkStatus). analogyStatus와 같은 규칙이다 */
describe('추천 작업 조회: 연결형 카드 대기 (linkStatus)', () => {
  let qc: QueryClient
  let unsubscribe: () => void
  const polled = () => recommendation.mock.calls.length
  const tick = (ms = RECOMMEND_POLL_MS) => vi.advanceTimersByTimeAsync(ms)
  const observe = () => {
    const observer = new QueryObserver(qc, recommendationJobOptions(qc, 'n1'))
    unsubscribe = observer.subscribe(() => {})
  }
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

  beforeEach(() => {
    vi.useFakeTimers()
    environmentManager.setIsServer(() => false)
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    analysis.mockReset().mockResolvedValue(analysisJob)
    recommendation.mockReset()
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    qc.setQueryData(keys.bridges, { topics: [], bridges: [] })
  })
  afterEach(() => {
    unsubscribe?.()
    environmentManager.setIsServer(() => typeof window === 'undefined')
    vi.useRealTimers()
  })

  it('linkStatus가 pending이면 조회를 이어 가고, 끝나면 멈추고 목록·연결을 다시 받는다', async () => {
    recommendation
      .mockResolvedValueOnce({ ...completed, linkStatus: 'pending' })
      .mockResolvedValue({ ...completed, linkStatus: 'completed' })
    observe()
    await tick(0)
    expect(stale(keys.openRecommendations)).toBe(false)
    await tick()
    expect(polled()).toBe(2)
    expect(stale(keys.openRecommendations)).toBe(true)
    expect(stale(keys.bridges)).toBe(true)
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(2)
  })

  it('두 대기가 함께 있으면 모두 끝날 때까지 이어 가고, 하나가 끝날 때마다 다시 받는다', async () => {
    recommendation
      .mockResolvedValueOnce({ ...completed, analogyStatus: 'pending', linkStatus: 'pending' })
      .mockResolvedValueOnce({ ...completed, analogyStatus: 'completed', linkStatus: 'pending' })
      .mockResolvedValue({ ...completed, analogyStatus: 'completed', linkStatus: 'completed' })
    observe()
    await tick(0)
    await tick()
    expect(polled()).toBe(2)
    expect(stale(keys.openRecommendations)).toBe(true)
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    await tick()
    expect(polled()).toBe(3)
    expect(stale(keys.openRecommendations)).toBe(true)
    await tick(RECOMMEND_POLL_MS * 5)
    expect(polled()).toBe(3)
  })
})
