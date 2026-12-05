import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenRecommendation } from '../../api'
import { keys, type RecommendationDeck } from '../../data/queries'
import { cardsForNote } from '../../lib/openRecommendations'
import { conclusionsFirst, mergeRecommendations } from '../../lib/recommendations'
import { ANALOGY_KIND_LABEL } from './AnalogyCard'
import { ANALOGY, ETHERNET_ID, evidence, openAnalogy } from '../../test/analogyFixture'
import { RecommendPanel } from './RecommendPanel'

// 서버 그리기(renderToStaticMarkup)에는 useSyncExternalStore의 서버 값이 필요하다. 테스트에서만 지금 값을 쓴다
vi.mock('react', async (importOriginal) => {
  const React = await importOriginal<typeof import('react')>()
  return {
    ...React,
    useSyncExternalStore: <T,>(
      subscribe: (listener: () => void) => () => void,
      get: () => T,
      getServer?: () => T,
    ) => React.useSyncExternalStore(subscribe, get, getServer ?? get),
  }
})

const NOTE = ETHERNET_ID
const OTHER = '22222222-2222-4222-8222-222222222222'
const THIRD = '33333333-3333-4333-8333-333333333333'

function rec(
  id: string,
  other: string,
  extra: Partial<OpenRecommendation> = {},
): OpenRecommendation {
  return {
    id,
    revision: 1,
    freshness: 'current',
    evidenceA: evidence(NOTE, '이더넷', `${id} A 문장`),
    evidenceB: evidence(other, `${other.slice(0, 4)} 제목`, `${id} B 문장`),
    externalKnowledge: null,
    conclusion: `${id} 결론`,
    relatedKeywords: [],
    status: 'pending',
    topicA: { id: 'net', name: '네트워크' },
    topicB: { id: 'os', name: '운영체제' },
    createdAt: '2026-12-01T00:00:00Z',
    answeredSameNotes: 0,
    ...extra,
  }
}

/**
 * 패널을 그린다. 합치기(효과)는 서버 그리기에서 돌지 않으므로, 패널이 목록을 받았을 때 하는 일을 그대로 해 덱을 넣어 둔다:
 * 이 노트의 카드로 돌리고(cardsForNote), 새 결론 추천을 앞에 두고(conclusionsFirst), 처음 합친다(mergeRecommendations)
 */
function render(list: OpenRecommendation[], currentId?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.capabilities, {
    analysisEnabled: true,
    graphEnabled: true,
    discoveriesEnabled: true,
  })
  qc.setQueryData(keys.recommendationJob(NOTE), null)
  qc.setQueryData(keys.note(NOTE), { id: NOTE, title: '이더넷' })
  qc.setQueryData(keys.openRecommendations, { recommendations: list })
  const merged = mergeRecommendations([], null, conclusionsFirst(cardsForNote(list, NOTE)), {})
  const deck: RecommendationDeck = {
    cards: merged.cards,
    currentId: currentId ?? merged.currentId,
    mergedAt: qc.getQueryState(keys.openRecommendations)!.dataUpdatedAt,
    offered: merged.offered,
  }
  qc.setQueryData(keys.recommendationDeck(NOTE), deck)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <RecommendPanel
        noteId={NOTE}
        hidden={false}
        onOpenEvidence={() => {}}
        onCollapse={() => {}}
      />
    </QueryClientProvider>,
  )
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')
/** 구역 고르기 줄 */
const sectionsOf = (html: string) => {
  const at = html.indexOf('aria-label="추천 종류"')
  return at < 0 ? null : html.slice(html.indexOf('>', at) + 1, html.indexOf('</div>', at))
}
/** 구역 고르기 줄에서 고른 구역의 글 */
const pressedOf = (sections: string) =>
  sections
    .split('<button')
    .filter((b) => b.includes('aria-pressed="true"'))
    .map((b) => text(`<button${b}`))
