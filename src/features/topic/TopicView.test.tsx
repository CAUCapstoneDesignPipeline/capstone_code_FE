import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Me, NoteSummary, OpenRecommendation, Topic } from '../../api'
import type { Bridge } from '../../api/bridges'
import { keys } from '../../data/queries'
import { AuthContext } from '../auth/authContext'
import {
  TOPIC_NO_CONNECTED_TEXT,
  TOPIC_NO_NOTES_TEXT,
  TOPIC_NO_WAITING_TEXT,
  TopicView,
} from './TopicView'

const user = { id: 'user-1', email: 'fixture@example.test' } as Me
const topic = (id: string, parentId: string | null, noteCount: number, slot: number | null) =>
  ({
    id,
    parentId,
    name: id === 'algo' ? '알고리즘' : id === 'ai' ? '인공지능' : '하위',
    sortOrder: 0,
    noteCount,
    colorSlot: slot,
    createdAt: '2026-12-01T00:00:00Z',
  }) as Topic
const note = (id: string, topicId: string, updatedAt: string) =>
  ({ id, topicId, title: `${id} 제목`, version: 1, snippet: '', updatedAt }) as NoteSummary
const ev = (noteId: string) => ({
  noteId,
  noteTitle: `${noteId} 제목`,
  noteVersion: 1,
  startOffset: 0,
  endOffset: 1,
  quote: 'q',
})
const ALGO = { id: 'algo', name: '알고리즘' }
const AI = { id: 'ai', name: '인공지능' }
const rec = (id: string, a: string, b: string) =>
  ({
    id,
    revision: 1,
    freshness: 'current',
    status: 'pending',
    evidenceA: ev(a),
    evidenceB: ev(b),
    externalKnowledge: null,
    conclusion: `${id} 결론`,
    relatedKeywords: [],
    topicA: ALGO,
    topicB: AI,
    createdAt: '2026-12-01T00:00:00Z',
    answeredSameNotes: 0,
  }) as OpenRecommendation
const bridge = (id: string, status: Bridge['status']) =>
  ({
    id,
    status,
    answeredAt: '2026-12-01T00:00:00Z',
    conclusion: `${id} 결론`,
    a: { topic: ALGO, evidence: ev('n1') },
    b: { topic: AI, evidence: ev('n9') },
    crossTopic: true,
  }) as unknown as Bridge

const topics = [topic('algo', null, 2, 1), topic('sub', 'algo', 1, null), topic('ai', null, 1, 2)]
const notes = [
  note('n1', 'algo', '2026-12-01T00:00:00Z'),
  note('n2', 'algo', '2026-12-04T00:00:00Z'),
  note('n3', 'sub', '2026-12-04T00:00:00Z'),
  note('n9', 'ai', '2026-12-04T00:00:00Z'),
]

function render(
  topicId: string,
  {
    open = [] as OpenRecommendation[],
    bridges = [] as Bridge[],
    graph = true,
    allNotes = notes,
  } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.topics, { topics, unassignedNoteCount: 0 })
  qc.setQueryData([...keys.noteLists, 'all'], allNotes)
  qc.setQueryData(keys.openRecommendations, { recommendations: open })
  qc.setQueryData(keys.capabilities, {
    analysisEnabled: true,
    graphEnabled: graph,
    discoveriesEnabled: true,
  })
  qc.setQueryData(keys.features, {
    graphV2Enabled: true,
    graphV2StarfieldEnabled: false,
    graphV2SandEnabled: false,
  })
  qc.setQueryData(keys.bridges, { bridges, topics: [], pending: [], summary: {} })
  const noop = () => {}
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ user, logout: async () => {}, accountDeleted: () => {} }}>
        <TopicView
          topicId={topicId}
          onOpenNote={noop}
          onOpenTopic={noop}
          onOpenDiscover={noop}
          onOpenGraph={noop}
          onOpenDiscovery={noop}
          onOpenEvidence={noop}
          onCreateNote={noop}
          creatingNote={false}
        />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const text = (html: string) => html.replace(/<[^>]+>/g, '')

describe('주제 화면 (주제색·라벨 설계서 9장)', () => {
  it('할 일이 있으면 확인할 연결과 다시 볼 연결을 옅은 면에, 수는 하위 주제 노트까지 센다', () => {
    const html = render('algo', {
      open: [rec('r1', 'n3', 'n9'), rec('r2', 'n9', 'n9')],
      bridges: [bridge('b1', 'confused'), bridge('b2', 'understood')],
    })
    expect(html).toContain('_todo_')
    // r1은 하위 주제의 노트가 근거라 들어가고, r2는 이 주제와 무관하다
    const todo = html.slice(html.indexOf('_todo_'), html.indexOf('topic-connected'))
    expect(text(todo)).toContain('확인할 연결 1개')
    expect(text(todo)).toContain('발견에서 모두 보기')
    expect(text(todo)).toContain('다시 볼 연결 1개')
    expect(text(todo)).toContain('b1 결론')
    expect(text(todo)).not.toContain('b2 결론')
    // 이어진 과목: 인공지능 2 (이해 안 됨 + 이해함)
    expect(text(html)).toContain('인공지능')
    expect(text(html)).toContain('연결 2개')
    expect(text(html)).toContain('그래프에서 보기')
  })

  it('할 일이 없으면 면을 만들지 않고 확인할 연결도 옆 제목으로 한 줄', () => {
    const html = render('algo')
    expect(html).not.toContain('_todo_')
    expect(text(html)).toContain(TOPIC_NO_WAITING_TEXT)
    expect(text(html)).toContain(TOPIC_NO_CONNECTED_TEXT)
    expect(text(html)).not.toContain('다시 볼 연결')
  })

  it('노트 구역: 하위 주제가 먼저, 그 아래 노트는 최근에 고친 순. 수는 하위 주제 노트까지', () => {
    const html = render('algo', { open: [rec('r1', 'n1', 'n9')] })
    const notesPart = text(html.slice(html.indexOf('<h2 id="topic-notes"')))
    expect(notesPart.startsWith('노트3노트 3개')).toBe(true)
    expect(notesPart.indexOf('하위')).toBeLessThan(notesPart.indexOf('n2 제목'))
    expect(notesPart.indexOf('n2 제목')).toBeLessThan(notesPart.indexOf('n1 제목'))
    // 노트 줄의 확인할 연결 수
    expect(notesPart).toContain('n1 제목1확인할 연결 1개')
  })

  it('그래프 기능이 꺼지면 다시 볼 연결과 이어진 과목을 숨긴다', () => {
    const html = render('algo', { graph: false, bridges: [bridge('b1', 'confused')] })
    expect(text(html)).not.toContain('이어진 과목')
    expect(text(html)).not.toContain('다시 볼 연결')
  })

  it('노트도 하위 주제도 없으면 "노트 없음", 없는 주제는 안내', () => {
    expect(text(render('ai', { allNotes: [] }))).toContain(TOPIC_NO_NOTES_TEXT)
    expect(text(render('gone'))).toContain('삭제된 주제입니다.')
  })
})
