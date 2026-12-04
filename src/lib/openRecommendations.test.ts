import { describe, expect, it } from 'vitest'
import type { OpenRecommendation } from '../api'
import { cardsForNote } from './openRecommendations'

const OS = { id: 'os', name: '운영체제' }
const DB = { id: 'db', name: '데이터베이스' }

function rec(
  id: string,
  a: string,
  b: string,
  topicA = OS,
  topicB = DB,
  extra: Partial<OpenRecommendation> = {},
): OpenRecommendation {
  const ev = (noteId: string) => ({
    noteId,
    noteTitle: `${noteId} 제목`,
    noteVersion: 1,
    startOffset: 0,
    endOffset: 2,
    quote: `${noteId} 문장`,
  })
  return {
    id,
    revision: 1,
    freshness: 'current',
    evidenceA: ev(a),
    evidenceB: ev(b),
    externalKnowledge: null,
    conclusion: `${id} 결론`,
    relatedKeywords: [],
    status: 'pending',
    topicA,
    topicB,
    createdAt: '2026-12-01T00:00:00Z',
    ...extra,
  }
}

describe('노트 패널의 카드 (cardsForNote)', () => {
  it('근거 B 쪽 노트를 열어도 카드가 오고, 근거 A가 그 노트가 되게 돌린다', () => {
    const list = [rec('r1', 'p', 'q'), rec('r2', 'x', 'y')]
    expect(cardsForNote(list, 'p').map((c) => c.evidenceA.noteId)).toEqual(['p'])
    const fromB = cardsForNote(list, 'q')
    expect(fromB.map((c) => [c.id, c.evidenceA.noteId, c.evidenceB.noteId])).toEqual([
      ['r1', 'q', 'p'],
    ])
    // 목록 항목의 덧붙은 값(status, topicA 등)은 카드에 넣지 않는다
    expect(Object.keys(fromB[0]).sort()).toEqual(
      [
        'conclusion',
        'evidenceA',
        'evidenceB',
        'externalKnowledge',
        'freshness',
        'id',
        'relatedKeywords',
        'revision',
      ].sort(),
    )
  })

  it('이해가 안 됨만 남긴 추천도 패널에는 남는다', () => {
    const list = [rec('r1', 'p', 'q', OS, DB, { status: 'confused' })]
    expect(cardsForNote(list, 'p')).toHaveLength(1)
  })
})
