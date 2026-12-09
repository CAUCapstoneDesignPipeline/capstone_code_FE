import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api'
import type { Bridge, BridgeGraph } from '../../api/bridges'
import type { RecommendationAnalogy } from '../../api'
import type { TopicColorKey } from '../../lib/topicColors'
import { LINK_SOURCE_LABEL, LINK_WARNING_TEXT, LINK_WEB_NOTICE } from '../recommend/linkCardText'
import type { BridgeCanvasProps } from './BridgeCanvas'
import { BRIDGE_GRAPH_EXAMPLE as graph } from './bridgeFixture'
import { bridgeLinkId, conclusionOf } from './bridges'
import {
  BRIDGE_EMPTY_TEXT,
  BRIDGE_OFF_TEXT,
  BRIDGE_PENDING_HINT,
  BridgeItem,
  BridgeScreen,
  type BridgeScreenState,
} from './BridgeView'

// 캔버스의 그림은 캔버스 갈래가 맡는다. 여기서는 BridgeView가 넘기는 props만 본다
const canvasProps: BridgeCanvasProps[] = []
vi.mock('./BridgeCanvas', () => ({
  BridgeCanvas: (props: BridgeCanvasProps) => {
    canvasProps.push(props)
    return null
  },
}))
beforeEach(() => {
  canvasProps.length = 0
})

const OS = 'd209413c-3628-5cd4-b731-b8d6d3e4f152'
const DB = '93f556b9-1326-5255-b357-c943b16731c2'
const NET = 'bfdce372-6158-5ad5-91e9-a3e3b712f87a'
const colorKeys = new Map<string, TopicColorKey>()

function render(
  state: BridgeScreenState,
  extra: Partial<Parameters<typeof BridgeScreen>[0]> = {},
): string {
  return renderToStaticMarkup(
    <BridgeScreen state={state} seenAt={null} onOpenEvidence={() => {}} {...extra} />,
  )
}
const ready = (g: BridgeGraph = graph): BridgeScreenState => ({
  kind: 'ready',
  graph: g,
  colorKeys,
})
/** 태그를 뺀 글자 */
const text = (html: string) => html.replace(/<[^>]+>/g, '')
/** 패널(aside)만 */
const panelOf = (html: string) => html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))

