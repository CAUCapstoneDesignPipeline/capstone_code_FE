import { afterEach, describe, expect, it } from 'vitest'
import type { OpenRecommendation, OpenRecommendationList } from '../api'
import { notePairWithConnections, startMock, type MockApi } from '../test/mockSeed'
import {
  byCheckRank,
  cardsForNote,
  noteCardLimitOf,
  panelCardLimit,
  recentConnections,
} from './openRecommendations'
import { MAX_VISIBLE_RECOMMENDATIONS, splitRecommendations } from './recommendations'

const TOPIC = { id: 'os', name: '운영체제' }

function rec(
  id: string,
  a: string,
  b: string,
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
    topicA: TOPIC,
    topicB: TOPIC,
    createdAt: '2026-12-01T00:00:00Z',
    answeredSameNotes: 0,
    ...extra,
  }
}

/** 패널이 노트 하나에 보이는 카드 id (RecommendPanel과 같은 순서로 부른다) */
function panelIds(list: OpenRecommendationList, noteId: string): string[] {
  const cards = cardsForNote(byCheckRank(list.recommendations), noteId)
  return splitRecommendations(cards, {}, noteCardLimitOf(list)).visible.map((r) => r.id)
}

describe('노트별 카드 장수 (noteCardLimit)', () => {
  it('서버가 주면 그 값을, 없으면 지금의 5를 쓴다', () => {
    expect(noteCardLimitOf({ noteCardLimit: 2 })).toBe(2)
    expect(noteCardLimitOf({})).toBe(MAX_VISIBLE_RECOMMENDATIONS)
    expect(noteCardLimitOf(undefined)).toBe(MAX_VISIBLE_RECOMMENDATIONS)
    // 계약 범위(1~5) 밖이나 정수가 아니면 받지 않은 것으로 본다
    for (const bad of [0, 6, 1.5, -1]) expect(noteCardLimitOf({ noteCardLimit: bad })).toBe(5)
  })

  it('"더 보기"로 펼치면 noteCardLimit을 받은 계정만 한도가 없어진다', () => {
    expect(panelCardLimit({ noteCardLimit: 1 }, false)).toBe(1)
    expect(panelCardLimit({ noteCardLimit: 1 }, true)).toBe(Infinity)
    // 받지 않은 계정(플래그 꺼짐)은 펼친 기록이 남아 있어도 지금처럼 5다
    expect(panelCardLimit({}, true)).toBe(MAX_VISIBLE_RECOMMENDATIONS)
    expect(panelCardLimit({ noteCardLimit: 9 }, true)).toBe(MAX_VISIBLE_RECOMMENDATIONS)
  })

  it('장수는 같은 두 노트의 카드를 한 묶음으로 센다', () => {
    const list = {
      noteCardLimit: 1,
      recommendations: [rec('r1', 'n', 'x'), rec('r2', 'n', 'x'), rec('r3', 'n', 'y')],
    }
    expect(panelIds(list, 'n')).toEqual(['r1', 'r2'])
  })

  it('checkRank가 오면 그 순서로 묶어 앞에서 장수만큼 보인다', () => {
    const list = {
      noteCardLimit: 2,
      recommendations: [
        rec('new', 'n', 'a', { checkRank: 2 }),
        rec('mid', 'n', 'b', { checkRank: 0 }),
        rec('old', 'n', 'c', { checkRank: 1 }),
      ],
    }
    expect(panelIds(list, 'n')).toEqual(['mid', 'old'])
  })

  it('checkRank가 없는 항목(비슷한 개념 추천)은 뒤에 받은 순서대로 둔다', () => {
    const list = [
      rec('x', 'n', 'a'),
      rec('b', 'n', 'b', { checkRank: 1 }),
      rec('a', 'n', 'c', { checkRank: 0 }),
      rec('y', 'n', 'd'),
    ]
    expect(byCheckRank(list).map((r) => r.id)).toEqual(['a', 'b', 'x', 'y'])
  })

  it('플래그가 꺼진 계정(두 필드 없음)은 받은 순서 그대로 앞 5묶음이다', () => {
    const recommendations = Array.from({ length: 7 }, (_, i) => rec(`r${i}`, 'n', `m${i}`))
    expect(byCheckRank(recommendations)).toBe(recommendations)
    expect(panelIds({ recommendations }, 'n')).toEqual(['r0', 'r1', 'r2', 'r3', 'r4'])
  })
})

describe('찾은 연결 목록의 순서', () => {
  it('답 대기 추천만 최근 순으로 둔다', () => {
    const list = [
      rec('old', 'a', 'b', { createdAt: '2026-11-01T00:00:00Z' }),
      rec('answered', 'a', 'c', { createdAt: '2026-12-03T00:00:00Z' }),
      rec('new', 'a', 'd', { createdAt: '2026-12-02T00:00:00Z' }),
      rec('confused', 'a', 'e', { status: 'confused', createdAt: '2026-12-04T00:00:00Z' }),
    ]
    expect(recentConnections(list, { answered: 'known' }).map((r) => r.id)).toEqual(['new', 'old'])
  })
})

describe('가짜 서버의 추천 목록으로 본 장수', () => {
  let api: MockApi | undefined
  afterEach(async () => {
    await api?.close()
    api = undefined
  })

  async function panelFor(options: Parameters<typeof startMock>[0]) {
    api = await startMock(options)
    // 서로 이어지지 않는 노트 쌍 셋
    for (const [other, keyword] of [
      ['스케줄링', '대기열'],
      ['버퍼 풀', '교체'],
      ['라우팅', '경로'],
    ])
      await notePairWithConnections(api, [`${keyword} 노트`, other], [keyword])
    return api.call<OpenRecommendationList>('GET', '/recommendations')
  }

  it('connections_home이 켜지면 서버가 준 장수(--note-card-limit 2)를 따른다', async () => {
    const list = await panelFor({ connectionsHome: true, noteCardLimit: 2 })
    expect(list.noteCardLimit).toBe(2)
    for (const r of list.recommendations) expect(r.checkRank).toBeTypeOf('number')
    expect(noteCardLimitOf(list)).toBe(2)
  })

  it('꺼진 서버는 noteCardLimit·checkRank가 없어 5를 쓴다', async () => {
    const list = await panelFor({})
    expect(list).not.toHaveProperty('noteCardLimit')
    for (const r of list.recommendations) expect(r).not.toHaveProperty('checkRank')
    expect(noteCardLimitOf(list)).toBe(MAX_VISIBLE_RECOMMENDATIONS)
  })
})
