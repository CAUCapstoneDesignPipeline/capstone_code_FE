import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  getNoteAnalysis,
  getRecommendationJob,
  type AnalysisJob,
  type RecommendationJob,
} from '../api'
import { keys, loadRecommendationJob } from './queries'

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
    const pending: RecommendationJob = { ...completed, id: 'job-new', status: 'pending', outcome: null }
    qc.setQueryData(keys.recommendationJob('n1'), pending)
    recommendation.mockResolvedValue({ ...completed, id: 'job-new' })
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toMatchObject({ id: 'job-new' })
    expect(analysis).not.toHaveBeenCalled()
    expect(recommendation).toHaveBeenCalledWith('job-new', undefined)
  })

  it('캐시의 작업을 다시 조회하다 NOT_FOUND가 아닌 오류가 나면 던진다', async () => {
    qc.setQueryData(keys.recommendationJob('n1'), { ...completed, status: 'pending', outcome: null })
    recommendation.mockRejectedValue(new ApiError('INTERNAL', 'x', 500))
    await expect(loadRecommendationJob(qc, 'n1')).rejects.toMatchObject({ code: 'INTERNAL' })
  })

  it('복원하는 사이 이 화면이 새 작업을 요청했다면 새 작업을 돌려준다', async () => {
    const requested: RecommendationJob = { ...completed, id: 'job-new', status: 'pending', outcome: null }
    analysis.mockResolvedValue(analysisJob)
    recommendation.mockImplementation(async () => {
      qc.setQueryData(keys.recommendationJob('n1'), requested)
      return completed
    })
    await expect(loadRecommendationJob(qc, 'n1')).resolves.toEqual(requested)
  })
})