describe('전체 그래프 v2 화면: 예시 데이터', () => {
  it('상단 요약, 범례, 확대 막대, 캔버스를 그린다', () => {
    const html = render(ready(), { seenAt: '2026-11-01T00:00:00Z' })
    expect(html).toContain('>전체 그래프<')
    expect(html).not.toContain('전체 그래프 v2')
    // 상단에는 과목을 넘는 연결 수 하나만, 상태별 수는 범례에 (설계서 7장 A안)
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    expect(text(header)).toBe('전체 그래프과목을 넘는 연결 11')
    const legend = html.slice(html.indexOf('aria-label="범례"'), html.indexOf('</section>'))
    expect(legend).toContain('이해함 11개')
    expect(legend).toContain('이해 안 됨 2개')
    expect(legend).toContain('알고 있던 내용 4개')
    expect(legend).toContain('확인 전 6개')
    expect(legend).toContain('근거 소실 1개')
    expect(legend).not.toContain('실선')
    expect(legend).not.toContain('점선')
    expect(html).toContain('굵기 = 연결 수')
    expect(html).toContain('aria-label="확대"')
    expect(html).toContain('aria-label="축소"')
    expect(html).toContain('type="range"')
    expect(html).toContain('aria-valuetext="100%"')
    expect(html).toContain('누르면 처음 보기로 돌아갑니다')
    expect(html).toContain('이해 안 됨만 보기')
    expect(canvasProps).toHaveLength(1)
    expect(canvasProps[0]!.selection).toBeNull()
    expect(canvasProps[0]!.seenAt).toBe('2026-11-01T00:00:00Z')
    expect(canvasProps[0]!.model.nodes.map((n) => n.name)).toContain('운영체제')
  })

  it('범례: 0인 상태도 줄은 남기고 수만 흐리게, 근거 소실은 있을 때만, 이해 안 됨만 보기에서도 전체 수', () => {
    const g = { ...graph, summary: { ...graph.summary, confused: 0, evidenceLost: 0 } }
    const html = render(ready(g), { initialConfusedOnly: true })
    const legend = html.slice(html.indexOf('aria-label="범례"'), html.indexOf('</section>'))
    expect(legend).toContain('이해 안 됨 0개')
    expect(legend.match(/legendCountZero/g)).toHaveLength(1)
    expect(legend).not.toContain('근거 소실')
    expect(legend).toContain('이해함 11개')
  })

  it('화면 낭독기용 목록에 주제 쌍, 연결 수, 이해 안 됨 수가 있다', () => {
    const html = render(ready())
    const sr = html.slice(html.indexOf('aria-label="주제 사이 연결 목록"'))
    expect(sr).toContain('운영체제 – 데이터베이스: 연결 4 · 이해 안 됨 1')
    expect(sr).toContain('운영체제 안의 연결 1')
    expect(sr).toContain('인공지능 – 데이터사이언스: 확인할 연결 3')
    // 점선 배지와 같은 뜻: 그 주제가 한쪽인 확인할 연결 전체 (주제 안과 다른 주제와의 것)
    expect(sr).toContain('네트워크의 확인할 연결 1')
    expect(sr).toContain('운영체제의 확인할 연결 2')
    expect(sr).toContain('아직 연결 없음: 소프트웨어공학')
  })

  it('아무것도 고르지 않으면 패널은 전체 요약이다', () => {
    const panel = panelOf(render(ready()))
    expect(panel).toContain('전체 요약')
    expect(panel).toContain('가장 많이 이어진 주제')
    // 가장 많이 이어진 쌍이 맨 위다. 두 주제는 알약으로 쌓고 수는 회색 배지 (뜻은 툴팁·화면 낭독기)
    const top = panel.slice(panel.indexOf('가장 많이 이어진 주제'))
    expect(text(top).indexOf('운영체제 – 데이터베이스이해 안 됨 14연결 4개')).toBeGreaterThan(-1)
    expect(panel).toContain('최근 연결')
    expect(panel).toContain('aria-expanded="false"')
  })

  it('전체 요약: 확인할 연결은 까만 배지와 점선, 이해 안 됨은 있을 때만 배지 왼쪽에 쓴다', () => {
    const panel = panelOf(render(ready()))
    const pending = panel.slice(
      panel.indexOf('확인할 연결이 많은 주제'),
      panel.indexOf('가장 많이 이어진 주제'),
    )
    // 배지 숫자(3)는 화면 낭독기에 숨기고 "확인할 연결 3개"로 읽힌다
    expect(text(pending)).toContain('인공지능 – 데이터사이언스3확인할 연결 3개')
    expect(pending).toContain('connectorPending')
    const linked = panel.slice(panel.indexOf('가장 많이 이어진 주제'), panel.indexOf('최근 연결'))
    expect(linked).not.toContain('connectorPending')
    expect(text(linked)).toContain('운영체제 – 데이터베이스이해 안 됨 14연결 4개')
    expect(text(linked)).not.toContain('이해 안 됨 0')
    // 예전의 글자 수 표시("확인할 연결 N" 캡션)는 없다
    expect(pending).not.toContain('_caption_')
  })

  it('선을 고르면 그 주제 쌍의 연결 목록, 이해 안 됨은 글자로도 보인다', () => {
    const html = render(ready(), { initialSelection: { kind: 'link', id: bridgeLinkId(OS, DB) } })
    const panel = panelOf(html)
    // 제목은 두 주제 라벨 사이에 양쪽 화살표
    const title = panel.slice(panel.indexOf('<h2'), panel.indexOf('</h2>'))
    expect(text(title)).toBe('운영체제 – 데이터베이스')
    expect(title).toContain('arrowBoth')
    expect(panel).toContain('연결 4')
    expect(panel).toContain('이해 안 됨 1')
    expect(panel.match(/data-bridge-item/g)).toHaveLength(4)
    expect(panel).not.toContain('TLS')
    expect(canvasProps[0]!.selection).toEqual({ kind: 'link', id: bridgeLinkId(OS, DB) })
  })

  it('주제를 고르면 그 주제의 연결 전부 (주제 안 연결 포함)', () => {
    const panel = panelOf(render(ready(), { initialSelection: { kind: 'topic', id: OS } }))
    expect(panel).toContain('운영체제')
    // 운영체제: 데이터베이스 4 + 네트워크 1 + 주제 안 1
    expect(panel.match(/data-bridge-item/g)).toHaveLength(6)
    // 설명 줄: 과목 안은 라벨 하나, 과목 사이는 라벨 둘과 화살표. 화면 낭독기는 문장으로 읽는다
    expect(panel).toContain('운영체제 안의 연결')
    expect(panel).toContain('네트워크와 운영체제의 연결')
    expect(panel.match(/arrowBoth/g)?.length).toBe(5)
  })

  it('확인할 연결 보기: 기본은 꺼짐이고 전체 수를 함께 보인다', () => {
    const html = render(ready())
    const at = html.indexOf('확인할 연결 보기')
    expect(at).toBeGreaterThan(0)
    const button = html.slice(html.lastIndexOf('<button', at), html.indexOf('</button>', at))
    expect(button).toContain('aria-pressed="false"')
    expect(button).toContain(`>${graph.summary.pending}<`)
    const on = render(ready(), { initialShowPending: true })
    const pressed = on.slice(on.lastIndexOf('<button', on.indexOf('확인할 연결 보기')))
    expect(pressed.slice(0, pressed.indexOf('>'))).toContain('aria-pressed="true"')
  })

  it('이해 안 됨만 보기: 캔버스에 거른 모델을, 패널에 이해 안 됨만 준다', () => {
    const html = render(ready(), {
      initialConfusedOnly: true,
      initialSelection: { kind: 'link', id: bridgeLinkId(OS, DB) },
    })
    expect(html).toContain('aria-pressed="true"')
    const model = canvasProps[0]!.model
    expect(model.links.every((l) => l.confusedCount > 0)).toBe(true)
    expect(model.links.some((l) => l.id === bridgeLinkId(OS, NET))).toBe(false)
    const panel = panelOf(html)
    expect(panel.match(/data-bridge-item/g)).toHaveLength(1)
    expect(panel).toContain('이해 안 됨')
  })

  it('이해 안 됨만 보기에서 빠진 선을 고른 채면 전체 요약으로 돌아간다', () => {
    const html = render(ready(), {
      initialConfusedOnly: true,
      initialSelection: { kind: 'link', id: bridgeLinkId(OS, NET) },
    })
    expect(panelOf(html)).toContain('전체 요약')
    expect(canvasProps[0]!.selection).toBeNull()
  })
})