/** 답 버튼 줄 */
const footerOf = (html: string) => html.slice(html.indexOf('aria-label="이 추천에 대한 답"'))

const conclusions = [rec('r1', OTHER), rec('r2', THIRD), rec('r3', OTHER)]

describe('추천 패널: 비슷한 개념 카드가 없을 때', () => {
  it('kind가 conclusion으로 와도 필드가 없을 때와 같은 DOM이다 (구역 줄·종류 표시 없음)', () => {
    const before = render(conclusions)
    const withKind = render(conclusions.map((r) => ({ ...r, kind: 'conclusion' as const })))
    expect(withKind).toBe(before)
    expect(sectionsOf(before)).toBeNull()
    expect(before).not.toContain(ANALOGY_KIND_LABEL)
    expect(before).not.toContain('<table')
    expect(text(before)).toContain('r1 결론')
    // 넘기기는 묶음(같은 두 노트) 단위 그대로
    expect(text(before)).toContain('1 / 2')
  })

  it('analogy가 빠진 kind=analogy 카드는 새 결론 카드로 그리고 구역도 나누지 않는다', () => {
    const { analogy: _omit, ...broken } = openAnalogy()
    const html = render([broken])
    expect(sectionsOf(html)).toBeNull()
    expect(html).not.toContain('<table')
    expect(text(html)).toContain(ANALOGY.idea)
  })
})

describe('추천 패널: 비슷한 개념 카드가 있을 때', () => {
  // 목록(GET /recommendations)은 두 종류를 한 순서로 준다. 비슷한 개념 카드가 먼저 와도 처음 구역은 새 결론 추천이다
  const mixed = [openAnalogy(), ...conclusions]

  it('구역 줄이 생기고 처음 열리는 구역은 새 결론 추천이다', () => {
    const html = render(mixed)
    const sections = sectionsOf(html)
    expect(sections).not.toBeNull()
    expect(text(sections!)).toBe(`새 결론2${ANALOGY_KIND_LABEL}1`)
    expect(pressedOf(sections!)).toEqual(['새 결론2'])
    // 보이는 카드는 새 결론 추천이고, 넘기기는 그 구역의 묶음만 센다
    expect(text(html)).toContain('r1 결론')
    expect(html).not.toContain('<table')
    expect(text(html)).toContain('1 / 2')
  })

  it('비슷한 개념 구역을 고르면 그 카드를 대응 표로 그린다. 넘기기는 그 구역만 센다', () => {
    const html = render(mixed, 'an-1')
    const sections = sectionsOf(html)!
    expect(pressedOf(sections)).toEqual([`${ANALOGY_KIND_LABEL}1`])
    expect(html).toContain('<table')
    expect(text(html)).toContain(ANALOGY.difference)
    expect(text(html)).not.toContain('결론r1')
    // 한 장뿐이라 넘기기가 없다
    expect(html).not.toContain('aria-label="추천 넘기기"')
  })

  it('비슷한 개념 카드도 끌기 손잡이와 같은 답 버튼(같은 답 경로)을 쓴다', () => {
    const analogyHtml = render(mixed, 'an-1')
    const conclusionHtml = render(mixed)
    expect(footerOf(analogyHtml)).toBe(footerOf(conclusionHtml))
    expect(text(footerOf(analogyHtml))).toContain('이해함알고 있던 내용이해가 안 됨')
    expect(analogyHtml).toContain('카드를 노트로 끌어 놓으면 이해함으로 기록')
  })

  it('비슷한 개념 카드만 있으면 그 구역을 열고, 비어 있는 새 결론 구역은 고를 수 없다', () => {
    const html = render([openAnalogy()])
    const sections = sectionsOf(html)!
    expect(text(sections)).toBe(`새 결론0${ANALOGY_KIND_LABEL}1`)
    expect(sections).toContain('disabled=""')
    expect(pressedOf(sections)).toEqual([`${ANALOGY_KIND_LABEL}1`])
    expect(html).toContain('<table')
  })
})
