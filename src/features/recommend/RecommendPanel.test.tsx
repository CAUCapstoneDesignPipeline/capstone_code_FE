import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenRecommendation, RecommendationJob } from '../../api'
import { keys, type RecommendationDeck } from '../../data/queries'
import { cardsForNote, panelCardLimit } from '../../lib/openRecommendations'
import { DRAG_HINT, conclusionsFirst, mergeRecommendations } from '../../lib/recommendations'
import { ANALOGY_KIND_LABEL, CONCLUSION_KIND_LABEL } from './AnalogyCard'
import { ANALOGY, ETHERNET_ID, evidence, openAnalogy } from '../../test/analogyFixture'
import { LINK_CONCLUSION, openLink } from '../../test/linkCardFixture'
import {
  LINK_NO_SOURCE_NOTICE,
  LINK_SOURCE_LABEL,
  LINK_WARNING_TEXT,
  LINK_WEB_NOTICE,
} from './linkCardText'
import { InsertBridge, InsertBridgeContext, type InsertTarget } from './insertBridge'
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
function render(
  list: OpenRecommendation[],
  currentId?: string,
  {
    noteCardLimit,
    moreShown,
    job = null,
    opened,
  }: {
    noteCardLimit?: number
    moreShown?: boolean
    job?: RecommendationJob | null
    /** 열린 노트 편집기 (없으면 열린 노트가 없다) */
    opened?: { noteId: string; readOnly?: boolean }
  } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.capabilities, {
    analysisEnabled: true,
    graphEnabled: true,
    discoveriesEnabled: true,
  })
  qc.setQueryData(keys.recommendationJob(NOTE), job)
  qc.setQueryData(keys.note(NOTE), { id: NOTE, title: '이더넷' })
  const open =
    noteCardLimit === undefined
      ? { recommendations: list }
      : { recommendations: list, noteCardLimit }
  qc.setQueryData(keys.openRecommendations, open)
  const merged = mergeRecommendations(
    [],
    null,
    conclusionsFirst(cardsForNote(list, NOTE)),
    {},
    new Set(),
    panelCardLimit(open, moreShown === true),
  )
  const deck: RecommendationDeck = {
    cards: merged.cards,
    currentId: currentId ?? merged.currentId,
    mergedAt: qc.getQueryState(keys.openRecommendations)!.dataUpdatedAt,
    offered: merged.offered,
    ...(moreShown === undefined ? {} : { moreShown }),
  }
  qc.setQueryData(keys.recommendationDeck(NOTE), deck)
  const bridge = new InsertBridge()
  if (opened) {
    const target: InsertTarget = {
      ...opened,
      boundaries: () => [],
      describe: () => null,
      showIndicator: () => {},
      insert: async () => ({ ok: true }),
      save: async () => ({ ok: true }),
    }
    bridge.setTarget(target)
  }
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <InsertBridgeContext.Provider value={bridge}>
        <RecommendPanel
          noteId={NOTE}
          hidden={false}
          onOpenEvidence={() => {}}
          onCollapse={() => {}}
        />
      </InsertBridgeContext.Provider>
    </QueryClientProvider>,
  )
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')
/** 카드 머리의 종류 표시 (연결형 · 대응형) */
const kindOf = (html: string) => (html.match(/class="_kind_[^"]*">([^<]*)</) ?? [])[1] ?? null
/** 답 버튼 줄 */
const footerOf = (html: string) => html.slice(html.indexOf('aria-label="이 추천에 대한 답"'))

const conclusions = [rec('r1', OTHER), rec('r2', THIRD), rec('r3', OTHER)]

describe('추천 패널: 비슷한 개념 카드가 없을 때', () => {
  it('kind가 conclusion으로 와도 필드가 없을 때와 같은 DOM이다 (구역 줄 없음, 머리는 연결형)', () => {
    const before = render(conclusions)
    const withKind = render(conclusions.map((r) => ({ ...r, kind: 'conclusion' as const })))
    expect(withKind).toBe(before)
    expect(before).not.toContain('aria-label="추천 종류"')
    expect(kindOf(before)).toBe(CONCLUSION_KIND_LABEL)
    expect(before).not.toContain(ANALOGY_KIND_LABEL)
    expect(before).not.toContain('<table')
    expect(text(before)).toContain('r1 결론')
    // 넘기기는 묶음(같은 두 노트) 단위 그대로
    expect(text(before)).toContain('1 / 2')
  })

  it('analogy가 빠진 kind=analogy 카드는 연결형(새 결론) 카드로 그린다', () => {
    const { analogy: _omit, ...broken } = openAnalogy()
    const html = render([broken])
    expect(kindOf(html)).toBe(CONCLUSION_KIND_LABEL)
    expect(html).not.toContain('<table')
    expect(text(html)).toContain(ANALOGY.idea)
  })
})

describe('추천 패널: 비슷한 개념 카드가 있을 때', () => {
  // 목록(GET /recommendations)은 두 종류를 한 순서로 준다. 비슷한 개념 카드가 먼저 와도 새 결론 추천을 앞에 둔다
  const mixed = [openAnalogy(), ...conclusions]

  it('구역을 나누지 않고 한 목록으로 넘긴다. 첫 카드는 연결형이다', () => {
    const html = render(mixed)
    expect(html).not.toContain('aria-label="추천 종류"')
    expect(kindOf(html)).toBe(CONCLUSION_KIND_LABEL)
    expect(text(html)).toContain('r1 결론')
    expect(html).not.toContain('<table')
    // 새 결론 두 묶음 + 비슷한 개념 한 묶음
    expect(text(html)).toContain('1 / 3')
  })

  it('비슷한 개념 카드는 머리에 대응형을 보이고 대응 표로 그린다. 같은 목록의 마지막이다', () => {
    const html = render(mixed, 'an-1')
    expect(kindOf(html)).toBe(ANALOGY_KIND_LABEL)
    expect(html).toContain('<table')
    expect(text(html)).toContain(ANALOGY.difference)
    expect(text(html)).not.toContain('결론r1')
    expect(text(html)).toContain('3 / 3')
  })

  it('비슷한 개념 카드도 같은 답 버튼(같은 답 경로)을 쓴다. 넣을 노트가 없으면 끌기 안내 없이 이해함 버튼을 둔다', () => {
    const analogyHtml = render(mixed, 'an-1')
    const conclusionHtml = render(mixed)
    expect(footerOf(analogyHtml)).toBe(footerOf(conclusionHtml))
    expect(text(footerOf(analogyHtml))).toContain('이해함알고 있던 내용이해가 안 됨')
    expect(analogyHtml).not.toContain(DRAG_HINT)
    expect(conclusionHtml).not.toContain(DRAG_HINT)
    // 어느 답도 권하지 않으므로 이해함도 secondary다
    expect(footerOf(analogyHtml)).not.toContain('_primary_')
  })

  it('비슷한 개념 카드만 있으면 그 카드를 대응형으로 보인다', () => {
    const html = render([openAnalogy()])
    expect(kindOf(html)).toBe(ANALOGY_KIND_LABEL)
    expect(html).toContain('<table')
    expect(html).not.toContain('aria-label="추천 넘기기"')
  })
})

describe('추천 패널: 노트별 카드 장수와 "더 보기"', () => {
  // 서로 다른 노트 쌍 여섯 묶음 (한도 5를 넘는다)
  const others = [1, 2, 3, 4, 5, 6].map((i) => `${i}${OTHER.slice(1)}`)
  const six = others.map((o, i) => rec(`g${i + 1}`, o))
  const moreOf = (html: string) => (html.match(/>(\d+)개 더 보기</) ?? [])[1] ?? null

  it('noteCardLimit이 없으면(플래그 꺼짐) "더 보기"가 없고 5묶음만 넘긴다. moreShown이 남아 있어도 같다', () => {
    const html = render(six)
    expect(html).not.toContain('더 보기')
    expect(text(html)).toContain('1 / 5')
    expect(render(six, undefined, { moreShown: true })).toBe(html)
    expect(render(six, undefined, { moreShown: false })).toBe(html)
  })

  it('noteCardLimit이 오면 한도만큼 보이고 나머지 묶음 수를 "더 보기"에 보인다', () => {
    const html = render(conclusions, undefined, { noteCardLimit: 1 })
    // r1·r3은 같은 두 노트라 한 묶음, r2가 남은 한 묶음
    expect(moreOf(html)).toBe('1')
    expect(html).not.toContain('aria-label="추천 넘기기"')
    expect(text(html)).toContain('r1 결론')
  })

  it('한도 안에 다 들어가면 "더 보기"가 없다', () => {
    const html = render(conclusions, undefined, { noteCardLimit: 2 })
    expect(html).not.toContain('더 보기')
    expect(text(html)).toContain('1 / 2')
  })

  it('"더 보기"로 펼치면 나머지 묶음을 모두 넘길 수 있고 버튼은 사라진다', () => {
    expect(moreOf(render(six, undefined, { noteCardLimit: 1 }))).toBe('5')
    const html = render(six, 'g2', { noteCardLimit: 1, moreShown: true })
    expect(html).not.toContain('더 보기')
    expect(text(html)).toContain('2 / 6')
    expect(text(html)).toContain('g2 결론')
  })

  it('비슷한 개념 카드를 보고 있어도 새 결론의 "더 보기"는 그대로다 (한 목록). 비슷한 개념 카드는 한도에 들지 않는다', () => {
    const list = [...conclusions, openAnalogy()]
    expect(moreOf(render(list, undefined, { noteCardLimit: 1 }))).toBe('1')
    const html = render(list, 'an-1', { noteCardLimit: 1 })
    expect(moreOf(html)).toBe('1')
    expect(text(html)).toContain('2 / 2')
  })
})

describe('추천 패널: 비슷한 개념 추천을 기다리는 중 (analogyStatus)', () => {
  const WAITING = '비슷한 개념을 찾는 중'
  const EMPTY_TITLE = '아직 추천할 새로운 지식이 없습니다'
  const jobOf = (
    analogyStatus?: 'pending' | 'completed',
    status: 'pending' | 'completed' = 'completed',
  ) =>
    ({
      id: 'job-1',
      noteId: NOTE,
      status,
      outcome: status === 'pending' ? null : 'NO_RECOMMENDATIONS',
      recommendations: [],
      createdAt: '2026-12-06T05:12:00Z',
      completedAt: status === 'pending' ? null : '2026-12-06T05:12:20Z',
      ...(analogyStatus && { analogyStatus }),
    }) as RecommendationJob
  const waiting = (html: string) => text(html).includes(WAITING)

  it('필드가 없는 완료 응답은 작업이 없을 때와 같은 화면이다 (카드가 있을 때도, 없을 때도)', () => {
    expect(render(conclusions, undefined, { job: jobOf() })).toBe(render(conclusions))
    const empty = render([], undefined, { job: jobOf() })
    expect(empty).toBe(render([]))
    expect(text(empty)).toContain(EMPTY_TITLE)
    expect(waiting(empty)).toBe(false)
  })

  it('처음부터 completed여도 같은 화면이다', () => {
    expect(render(conclusions, undefined, { job: jobOf('completed') })).toBe(render(conclusions))
    expect(waiting(render([], undefined, { job: jobOf('completed') }))).toBe(false)
  })

  it('완료 + pending이면 새 결론 카드는 그대로 보이고 비슷한 개념 구역에 대기 표시만 더한다', () => {
    const html = render(conclusions, undefined, { job: jobOf('pending') })
    const before = render(conclusions)
    expect(text(html)).toContain('r1 결론')
    expect(text(html)).toContain('1 / 2')
    expect(waiting(html)).toBe(true)
    // 회색 막대와 안내 글만 더한다. 카드와 답 버튼은 그대로다
    expect(footerOf(html)).toBe(footerOf(before))
    expect(html).toMatch(/_skeleton_/)
    expect(html).not.toContain(EMPTY_TITLE)
    expect(html).not.toContain('aria-label="추천 종류"')
  })

  it('이미 있던(예전 실행의) 비슷한 개념 카드는 그대로 보이고, 그 구역에 대기 표시만 더한다', () => {
    const mixed = [openAnalogy(), ...conclusions]
    const html = render(mixed, 'an-1', { job: jobOf('pending') })
    const before = render(mixed, 'an-1')
    expect(kindOf(html)).toBe(ANALOGY_KIND_LABEL)
    expect(html).toContain('<table')
    expect(text(html)).toContain(ANALOGY.difference)
    expect(waiting(html)).toBe(true)
    expect(footerOf(html)).toBe(footerOf(before))
    expect(kindOf(html)).toBe(kindOf(before))
  })

  it('카드가 하나도 없으면 "추천 없음" 대신 대기 표시를 보인다', () => {
    const html = render([], undefined, { job: jobOf('pending') })
    expect(waiting(html)).toBe(true)
    expect(html).toMatch(/_skeleton_/)
    // 분석 중 화면(Analyzing)처럼 aria-busy라 등장 애니메이션(.body:not([aria-busy]))이 자리 표시에 걸리지 않는다
    expect(html).toMatch(/<div class="_body_[^"]*" aria-busy="true">/)
    for (const confirmed of [EMPTY_TITLE, '추천을 모두 확인했습니다', '분석하지 못했습니다']) {
      expect(text(html)).not.toContain(confirmed)
    }
  })

  it('끝난 뒤(completed·필드 없음)에는 대기 표시가 없다', () => {
    for (const analogyStatus of ['completed', undefined] as const) {
      const html = render(conclusions, undefined, { job: jobOf(analogyStatus) })
      expect(waiting(html)).toBe(false)
    }
  })

  it('작업이 아직 진행 중이면 분석 중 화면 그대로이고 비슷한 개념 대기는 따로 보이지 않는다', () => {
    const html = render([], undefined, { job: jobOf(undefined, 'pending') })
    expect(text(html)).toContain('분석하고 있습니다')
    expect(waiting(html)).toBe(false)
  })
})

describe('추천 패널: 답 버튼 (이해함은 끌어 놓기로)', () => {
  /** 답 버튼 줄의 버튼 글 */
  const labelsOf = (html: string) =>
    footerOf(html)
      .split('<button')
      .slice(1)
      .map((b) => text(`<button${b}`.slice(0, `<button${b}`.indexOf('</button>') + 9)))

  it('이 노트가 열려 있어 끌어 놓을 수 있으면 이해함 버튼이 없다', () => {
    const html = render(conclusions, undefined, { opened: { noteId: NOTE } })
    expect(labelsOf(html)).toEqual(['알고 있던 내용', '이해가 안 됨'])
    expect(html).toContain('draggable="true"')
  })

  it('끌어 놓을 수 없으면(열린 노트 없음 · 다른 노트 · 읽기 전용) 이해함 버튼을 보인다', () => {
    for (const opened of [undefined, { noteId: OTHER }, { noteId: NOTE, readOnly: true }]) {
      expect(labelsOf(render(conclusions, undefined, { opened }))).toEqual([
        '이해함',
        '알고 있던 내용',
        '이해가 안 됨',
      ])
    }
  })

  it('답 버튼은 모두 secondary 모양이다 (어느 답도 권하지 않는다)', () => {
    const footer = footerOf(render(conclusions))
    expect(footer).not.toMatch(/_primary_/)
    expect(footer.match(/_secondary_/g)).toHaveLength(3)
  })
})

describe('추천 패널: 연결형 카드 (kind=link, docs #92)', () => {
  // 연결형 카드의 근거 A는 지금 노트(이 패널의 노트)다. 테스트의 패널 노트에 맞춰 A의 노트를 바꾼다
  const mine = (card: OpenRecommendation): OpenRecommendation => ({
    ...card,
    evidenceA: { ...card.evidenceA, noteId: NOTE },
  })
  const normal = mine(openLink('ln-1'))
  const warned = mine(
    openLink('ln-2', { reach: 'hop', warnings: ['note_may_be_wrong', 'conclusion_may_be_wrong'] }),
  )

  it('머리는 연결형이고, 외부 지식 줄에 웹 출처를 붙이고, 웹 내용과 보증하지 않는다는 안내를 보인다', () => {
    const html = render([normal])
    expect(kindOf(html)).toBe(CONCLUSION_KIND_LABEL)
    expect(text(html)).toContain(`${LINK_SOURCE_LABEL} · rfc-editor.org/rfc/rfc9110`)
    expect(html).toContain(
      `aria-label="${LINK_SOURCE_LABEL} rfc-editor.org/rfc/rfc9110 (새 탭에서 열림)"`,
    )
    expect(text(html)).toContain(LINK_WEB_NOTICE)
    expect(html).not.toContain('aria-label="확인 모델의 경고"')
    // 결론 · 근거 · 답 버튼은 새 결론 카드와 같다
    expect(text(html)).toContain(LINK_CONCLUSION)
    expect(footerOf(html)).toBe(footerOf(render(conclusions)))
  })

  it('경고는 결론 상자 안에 계약의 문구로 보이고 색 대신 아이콘과 글로 알린다', () => {
    const html = render([warned])
    const box = html.slice(html.indexOf('id="recommend-conclusion"'))
    expect(text(box)).toContain(LINK_WARNING_TEXT.note_may_be_wrong)
    expect(text(box)).toContain(LINK_WARNING_TEXT.conclusion_may_be_wrong)
    expect(html.match(/결론이 틀렸을 수 있음/g)).toHaveLength(1)
    // reach는 보이지 않는다
    expect(text(html)).not.toContain('hop')
  })

  it('출처가 없으면 외부 지식 줄 없이 보증하지 않는다는 안내만 보인다', () => {
    const html = render([mine(openLink('ln-3', undefined, null))])
    expect(text(html)).not.toContain(LINK_SOURCE_LABEL)
    expect(text(html)).toContain(LINK_NO_SOURCE_NOTICE)
    expect(text(html)).not.toContain(LINK_WEB_NOTICE)
  })

  it('깨진 주소는 링크 없이 글로만 보이고, 긴 요약·긴 주소도 그대로 실린다', () => {
    const longUrl = `https://example.com/${'a'.repeat(300)}?q=${'b'.repeat(100)}`
    const broken = render([
      mine(openLink('ln-4', undefined, { summary: '요약', sourceUrl: 'ht!tp:/broken url' })),
    ])
    expect(broken).not.toContain('href=')
    expect(text(broken)).toContain(`${LINK_SOURCE_LABEL} · ht!tp:/broken url`)
    const long = render([
      mine(openLink('ln-5', undefined, { summary: '긴 요약 '.repeat(200), sourceUrl: longUrl })),
    ])
    expect(long).toContain(`href="${longUrl}"`)
    expect(text(long)).toContain('긴 요약 '.repeat(200).trim())
  })

  it('새 결론 카드와 섞이면 새 결론 카드 뒤에 놓이고, 새 결론 카드에는 웹 출처 안내가 없다', () => {
    const html = render([normal, ...conclusions])
    expect(text(html)).toContain('r1 결론')
    expect(text(html)).not.toContain(LINK_WEB_NOTICE)
    expect(text(html)).toContain('1 / 3')
    const last = render([normal, ...conclusions], 'ln-1')
    expect(text(last)).toContain(LINK_WEB_NOTICE)
    expect(text(last)).toContain('3 / 3')
  })
})