describe('펼친 연결', () => {
  it('결론, 근거 A·B(노트 제목과 원문), 외부 지식과 출처, 관련 키워드, 답한 날짜', () => {
    const bridge = graph.bridges.find((b) => b.externalKnowledge)!
    const names = new Map(graph.topics.map((t) => [t.id, t.name]))
    const html = renderToStaticMarkup(
      <ul>
        <BridgeItem
          bridge={bridge}
          names={names}
          showTopics={false}
          open
          onToggle={() => {}}
          onOpenEvidence={() => {}}
        />
      </ul>,
    )
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('결론')
    expect(html).toContain(bridge.a.evidence.noteTitle)
    expect(html).toContain(bridge.b.evidence.noteTitle)
    expect(html).toContain('열고 근거 문장 보기')
    expect(html).toContain(bridge.externalKnowledge!.summary)
    expect(html).toContain('외부 지식 출처')
    for (const k of bridge.relatedKeywords) expect(html).toContain(k)
    expect(html).toMatch(/2026년 11월 \d+일 답함/)
  })

  it('이해 안 됨 연결은 글자로 표시한다', () => {
    const bridge = graph.bridges.find((b) => b.status === 'confused')!
    const html = renderToStaticMarkup(
      <ul>
        <BridgeItem
          bridge={bridge}
          names={new Map()}
          showTopics
          open={false}
          onToggle={() => {}}
          onOpenEvidence={() => {}}
        />
      </ul>,
    )
    expect(html).toContain('이해 안 됨')
    expect(html).not.toContain(bridge.a.evidence.quote)
  })
})

