import { afterEach, expect, it, vi } from 'vitest'
import { createRecommendationQueue } from './fakeRecommend.mjs'

afterEach(() => vi.useRealTimers())

it('근거 문장이 본문에서 사라지면 답할 수 없고 목록에서 빠지며, 되돌리면 confused로 다시 보인다', async () => {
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
  const card = queue
    .get(first.id)!
    .recommendations.find((r: { relatedKeywords: string[] }) => r.relatedKeywords.includes('TTL'))
  expect(queue.feedback(card.id, 'confused')).toBe('ok')
  notes[0].body = '**WAL**을 쓴다.'
  // 근거가 사라진 추천에는 답할 수 없고, 목록에서도 빠진다
  expect(queue.feedback(card.id, 'understood')).toBe('stale')
  expect(queue.open().some((r: { id: string }) => r.id === card.id)).toBe(false)
  notes[0].body = '**WAL**을 쓴다.\n**TTL**을 정한다.'
  expect(queue.open().find((r: { id: string }) => r.id === card.id)?.status).toBe('confused')
})
