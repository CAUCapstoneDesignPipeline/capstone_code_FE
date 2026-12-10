import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Me, OpenRecommendation } from '../../api'
import { keys } from '../../data/queries'
import { AuthContext } from '../auth/authContext'
import { DISCOVER_COMPACT_TEXT, DISCOVER_EMPTY_TEXT, DiscoverView } from './DiscoverView'

const user = { id: 'user-1', email: 'fixture@example.test' } as Me
const OS = { id: 'os', name: '운영체제' }
const DB = { id: 'db', name: '데이터베이스' }

function rec(
  id: string,
  a: string,
  b: string,
  topicA = OS,
  topicB = DB,
  createdAt = '2026-12-01T00:00:00Z',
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
    createdAt,
    answeredSameNotes: 0,
  } as OpenRecommendation
}

afterEach(() => vi.unstubAllGlobals())

function render(recommendations: OpenRecommendation[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.openRecommendations, { recommendations })
  qc.setQueryData(keys.topics, {
    topics: [
      { ...OS, parentId: null, sortOrder: 0, noteCount: 0, colorSlot: 1, createdAt: '' },
      { ...DB, parentId: null, sortOrder: 1, noteCount: 0, colorSlot: 2, createdAt: '' },
    ],
    unassignedNoteCount: 0,
  })
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ user, logout: async () => {}, accountDeleted: () => {} }}>
        <DiscoverView onOpen={() => {}} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')

describe('"발견" 화면 (주제색·라벨 설계서 8장)', () => {
  it('과목을 넘는 연결이 위, 과목 안의 연결이 아래. 묶음 머리는 주제 이름과 수로 읽힌다', () => {
    // 과목 안 묶음이 더 많아도 아래에 온다
    const html = render([
      rec('r1', 'a', 'b', OS, OS),
      rec('r2', 'c', 'd', OS, OS),
      rec('r3', 'e', 'f', OS, DB),
    ])
    expect(html.indexOf('과목을 넘는 연결')).toBeLessThan(html.indexOf('과목 안의 연결'))
    expect(html).toContain('aria-label="운영체제와 데이터베이스의 연결 1개"')
    expect(html).toContain('aria-label="운영체제 안의 연결 2개"')
    expect(html).toContain('aria-expanded="true"')
    // 상단은 까만 배지와 간단히 보기
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    expect(header).toContain('확인할 연결 3개')
    expect(header).toContain(DISCOVER_COMPACT_TEXT)
  })

  it('비어 있는 구역은 제목째 숨긴다', () => {
    const html = render([rec('r1', 'a', 'b', OS, DB)])
    expect(html).toContain('과목을 넘는 연결')
    expect(html).not.toContain('과목 안의 연결')
  })

  it('한 묶음은 처음 5개만 보이고 나머지는 "N개 더 보기"', () => {
    const list = Array.from({ length: 8 }, (_, i) => rec(`r${i}`, `a${i}`, `b${i}`))
    const html = render(list)
    expect(html.match(/r\d 결론/g)).toHaveLength(5)
    expect(text(html)).toContain('3개 더 보기')
  })

  it('노트 줄은 두 제목을 양쪽 화살표로 잇는다', () => {
    const html = render([rec('r1', 'a', 'b')])
    // 화면 낭독기는 "a 제목과 b 제목"으로 읽는다 (화살표 아이콘은 숨긴다)
    expect(text(html)).toContain('a 제목과 b 제목')
  })

  it('기억한 간단히 보기면 묶음이 접히고 수 배지가 보인다', () => {
    const data = new Map([
      ['capstone.discover.fold.user-1', JSON.stringify({ compact: true, toggled: [] })],
    ])
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem() {} })
    const html = render([rec('r1', 'a', 'b')])
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('r1 결론')
    expect(text(html)).toContain('모두 펼치기')
    expect(html.slice(html.indexOf('<h3')).match(/확인할 연결 1개/)).not.toBeNull()
  })

  it('지난번에 본 뒤 생긴 연결은 맨 위 "새로 찾음"에 따로 묶고 상단에 수를 적는다', () => {
    const data = new Map([['capstone.discovery.seen.user-1', '2026-12-02T00:00:00Z']])
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem() {} })
    const html = render([
      rec('new1', 'a', 'b', OS, DB, '2026-12-03T00:00:00Z'),
      rec('old1', 'c', 'd', OS, DB, '2026-12-01T00:00:00Z'),
      rec('old2', 'e', 'f', OS, OS, '2026-12-01T00:00:00Z'),
    ])
    const body = text(html)
    // 새 항목만 위로 오고, 같은 주제 쌍의 예전 항목은 아래 구역에 남는다
    expect(body.indexOf('새로 찾음 · 1')).toBeLessThan(body.indexOf('new1 결론'))
    expect(body.indexOf('new1 결론')).toBeLessThan(body.indexOf('과목을 넘는 연결'))
    expect(body.indexOf('과목을 넘는 연결')).toBeLessThan(body.indexOf('old1 결론'))
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    expect(text(header)).toContain('지난번 이후 새 연결 1개')
    expect(header).toContain('확인할 연결 3개')
  })

  it('처음 여는 사용자는 새로 찾음 없이 지금처럼 보인다', () => {
    const html = render([rec('r1', 'a', 'b', OS, DB, '2026-12-03T00:00:00Z')])
    expect(text(html)).not.toContain('새로 찾음')
    expect(text(html)).not.toContain('지난번 이후')
  })

  it('연결이 없으면 빈 안내만 보인다', () => {
    const html = render([])
    expect(html).toContain(DISCOVER_EMPTY_TEXT)
    expect(html).not.toContain(DISCOVER_COMPACT_TEXT)
  })
})