describe('빈 상태와 오류', () => {
  it('답한 추천이 없으면 주제 노드만 그리고 안내한다 (패널 없음)', () => {
    const empty: BridgeGraph = {
      ...graph,
      bridges: [],
      pending: [],
      pendingNotes: [],
      summary: { understood: 0, confused: 0, known: 0, evidenceLost: 0, pending: 0 },
    }
    const html = render(ready(empty))
    expect(html).toContain(BRIDGE_EMPTY_TEXT)
    expect(html).not.toContain('<aside')
    expect(canvasProps[0]!.model.links).toHaveLength(0)
  })

  it('주제가 1개뿐이면 그 주제의 연결 목록을 보인다', () => {
    const os = graph.topics.find((t) => t.id === OS)!
    const single: BridgeGraph = {
      topics: [os],
      unassigned: { noteCount: 0, crossCount: 0, internalCount: 0, confusedCount: 0 },
      bridges: graph.bridges.filter((b) => b.a.topic.id === OS && b.b.topic.id === OS),
      pending: [],
      summary: { understood: 1, confused: 0, known: 0, evidenceLost: 0, pending: 0 },
    }
    const html = render(ready(single))
    const panel = panelOf(html)
    expect(panel).toContain('운영체제')
    expect(panel).not.toContain('전체 요약')
    expect(panel.match(/data-bridge-item/g)).toHaveLength(1)
    expect(canvasProps[0]!.model.nodes).toHaveLength(1)
  })

  it('AI 기능이 꺼져 있으면 v1과 같은 꺼짐 안내', () => {
    const html = render({ kind: 'off' })
    expect(html).toContain(BRIDGE_OFF_TEXT)
    expect(canvasProps).toHaveLength(0)
  })

  it('조회 실패면 오류 문구와 다시 시도', () => {
    const html = render({
      kind: 'error',
      error: new ApiError('INTERNAL', '서버 오류', 500),
      onRetry: () => {},
    })
    expect(html).toContain('그래프를 불러오지 못했습니다. 서버 오류')
    expect(html).toContain('다시 시도')
  })

  it('불러오는 중', () => {
    expect(render({ kind: 'loading' })).toContain('불러오는 중…')
  })
})

describe('확인 전 연결과 그 자리에서 답하기 (#108)', () => {
  const noPending = { ...graph, pending: [], summary: { ...graph.summary, pending: 0 } }

  it('답한 연결도 확인할 연결도 없으면 빈 상태 문구다 (넣기가 아니라 답하기)', () => {
    const html = render(ready({ ...noPending, bridges: [] }))
    expect(BRIDGE_EMPTY_TEXT).toBe(
      '아직 이어진 연결이 없습니다. 추천에 답하면 여기에 선이 생깁니다.',
    )
    expect(html).toContain(BRIDGE_EMPTY_TEXT)
    expect(html).not.toContain('bridge-panel-title')
  })

  it('답한 연결이 없어도 확인할 연결이 있으면 점선 안내와 패널을 보인다', () => {
    const html = render(ready({ ...graph, bridges: [] }))
    expect(html).not.toContain(BRIDGE_EMPTY_TEXT)
    expect(html).toContain(BRIDGE_PENDING_HINT)
    expect(panelOf(html)).toContain('확인할 연결이 많은 주제')
  })

  it('선을 고르면 패널 위쪽에 그 쌍의 확인할 연결 카드와 답 버튼 셋, 아래쪽에 답한 연결이 온다', () => {
    const AI = '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5'
    const DS = '3a75d86e-318f-5966-a352-753a1aac510a'
    const evidence = (noteId: string, quote: string) => ({
      noteId,
      noteTitle: `${noteId} 노트`,
      noteVersion: 1,
      startOffset: 0,
      endOffset: quote.length,
      quote,
    })
    const open = [
      {
        id: 'r1',
        revision: 1,
        freshness: 'current' as const,
        evidenceA: evidence('n1', '데이터사이언스의 문장'),
        evidenceB: evidence('n2', '인공지능의 문장'),
        externalKnowledge: null,
        conclusion: '확인 전 결론',
        relatedKeywords: [],
        status: 'pending' as const,
        topicA: { id: DS, name: '데이터사이언스' },
        topicB: { id: AI, name: '인공지능' },
        createdAt: '2026-12-01T00:00:00Z',
        answeredSameNotes: 0,
      },
    ]
    const html = render(ready(), {
      initialSelection: { kind: 'link', id: bridgeLinkId(AI, DS) },
      open,
      answers: {},
      onAnswer: () => {},
    })
    const panel = panelOf(html)
    expect(panel).toContain('확인할 연결 1')
    expect(panel).toContain('확인 전 결론')
    expect(panel.indexOf('확인 전 결론')).toBeLessThan(panel.indexOf('답한 연결'))
    for (const label of ['이해함', '알고 있던 내용', '이해가 안 됨']) expect(panel).toContain(label)
    // 이미 답한 추천은 카드에서 바로 빠진다
    const answered = panelOf(
      render(ready(), {
        initialSelection: { kind: 'link', id: bridgeLinkId(AI, DS) },
        open,
        answers: { r1: 'known' },
        onAnswer: () => {},
      }),
    )
    expect(answered).not.toContain('확인 전 결론')
  })

  it('알고 있던 내용과 근거 소실은 글로도 표시한다', () => {
    const base = graph.bridges[0]
    const html = renderToStaticMarkup(
      <ul>
        <BridgeItem
          bridge={{ ...base, status: 'known', evidenceLost: true }}
          names={new Map()}
          showTopics={false}
          open
          onToggle={() => {}}
          onOpenEvidence={() => {}}
        />
      </ul>,
    )
    expect(html).toContain('알고 있던 내용')
    expect(html).toContain('근거 소실')
    expect(html).toContain('답함 · 알고 있던 내용')
  })
})

