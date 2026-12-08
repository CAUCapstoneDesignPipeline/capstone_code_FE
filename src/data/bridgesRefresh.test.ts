import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, sendRecommendationFeedback } from '../api'
import {
  afterNoteSaved,
  keys,
  onRecommendationJobPolled,
  submitRecommendationAnswer,
} from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  sendRecommendationFeedback: vi.fn(),
}))

const send = vi.mocked(sendRecommendationFeedback)

describe('전체 그래프 v2의 연결을 다시 받는 때', () => {
  let qc: QueryClient
  const stale = () => qc.getQueryState(keys.bridges)?.isInvalidated

  beforeEach(() => {
    qc = new QueryClient()
    qc.setQueryData(keys.bridges, { topics: [], bridges: [] })
    send.mockReset()
    send.mockResolvedValue(undefined)
  })

  it.each(['understood', 'confused', 'known'] as const)(
    '%s 답이 성공하면 다시 받는다',
    async (action) => {
      await submitRecommendationAnswer(qc, 'r1', action)
      expect(stale()).toBe(true)
    },
  )

  it('답 전송이 실패하면 다시 받지 않는다', async () => {
    send.mockRejectedValue(new ApiError('INTERNAL', '실패', 500))
    await expect(submitRecommendationAnswer(qc, 'r1', 'understood')).rejects.toThrow()
    expect(stale()).toBe(false)
  })

  it('노트 저장으로는 다시 받지 않는다', () => {
    afterNoteSaved(qc, {
      id: 'n1',
      topicId: 't1',
      title: '제목',
      body: '본문',
      version: 2,
      createdAt: '2026-11-18T00:00:00Z',
      updatedAt: '2026-11-18T00:00:00Z',
    })
    expect(stale()).toBe(false)
  })

  it('답 전송 전에 시작된 첫 조회가 늦게 끝나도 성공 후 상태를 덮지 않는다', async () => {
    qc.removeQueries({ queryKey: keys.bridges })
    const resolve: ((data: { count: number }) => void)[] = []
    const observer = new QueryObserver(qc, {
      queryKey: keys.bridges,
      queryFn: () => new Promise<{ count: number }>((done) => resolve.push(done)),
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    try {
      expect(resolve).toHaveLength(1)
      await submitRecommendationAnswer(qc, 'r1', 'understood')
      expect(resolve).toHaveLength(2)
      resolve[1]({ count: 1 })
      await vi.waitFor(() => expect(qc.getQueryData(keys.bridges)).toEqual({ count: 1 }))
      resolve[0]({ count: 0 })
      await Promise.resolve()
      expect(qc.getQueryData(keys.bridges)).toEqual({ count: 1 })
    } finally {
      unsubscribe()
      qc.clear()
    }
  })

  it('추천 작업을 더 못 찾으면(null) 끝난 것으로 보지 않는다', () => {
    const job = { id: 'j', noteId: 'n1', status: 'pending', outcome: null, recommendations: [] }
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    onRecommendationJobPolled(qc, job as never, null)
    expect(qc.getQueryState(keys.openRecommendations)?.isInvalidated).toBe(false)
    expect(stale()).toBe(false)
  })
})
