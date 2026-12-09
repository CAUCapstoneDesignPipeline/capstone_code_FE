import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it } from 'vitest'
import { afterNoteDeleted, afterNoteLinkDeleted, keys } from './queries'

describe('노트를 지운 뒤 다시 받는 것', () => {
  let qc: QueryClient
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  const deck = { cards: [], currentId: 'r1', mergedAt: 1, offered: 2 }

  beforeEach(() => {
    qc = new QueryClient()
    for (const id of ['n1', 'n2']) {
      qc.setQueryData(keys.note(id), { id })
      qc.setQueryData(keys.noteAnalysis(id), { id })
      qc.setQueryData(keys.recommendationJob(id), { id })
      qc.setQueryData(keys.recommendationDeck(id), deck)
      qc.setQueryData(keys.noteReminders(id), { items: [] })
    }
    qc.setQueryData(keys.bridges, { topics: [], bridges: [] })
    qc.setQueryData(keys.openRecommendations, [])
    qc.setQueryData(keys.analysisProgress, {})
  })

  it('지운 노트의 캐시는 버린다', () => {
    afterNoteDeleted(qc, 'n1')
    expect(qc.getQueryData(keys.note('n1'))).toBeUndefined()
    expect(qc.getQueryData(keys.noteAnalysis('n1'))).toBeUndefined()
    expect(qc.getQueryData(keys.recommendationJob('n1'))).toBeUndefined()
    expect(qc.getQueryData(keys.recommendationDeck('n1'))).toBeUndefined()
  })

  it('다른 노트의 분석·추천 작업·알림과 추천·그래프를 다시 받는다', () => {
    afterNoteDeleted(qc, 'n1')
    expect(stale(keys.noteAnalysis('n2'))).toBe(true)
    expect(stale(keys.recommendationJob('n2'))).toBe(true)
    expect(stale(keys.noteReminders('n2'))).toBe(true)
    expect(stale(keys.openRecommendations)).toBe(true)
    expect(stale(keys.bridges)).toBe(true)
    expect(stale(keys.analysisProgress)).toBe(true)
  })

  it('다른 노트의 추천 카드 목록은 그대로 둔다 (다시 받으면 보던 카드가 비워진다)', () => {
    afterNoteDeleted(qc, 'n1')
    expect(qc.getQueryData(keys.recommendationDeck('n2'))).toBe(deck)
    expect(stale(keys.recommendationDeck('n2'))).toBe(false)
  })

  it('연결을 끊으며 노트를 지우면 같은 것을 다시 받는다', () => {
    afterNoteLinkDeleted(qc, 'delete')
    expect(stale(keys.noteAnalysis('n2'))).toBe(true)
    expect(stale(keys.recommendationJob('n2'))).toBe(true)
    expect(stale(keys.bridges)).toBe(true)
    expect(qc.getQueryData(keys.recommendationDeck('n2'))).toBe(deck)
  })

  it('노트를 남기고 끊으면 분석·추천 작업은 건드리지 않는다', () => {
    afterNoteLinkDeleted(qc, 'keep')
    expect(stale(keys.noteAnalysis('n2'))).toBe(false)
    expect(stale(keys.recommendationJob('n2'))).toBe(false)
  })
})