describe('비슷한 개념 연결 (kind=analogy)', () => {
  const base = graph.bridges[0]
  const analogy: RecommendationAnalogy = {
    idea: '자원을 한 번에 쓸 수 있는 양에 상한을 둔다.',
    mappings: [
      { itemA: '버스', itemB: 'CPU', evidenceA: base.a.evidence, evidenceB: base.b.evidence },
      {
        itemA: '프레임 길이 상한',
        itemB: 'time quantum',
        evidenceA: base.a.evidence,
        evidenceB: base.b.evidence,
      },
    ],
    difference: '이더넷은 프레임을 보낸 뒤 모든 노드가 다시 경쟁한다.',
    headingPathA: [],
    headingPathB: [],
  }
  const analogyBridge: Bridge = {
    ...base,
    kind: 'analogy',
    conclusion: analogy.idea,
    relatedKeywords: [],
    externalKnowledge: null,
    analogy,
  }
  const item = (bridge: Bridge, open = false) =>
    renderToStaticMarkup(
      <ul>
        <BridgeItem
          bridge={bridge}
          names={new Map()}
          showTopics={false}
          open={open}
          onToggle={() => {}}
          onOpenEvidence={() => {}}
        />
      </ul>,
    )

  it('목록 항목에 종류를 글로 붙이고 공통 발상을 결론 자리에 보인다', () => {
    const html = item(analogyBridge)
    expect(html).toContain('<span class="_kindTag_')
    expect(html).toContain('>비슷한 개념<')
    expect(html).toContain(analogy.idea)
  })

  it('펼치면 결론 대신 공통 발상 제목을 쓰고 근거·답한 때는 그대로다', () => {
    const html = item(analogyBridge, true)
    expect(html).toContain('aria-label="공통 발상"')
    expect(html).toContain('>공통 발상<')
    expect(html).not.toContain('aria-label="결론"')
    expect(html).toContain(base.a.evidence.quote)
    expect(html).toContain(`${new Date(base.answeredAt).getFullYear()}년`)
    expect(html).toContain('답함 · ')
  })

  it('이해 안 됨·근거 소실과 함께여도 종류가 먼저 온다', () => {
    const html = item({ ...analogyBridge, status: 'confused', evidenceLost: true })
    expect(html.indexOf('비슷한 개념')).toBeLessThan(html.indexOf('이해 안 됨'))
    expect(html).toContain('근거 소실')
  })

  it('analogy 내용이 빠진 연결은 추천 패널처럼 새 결론 연결로 그린다', () => {
    for (const open of [false, true]) {
      const html = item({ ...analogyBridge, analogy: undefined }, open)
      expect(html).toBe(item({ ...analogyBridge, kind: 'conclusion', analogy: undefined }, open))
      expect(html).not.toContain('비슷한 개념')
      expect(html).toContain(analogy.idea)
    }
  })

  it('kind가 없거나 conclusion이면 마크업이 지금과 같고 종류 문구가 없다', () => {
    for (const open of [false, true]) {
      const plain = item(base, open)
      expect(item({ ...base, kind: 'conclusion' }, open)).toBe(plain)
      expect(plain).not.toContain('비슷한 개념')
      expect(plain).not.toContain('공통 발상')
      expect(plain).not.toContain('kindTag')
    }
    expect(item(base, true)).toContain('aria-label="결론"')
    expect(conclusionOf(base)).toEqual({ analogy: false, conclusion: base.conclusion })
  })

  it('그래프 패널의 연결 목록에서도 비슷한 개념 연결만 종류가 붙는다', () => {
    const g: BridgeGraph = { ...graph, bridges: [analogyBridge, ...graph.bridges.slice(1)] }
    const panel = panelOf(render(ready(g)))
    expect(panel.match(/>비슷한 개념</g)).toHaveLength(1)
    // 모든 연결이 conclusion이면 패널이 지금과 같다
    const same: BridgeGraph = {
      ...graph,
      bridges: graph.bridges.map((b) => ({ ...b, kind: 'conclusion' as const })),
    }
    expect(panelOf(render(ready(same)))).toBe(panelOf(render(ready())))
  })

  it('선과 캔버스 모델은 종류와 관계없이 같다', () => {
    const g: BridgeGraph = {
      ...graph,
      bridges: graph.bridges.map((b, i) => (i === 0 ? analogyBridge : b)),
    }
    render(ready(g))
    render(ready())
    const [withAnalogy, without] = canvasProps.slice(-2)
    expect(withAnalogy!.model.links).toEqual(without!.model.links)
    expect(withAnalogy!.model.nodes).toEqual(without!.model.nodes)
  })

  it('확인할 연결 카드도 비슷한 개념이면 종류와 공통 발상을 글로 보인다', () => {
    const AI = '05889df7-3cbf-5bd3-886c-4c7aa02b1ac5'
    const DS = '3a75d86e-318f-5966-a352-753a1aac510a'
    const evidence = (noteId: string, quote: string) => ({
      noteId,
      noteTitle: `${noteId} 노트`,
      noteVersion: 1,
      startOffset: 0,
      endOffset: quote.length,
      quote,
    })
    const open = (extra: object) => [
      {
        id: 'r1',
        revision: 1,
        freshness: 'current' as const,
        evidenceA: evidence('n1', '데이터사이언스의 문장'),
        evidenceB: evidence('n2', '인공지능의 문장'),
        externalKnowledge: null,
        conclusion: '확인 전 결론',
        relatedKeywords: [],
        status: 'pending' as const,
        topicA: { id: DS, name: '데이터사이언스' },
        topicB: { id: AI, name: '인공지능' },
        createdAt: '2026-12-01T00:00:00Z',
        answeredSameNotes: 0,
        ...extra,
      },
    ]
    const panel = (list: ReturnType<typeof open>) =>
      panelOf(
        render(ready(), {
          initialSelection: { kind: 'link', id: bridgeLinkId(AI, DS) },
          open: list,
          answers: {},
          onAnswer: () => {},
        }),
      )
    const plain = panel(open({}))
    expect(plain).not.toContain('비슷한 개념')
    expect(panel(open({ kind: 'conclusion' }))).toBe(plain)
    const card = panel(open({ kind: 'analogy', analogy, conclusion: analogy.idea }))
    expect(card).toContain('>비슷한 개념<')
    expect(card).toContain('>공통 발상<')
    expect(card).toContain(analogy.idea)
    for (const label of ['이해함', '알고 있던 내용', '이해가 안 됨']) expect(card).toContain(label)
  })
})

