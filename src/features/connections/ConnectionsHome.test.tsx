import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Me, OpenRecommendation, OpenRecommendationList } from '../../api'
import { keys } from '../../data/queries'
import {
  ANALYZE_REST_TEXT,
  CONNECTIONS_EMPTY_TEXT,
  CONNECTIONS_TITLE,
  DELETE_EXAMPLES_TEXT,
  TRY_EXAMPLES_TEXT,
} from '../../lib/connectionsHome'
import { CONCLUSION_COPIED_TOAST, CONCLUSION_COPY_FAILED_TOAST } from '../../lib/conclusionMarkdown'
import { notePairWithConnections, startMock, untilIdle, type MockApi } from '../../test/mockSeed'
import { AuthContext } from '../auth/authContext'
import { DISCOVER_COMPACT_TEXT, DISCOVER_EXPAND_ALL_TEXT } from '../discover/TopicGroup'
import { ConnectionsHome } from './ConnectionsHome'
import { COPY_CONCLUSION_TEXT, copyConclusion } from './copyConclusion'

let api: MockApi | undefined
afterEach(async () => {
  await api?.close()
  api = undefined
  vi.unstubAllGlobals()
})

const user = { id: 'user-1', email: 'fixture@example.test' } as Me

function render(qc: QueryClient) {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ user, logout: async () => {}, accountDeleted: () => {} }}>
        <ConnectionsHome onOpen={() => {}} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const count = (html: string, text: string) => html.split(text).length - 1

describe('찾은 연결 화면 (가짜 서버 --connections-home)', () => {
  it('노트가 하나도 없으면 예시 노트로 체험하기를 보인다', async () => {
    api = await startMock({ connectionsHome: true })
    const html = render(await api.seed())
    expect(html).toContain(`>${CONNECTIONS_TITLE}</h1>`)
    expect(html).toContain(TRY_EXAMPLES_TEXT)
    // 분석할 노트가 없어 현황 줄과 예시 지우기는 없다
    expect(html).not.toContain('분석함')
    expect(html).not.toContain(DELETE_EXAMPLES_TEXT)
  })

  it('예시 노트를 넣고 일괄 분석이 끝나면 현황 한 줄과 지우기 버튼이 보인다', async () => {
    api = await startMock({ connectionsHome: true })
    await api.call('POST', '/example-notes')
    await api.call('POST', '/analysis/batch', {})
    await untilIdle(api)
    const html = render(await api.seed())
    const progress = await api.call<{
      noteCount: number
      excludedCount: number
      analyzedCount: number
    }>('GET', '/analysis/progress')
    const total = progress.noteCount - progress.excludedCount
    expect(total).toBeGreaterThan(0)
    expect(html).toContain(`${total}개 중 ${progress.analyzedCount}개 분석함`)
    expect(html).toContain(DELETE_EXAMPLES_TEXT)
    expect(html).not.toContain(TRY_EXAMPLES_TEXT)
    // 끝났으므로 분석 중 표시가 없다
    expect(html).not.toContain('· 분석 중')
  })

  it('분석하지 않은 노트가 남아 있으면 "남은 노트 분석"을 보인다', async () => {
    api = await startMock({ connectionsHome: true })
    await api.call('POST', '/example-notes')
    const html = render(await api.seed())
    expect(html).toContain('개 중 0개 분석함')
    expect(html).toContain(ANALYZE_REST_TEXT)
  })

  it('답 대기 추천을 주제 쌍으로 묶어 최근 순으로 보이고 항목마다 결론 복사가 있다', async () => {
    api = await startMock({ connectionsHome: true })
    await notePairWithConnections(api, ['혼잡 제어', '스케줄링'], ['대기열', '창 크기'])
    await notePairWithConnections(api, ['페이지 교체', '버퍼 풀'], ['교체 정책', '참조 비트'])
    const qc = await api.seed()
    // 가짜 서버의 시각은 초 단위라 두 쌍이 같은 시각일 수 있다. 시각을 정해 두고 받은 순서를 거꾸로 해 화면이 다시 줄 세우는지 본다
    qc.setQueryData<OpenRecommendationList>(keys.openRecommendations, (list) => ({
      ...list!,
      recommendations: list!.recommendations
        .map((r) => ({
          ...r,
          createdAt: r.evidenceA.noteTitle.startsWith('페이지')
            ? '2026-12-02T00:00:00Z'
            : r.evidenceB.noteTitle.startsWith('페이지')
              ? '2026-12-02T00:00:00Z'
              : '2026-12-01T00:00:00Z',
        }))
        .reverse(),
    }))
    const html = render(qc)
    const list = qc.getQueryData<OpenRecommendationList>(keys.openRecommendations)!
    expect(list.recommendations.length).toBeGreaterThan(1)
    // 주제 쌍 묶음 머리와 상단의 간단히 보기가 있다
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain(DISCOVER_COMPACT_TEXT)
    expect(count(html, `>${COPY_CONCLUSION_TEXT}<`)).toBe(list.recommendations.length)
    // 최근 순: 나중에 만든 노트 쌍의 연결이 먼저 온다
    expect(html.lastIndexOf('페이지 교체')).toBeLessThan(html.indexOf('혼잡 제어'))
    expect(html).not.toContain(CONNECTIONS_EMPTY_TEXT)
  })
})

const OS = { id: 'os', name: '운영체제' }
const DB = { id: 'db', name: '데이터베이스' }
const NET = { id: 'net', name: '네트워크' }

