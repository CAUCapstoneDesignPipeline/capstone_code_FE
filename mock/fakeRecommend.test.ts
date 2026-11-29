import { afterEach, expect, it, vi } from 'vitest'
import { createRecommendationQueue } from './fakeRecommend.mjs'

afterEach(() => vi.useRealTimers())

it('evidence_lost로 갱신된 추천의 confused 키워드는 더 이상 표시하지 않는다', async () => {
  vi.useFakeTimers()
  const notes = ['a', 'b'].map((id) => ({
    id,
    title: id,
    body: '**WAL**을 쓴다.\n**TTL**을 정한다.',
    version: 0,
  }))
  const queue = createRecommendationQueue(
    {
      getNote: (id) => notes.find((n) => n.id === id),
      allNotes: () => notes,
      now: () => new Date().toISOString(),
    },
    { runMs: 1 },
  )
  const first = queue.request(notes[0])
  await vi.advanceTimersByTimeAsync(1)
  const card = queue.get(first.id)!.recommendations[1]
  expect(card.relatedKeywords).toContain('TTL')
  expect(queue.feedback(card.id, 'confused')).toBe('ok')
  expect(queue.isKeywordConfused('ttl')).toBe(true)
  const second = queue.request(notes[0])
  await vi.advanceTimersByTimeAsync(1)
  expect(
    queue.get(second.id)!.recommendations.find((r: { id: string }) => r.id === card.id)?.freshness,
  ).toBe('evidence_lost')
  expect(queue.isKeywordConfused('ttl')).toBe(false)
})