describe('연결형 카드의 연결 (kind=link, docs #92)', () => {
  const base = graph.bridges.find((b) => b.externalKnowledge)!
  const item = (bridge: Bridge) =>
    renderToStaticMarkup(
      <ul>
        <BridgeItem
          bridge={bridge}
          names={new Map()}
          showTopics={false}
          open
          onToggle={() => {}}
          onOpenEvidence={() => {}}
        />
      </ul>,
    )

  it('외부 지식 줄에 웹 출처를 붙이고 경고와 보증하지 않는다는 안내를 보인다', () => {
    const html = item({
      ...base,
      kind: 'link',
      link: { reach: 'extended', warnings: ['conclusion_may_be_wrong'] },
    })
    expect(html).toContain(`${LINK_SOURCE_LABEL} · `)
    expect(html).toContain(LINK_WARNING_TEXT.conclusion_may_be_wrong)
    expect(html).not.toContain(LINK_WARNING_TEXT.note_may_be_wrong)
    expect(html).toContain(LINK_WEB_NOTICE)
  })

  it('근거가 사라진 연결형 연결도 근거 소실과 안내를 함께 보인다', () => {
    const html = item({
      ...base,
      kind: 'link',
      link: { reach: 'derived', warnings: [] },
      evidenceLost: true,
    })
    expect(html).toContain('근거 소실')
    expect(html).toContain(LINK_WEB_NOTICE)
  })

  it('새 결론 연결에는 웹 출처 안내가 없다', () => {
    const html = item({ ...base, kind: 'conclusion' })
    expect(html).not.toContain(LINK_WEB_NOTICE)
    expect(html).not.toContain(`${LINK_SOURCE_LABEL} · `)
  })
})