function rec(id: string, createdAt: string, topicA = OS, topicB = DB): OpenRecommendation {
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
    evidenceA: ev(`${id}a`),
    evidenceB: ev(`${id}b`),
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

function renderList(recommendations: OpenRecommendation[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.openRecommendations, { recommendations })
  return render(qc)
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')
const day = (d: number) => `2026-12-${String(d).padStart(2, '0')}T00:00:00Z`

describe('찾은 연결 묶음 (FE #179)', () => {
  it('과목을 넘는 연결이 위, 과목 안의 연결이 아래이고 묶음은 가장 새 연결이 든 것부터다', () => {
    const html = renderList([
      // 과목 안 묶음이 가장 새것이어도 아래 구역에 온다
      rec('in1', day(9), OS, OS),
      rec('db1', day(2)),
      rec('db2', day(3)),
      rec('db3', day(1)),
      rec('net1', day(5), OS, NET),
    ])
    expect(html.indexOf('과목을 넘는 연결')).toBeLessThan(html.indexOf('과목 안의 연결'))
    // 연결이 적어도 더 새 연결이 든 묶음(네트워크)이 먼저
    expect(html.indexOf('운영체제와 네트워크의 연결 1개')).toBeLessThan(
      html.indexOf('운영체제와 데이터베이스의 연결 3개'),
    )
    // 묶음 안은 최근 순
    expect(html.indexOf('db2 결론')).toBeLessThan(html.indexOf('db1 결론'))
    expect(html.indexOf('db1 결론')).toBeLessThan(html.indexOf('db3 결론'))
    expect(html.indexOf('과목 안의 연결')).toBeLessThan(html.indexOf('in1 결론'))
  })

  it('펼친 묶음은 연결이 둘 이상일 때만 수 배지를 보인다', () => {
    const html = renderList([rec('db1', day(2)), rec('db2', day(3)), rec('net1', day(5), OS, NET)])
    const heads = html
      .split('<h3')
      .slice(1)
      .map((h) => h.slice(0, h.indexOf('</h3>')))
    const db = heads.find((h) => h.includes('데이터베이스의 연결 2개'))!
    const net = heads.find((h) => h.includes('네트워크의 연결 1개'))!
    expect(db).toContain('확인할 연결 2개')
    expect(net).not.toContain('확인할 연결 1개')
  })

  it('한 묶음은 처음 5개만 보이고 나머지는 "N개 더 보기"', () => {
    const html = renderList(Array.from({ length: 8 }, (_, i) => rec(`r${i}`, day(i + 1))))
    expect(html.match(/r\d 결론/g)).toHaveLength(5)
    expect(text(html)).toContain('3개 더 보기')
    // 가장 새 다섯
    expect(html).toContain('r7 결론')
    expect(html).not.toContain('r2 결론')
  })

  it('기억한 간단히 보기면 모든 묶음이 접히고 머리마다 수 배지가 보인다. "발견"과 따로 기억한다', () => {
    const data = new Map([
      ['capstone.connections.fold.user-1', JSON.stringify({ compact: true, toggled: [] })],
    ])
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem() {} })
    const html = renderList([rec('db1', day(2)), rec('net1', day(5), OS, NET)])
    expect(html).not.toContain('aria-expanded="true"')
    expect(count(html, 'aria-expanded="false"')).toBe(2)
    expect(html).not.toContain('결론</span>')
    expect(text(html)).toContain(DISCOVER_EXPAND_ALL_TEXT)
    const heads = html
      .split('<h3')
      .slice(1)
      .map((h) => h.slice(0, h.indexOf('</h3>')))
    expect(heads.every((h) => h.includes('확인할 연결 1개'))).toBe(true)

    data.clear()
    data.set('capstone.discover.fold.user-1', JSON.stringify({ compact: true, toggled: [] }))
    expect(renderList([rec('db1', day(2))])).toContain('aria-expanded="true"')
  })
})

describe('결론 복사', () => {
  const card = {
    conclusion: '결론 문장',
    evidenceA: {
      noteId: 'a',
      noteTitle: 'A',
      noteVersion: 1,
      startOffset: 0,
      endOffset: 1,
      quote: '가',
    },
    evidenceB: {
      noteId: 'b',
      noteTitle: 'B',
      noteVersion: 1,
      startOffset: 0,
      endOffset: 1,
      quote: '나',
    },
  }

  it('클립보드에 Markdown을 쓰고 알린다', async () => {
    const writeText = vi.fn(async () => {})
    const toast = vi.fn()
    expect(await copyConclusion(card, { writeText }, toast)).toBe(true)
    expect(writeText).toHaveBeenCalledWith('**결론** 결론 문장\n\n- A: 가\n- B: 나')
    expect(toast).toHaveBeenCalledWith('info', CONCLUSION_COPIED_TOAST)
  })

  it('클립보드가 없거나 거절되면 실패로 알린다', async () => {
    const toast = vi.fn()
    expect(await copyConclusion(card, undefined, toast)).toBe(false)
    expect(
      await copyConclusion(card, { writeText: () => Promise.reject(new Error('거절')) }, toast),
    ).toBe(false)
    expect(toast.mock.calls).toEqual([
      ['error', CONCLUSION_COPY_FAILED_TOAST],
      ['error', CONCLUSION_COPY_FAILED_TOAST],
    ])
  })
})
