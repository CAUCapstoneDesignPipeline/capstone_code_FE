import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, sendRecommendationFeedback, type Note } from '../api'
import {
  afterNoteDeleted,
  afterNoteMoved,
  afterNoteSaved,
  afterTopicCreated,
  afterTopicDeleted,
  afterTopicMoved,
  afterTopicRenamed,
  GALAXY_REFRESH_REASONS,
  keys,
  onRecommendationJobPolled,
  submitRecommendationAnswer,
} from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  sendRecommendationFeedback: vi.fn(),
}))

const note: Note = {
  id: 'n1',
  topicId: 't1',
  title: '재시도 정책',
  body: '본문',
  version: 2,
  createdAt: '2026-11-18T00:00:00Z',
  updatedAt: '2026-11-18T00:00:00Z',
}

describe('Galaxy를 다시 받는 때 (PR #46)', () => {
  let qc: QueryClient
  // 최상위와 한 주제 안을 받아 둔 상태
  const levels = [keys.topicGraph(null), keys.topicGraph('t1')]
  const refreshed = () => levels.map((k) => qc.getQueryState(k)?.isInvalidated)

  beforeEach(() => {
    qc = new QueryClient()
    for (const k of levels) qc.setQueryData(k, { topics: [], keywords: [], edges: [] })
    vi.mocked(sendRecommendationFeedback).mockReset().mockResolvedValue(undefined)
  })

  it('주제 생성', () => {
    void afterTopicCreated(qc)
    expect(refreshed()).toEqual([true, true])
  })

  it('주제 이름 변경', () => {
    void afterTopicRenamed(qc)
    expect(refreshed()).toEqual([true, true])
  })

  it('주제 삭제', () => {
    afterTopicDeleted(qc, { id: 't1', parentId: null })
    expect(refreshed()).toEqual([true, true])
  })

  it('주제 이동', () => {
    void afterTopicMoved(qc)
    expect(refreshed()).toEqual([true, true])
  })

  it('노트 삭제', () => {
    afterNoteDeleted(qc, 'n1')
    expect(refreshed()).toEqual([true, true])
  })

  it('노트의 주제 이동', () => {
    afterNoteMoved(qc, { ...note, topicId: 't2' })
    expect(refreshed()).toEqual([true, true])
  })

  it('추천 작업 완료', () => {
    const job = (status: 'pending' | 'completed') =>
      ({ id: 'j', noteId: 'n1', status, outcome: null, recommendations: [] }) as never
    onRecommendationJobPolled(qc, job('pending'), job('completed'))
    expect(refreshed()).toEqual([true, true])
  })

  it('추천 작업의 비슷한 개념 추천이 끝나도 Galaxy는 다시 받지 않는다 (완료 때 받았다)', () => {
    const job = (analogyStatus?: 'pending' | 'completed') =>
      ({
        id: 'j',
        noteId: 'n1',
        status: 'completed',
        outcome: null,
        recommendations: [],
        analogyStatus,
      }) as never
    onRecommendationJobPolled(qc, job('pending'), job('completed'))
    onRecommendationJobPolled(qc, job('pending'), job())
    expect(refreshed()).toEqual([false, false])
    // 작업을 더 못 찾으면(null) 끝난 것으로 보지 않는다
    qc.setQueryData(keys.openRecommendations, { recommendations: [] })
    onRecommendationJobPolled(qc, job('pending'), null)
    expect(qc.getQueryState(keys.openRecommendations)?.isInvalidated).toBe(false)
  })

  it("'이해함' 기록", async () => {
    await submitRecommendationAnswer(qc, 'r1', 'understood')
    expect(refreshed()).toEqual([true, true])
  })

  it.each(['confused', 'known', 'understood'] as const)(
    '%s 성공 뒤 Galaxy와 검색의 상태를 다시 받는다',
    async (action) => {
      qc.setQueryData(keys.graphSearch('키워드'), { results: [] })
      await submitRecommendationAnswer(qc, 'r1', action)
      expect(refreshed()).toEqual([true, true])
      expect(qc.getQueryState(keys.graphSearch('키워드'))?.isInvalidated).toBe(true)
    },
  )

  it.each([
    ['Galaxy', keys.topicGraph(null)],
    ['검색', keys.graphSearch('키워드')],
  ])(
    '%s의 답 전송 전 첫 조회가 늦게 끝나도 성공 후 상태를 덮지 않는다',
    async (_name, queryKey) => {
      qc.removeQueries({ queryKey })
      const resolve: ((data: { confused: boolean }) => void)[] = []
      const observer = new QueryObserver(qc, {
        queryKey,
        queryFn: () => new Promise<{ confused: boolean }>((done) => resolve.push(done)),
        staleTime: Infinity,
      })
      const unsubscribe = observer.subscribe(() => {})
      try {
        expect(resolve).toHaveLength(1)
        await submitRecommendationAnswer(qc, 'r1', 'confused')
        expect(resolve).toHaveLength(2)
        resolve[1]({ confused: true })
        await vi.waitFor(() => expect(qc.getQueryData(queryKey)).toEqual({ confused: true }))
        resolve[0]({ confused: false })
        await Promise.resolve()
        expect(qc.getQueryData(queryKey)).toEqual({ confused: true })
      } finally {
        unsubscribe()
        qc.clear()
      }
    },
  )

  it('답 전송 실패 시에는 Galaxy와 검색의 서버 상태를 유지한다', async () => {
    qc.setQueryData(keys.graphSearch('키워드'), { results: [] })
    vi.mocked(sendRecommendationFeedback).mockRejectedValue(new ApiError('INTERNAL', '실패', 500))
    await expect(submitRecommendationAnswer(qc, 'r1', 'confused')).rejects.toThrow()
    expect(refreshed()).toEqual([false, false])
    expect(qc.getQueryState(keys.graphSearch('키워드'))?.isInvalidated).toBe(false)
  })

  it('노트 본문 저장으로는 다시 받지 않는다 (페이지 그래프는 다시 받는다)', () => {
    qc.setQueryData(keys.graph, { nodes: [], edges: [] })
    afterNoteSaved(qc, { ...note, body: '바뀐 본문', version: 3 })
    expect(refreshed()).toEqual([false, false])
    expect(qc.getQueryState(keys.graph)?.isInvalidated).toBe(true)
  })

  it('주제 이동은 자리만 있다 (FE에 이동 호출이 아직 없다)', () => {
    expect(GALAXY_REFRESH_REASONS).toHaveProperty('topicMoved')
    expect(Object.keys(GALAXY_REFRESH_REASONS)).toEqual([
      'recommendationCompleted',
      'understood',
      'confused',
      'known',
      'topicCreated',
      'topicRenamed',
      'topicDeleted',
      'topicMoved',
      'noteDeleted',
      'noteMoved',
    ])
  })
})

describe('Galaxy 무효화는 queries.ts의 refreshGalaxy 한 곳에서만', () => {
  /** 테스트가 아닌 src 파일의 원문 (경로 → 내용) */
  const sources = Object.entries(
    import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  )

  it('keys.galaxy를 무효화하는 코드는 refreshGalaxy 하나뿐이다', () => {
    expect(sources.length).toBeGreaterThan(20)
    const hits = sources.flatMap(([file, text]) => {
      const count = (text.match(/invalidateQueries\(\{\s*queryKey:\s*keys\.galaxy\b/g) ?? []).length
      return count > 0 ? [[file, count] as const] : []
    })
    expect(hits).toEqual([['./queries.ts', 1]])
    const queries = sources.find(([file]) => file === './queries.ts')?.[1] ?? ''
    expect(queries).toMatch(
      /export function refreshGalaxy[^{]*\{\s*return qc\.invalidateQueries\(\{ queryKey: keys\.galaxy \}\)/,
    )
  })
})
