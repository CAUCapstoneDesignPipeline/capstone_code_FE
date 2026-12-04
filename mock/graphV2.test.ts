import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { GraphV2Variant } from './fakeBridges.mjs'
import { createMockServer } from './server.mjs'

// 계약 BridgeGraph·DeveloperFeature 중 여기서 보는 것 (src/api/bridges.ts, src/api/features.ts).
// src는 다른 tsconfig(bundler 해석)라 mock 쪽 타입 검사에 끌어오지 않는다.
type TopicRef = { id: string; name: string }
type Side = {
  topic: TopicRef
  evidence: {
    noteId: string
    noteTitle: string
    noteVersion: number
    startOffset: number
    endOffset: number
    quote: string
  }
}
type Counts = {
  noteCount: number
  crossCount: number
  internalCount: number
  confusedCount: number
}
type Bridge = {
  id: string
  revision: number
  status: 'understood' | 'confused' | 'known'
  answeredAt: string
  conclusion: string
  relatedKeywords: string[]
  a: Side
  b: Side
  externalKnowledge: { summary: string; sourceUrl: string } | null
  crossTopic: boolean
  evidenceLost: boolean
}
type NoteRef = { noteId: string; noteTitle: string; topic: TopicRef }
type BridgeGraph = {
  topics: (Counts & TopicRef)[]
  unassigned: Counts
  bridges: Bridge[]
  pending: { a: TopicRef; b: TopicRef; count: number; crossTopic: boolean }[]
  pendingNotes: { a: NoteRef; b: NoteRef; count: number }[]
  summary: {
    understood: number
    confused: number
    known: number
    evidenceLost: number
    pending: number
  }
}
type DeveloperFeature = {
  key: string
  enabled: boolean
  updatedBy: { id: string; email: string | null } | null
  updatedAt: string
}
type Point = { x: number; y: number }

/** 앱 코드(예시 응답, 화면 모델, 좌표)는 실행 때만 불러온다 (타입 검사는 src 쪽 테스트가 한다) */
async function app() {
  const dir = '../src/features/graph/'
  const [fixture, model, geometry] = await Promise.all([
    import(/* @vite-ignore */ `${dir}bridgeFixture.ts`),
    import(/* @vite-ignore */ `${dir}bridges.ts`),
    import(/* @vite-ignore */ `${dir}bridgeGeometry.ts`),
  ])
  return {
    example: fixture.BRIDGE_GRAPH_EXAMPLE as BridgeGraph,
    buildBridgeModel: model.buildBridgeModel as (
      graph: BridgeGraph,
      colors: Map<string, string>,
      expanded?: Set<string>,
    ) => {
      nodes: { id: string; connected: boolean; kind: string; topicId: string }[]
      links: { count: number; pendingCount: number }[]
    },
    bridgeLayout: geometry.bridgeLayout as (
      nodes: { id: string; connected: boolean }[],
      size: { width: number; height: number },
    ) => { anchors: Map<string, Point> },
  }
}

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''

async function start(
  graphV2?: GraphV2Variant,
  analysis: { off?: boolean; galaxyDemo?: boolean } = {},
) {
  server = createMockServer({ graphV2, analysis: { debounceMs: 10_000, runMs: 20, ...analysis } })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  token = (
    (await (await fetch(`${base}/auth/dev/token`, { method: 'POST' })).json()) as {
      accessToken: string
    }
  ).accessToken
}

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
})

async function call<T = unknown>(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return {
    status: res.status,
    data: (text ? JSON.parse(text) : undefined) as T,
    cache: res.headers.get('cache-control'),
  }
}

const errorCode = (r: { data: unknown }) => (r.data as { error?: { code: string } }).error?.code

const enable = (enabled = true) =>
  call<DeveloperFeature>('PUT', '/developer/features/graph_v2', { enabled })

async function bridges() {
  const r = await call<BridgeGraph>('GET', '/graph/bridges')
  expect(r.status).toBe(200)
  return r.data
}

type SidebarTopic = { id: string; parentId: string | null; name: string }
const sidebar = async () =>
  (await call<{ topics: SidebarTopic[] }>('GET', '/topics')).data.topics.filter(
    (t) => t.parentId === null,
  )

describe('--graph-v2-demo가 없으면', () => {
  it('/features는 꺼져 있고 /graph/bridges는 404, 개발자 플래그 API는 지금처럼 403', async () => {
    await start()
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
    const r = await call('GET', '/graph/bridges')
    expect(r.status).toBe(404)
    expect(errorCode(r)).toBe('NOT_FOUND')
    expect((await call('GET', '/developer/features')).status).toBe(403)
  })
})

describe('기능 플래그 (--graph-v2-demo)', () => {
  it('처음에는 꺼져 있어 /graph/bridges가 404다', async () => {
    await start('default')
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
    const r = await call('GET', '/graph/bridges')
    expect(r.status).toBe(404)
    expect(errorCode(r)).toBe('NOT_FOUND')
    const list = await call<{ features: DeveloperFeature[] }>('GET', '/developer/features')
    expect(list.status).toBe(200)
    expect(list.cache).toBe('no-store')
    expect(list.data.features).toEqual([
      { key: 'graph_v2', enabled: false, updatedBy: null, updatedAt: expect.any(String) },
      { key: 'graph_v2_sand', enabled: false, updatedBy: null, updatedAt: expect.any(String) },
      {
        key: 'graph_v2_starfield',
        enabled: false,
        updatedBy: null,
        updatedAt: expect.any(String),
      },
    ])
  })

  it('PUT으로 켜고 끈다. 바꾼 계정이 남는다', async () => {
    await start('default')
    const on = await enable()
    expect(on.status).toBe(200)
    expect(on.data).toMatchObject({
      key: 'graph_v2',
      enabled: true,
      updatedBy: { id: expect.any(String), email: 'dev@capstone.local' },
    })
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: true,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
    const r = await call('GET', '/graph/bridges')
    expect(r.status).toBe(200)
    expect(r.cache).toBe('no-store')

    expect((await enable(false)).data.enabled).toBe(false)
    expect((await call('GET', '/graph/bridges')).status).toBe(404)
    const list = await call<{ features: DeveloperFeature[] }>('GET', '/developer/features')
    expect(list.data.features[0].enabled).toBe(false)
  })

  it('별 무리 배경은 v2와 따로 켜고 끈다', async () => {
    await start('default')
    const on = await call('PUT', '/developer/features/graph_v2_starfield', { enabled: true })
    expect(on.status).toBe(200)
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: true,
      graphV2SandEnabled: false,
    })
    expect((await call('GET', '/graph/bridges')).status).toBe(404)
  })

  it('모래알 배경은 v2·별 무리와 따로 켜고 끈다', async () => {
    await start('default')
    const on = await call('PUT', '/developer/features/graph_v2_sand', { enabled: true })
    expect(on.status).toBe(200)
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: true,
    })
    expect((await call('GET', '/graph/bridges')).status).toBe(404)
  })

  it('없는 key는 404, 본문이 틀리면 400', async () => {
    await start('default')
    const missing = await call('PUT', '/developer/features/other', { enabled: true })
    expect(missing.status).toBe(404)
    expect(errorCode(missing)).toBe('NOT_FOUND')
    for (const body of [{ enabled: 'yes' }, {}, [true]]) {
      const bad = await call('PUT', '/developer/features/graph_v2', body)
      expect(bad.status).toBe(400)
      expect(errorCode(bad)).toBe('VALIDATION_FAILED')
    }
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: false,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
  })

  it('AI-off면 켜도 /graph/bridges는 404다 (그래프 경로가 없다)', async () => {
    await start('default', { off: true })
    await enable()
    expect((await call('GET', '/features')).data).toEqual({
      graphV2Enabled: true,
      graphV2StarfieldEnabled: false,
      graphV2SandEnabled: false,
    })
    expect((await call('GET', '/graph/bridges')).status).toBe(404)
  })
})

describe('연결 데이터 (--graph-v2-demo)', () => {
  it('기본은 예시 응답(bridgeFixture.ts)의 연결을 그대로 담고, 알고 있던 내용·근거 소실·확인 전 연결을 더한다', async () => {
    await start('default')
    await enable()
    const graph = await bridges()
    const { example } = await app()
    expect(graph.topics.map((t) => t.name)).toEqual(example.topics.map((t) => t.name))
    expect(graph.topics.map((t) => t.noteCount)).toEqual(example.topics.map((t) => t.noteCount))
    // 수는 예시와 같다: 알고 있던 내용 4, 근거 소실 1, 확인할 연결 6
    expect(graph.summary).toMatchObject({
      known: example.summary.known,
      evidenceLost: example.summary.evidenceLost,
      pending: example.summary.pending,
    })
    expect(graph.bridges.filter((b) => b.status === 'known')).toHaveLength(example.summary.known)
    expect(graph.bridges.filter((b) => b.evidenceLost)).toHaveLength(example.summary.evidenceLost)
    expect(graph.pending.reduce((n, p) => n + p.count, 0)).toBe(example.summary.pending)
    const exampleIds = new Set(example.bridges.map((b) => b.id))
    const shape = (g: BridgeGraph) =>
      g.bridges.map((b) => ({
        id: b.id,
        revision: b.revision,
        status: b.status,
        answeredAt: b.answeredAt,
        conclusion: b.conclusion,
        relatedKeywords: b.relatedKeywords,
        externalKnowledge: b.externalKnowledge,
        crossTopic: b.crossTopic,
        sides: [b.a, b.b].map((s) => [s.topic.name, s.evidence.noteTitle, s.evidence.quote]),
      }))
    expect(shape({ ...graph, bridges: graph.bridges.filter((b) => exampleIds.has(b.id)) })).toEqual(
      shape(example),
    )
  })

  it('확인 전 연결은 답할 수 있는 추천 목록과 같은 추천이고, 답하면 그 종류의 연결이 된다', async () => {
    await start('default')
    await enable()
    const before = await bridges()
    const list = (
      (await call('GET', '/recommendations')).data as {
        recommendations: { id: string; status: string }[]
      }
    ).recommendations
    expect(list.filter((r) => r.status === 'pending')).toHaveLength(before.summary.pending)
    const picked = list[0]
    expect(
      (await call('POST', `/recommendations/${picked.id}/feedback`, { action: 'known' })).status,
    ).toBe(204)
    const after = await bridges()
    expect(after.summary.pending).toBe(before.summary.pending - 1)
    expect(after.bridges.find((b) => b.id === picked.id)?.status).toBe('known')
  })

  it('주제 id는 사이드바와 같고 순서도 같다. 근거는 실제 노트의 문장이다', async () => {
    await start('default')
    await enable()
    const graph = await bridges()
    const roots = await sidebar()
    expect(graph.topics.map((t) => t.id)).toEqual(roots.map((t) => t.id))
    for (const b of graph.bridges) {
      // 근거 소실 연결은 근거 문장이 본문에 없다
      if (b.evidenceLost) continue
      for (const side of [b.a, b.b]) {
        const note = await call<{ topicId: string | null; body: string; version: number }>(
          'GET',
          `/notes/${side.evidence.noteId}`,
        )
        expect(note.status).toBe(200)
        expect(note.data.version).toBe(side.evidence.noteVersion)
        expect(note.data.body.slice(side.evidence.startOffset, side.evidence.endOffset)).toBe(
          side.evidence.quote,
        )
        expect(side.topic.id).toBe(note.data.topicId ?? 'none')
      }
    }
  })

  it('노트를 옮기면 연결의 주제가 따라 바뀌고, 지우면 연결이 빠져 evidenceLost로 센다', async () => {
    await start('default')
    await enable()
    const before = await bridges()
    const target = before.bridges.find((b) => b.crossTopic && b.a.topic.name === '보안')!
    const otherTopic = target.b.topic
    // 보안 쪽 노트를 상대 주제로 옮기면 주제 안 연결이 된다
    expect(
      (await call('PUT', `/notes/${target.a.evidence.noteId}/topic`, { topicId: otherTopic.id }))
        .status,
    ).toBe(200)
    const moved = (await bridges()).bridges.find((b) => b.id === target.id)!
    expect(moved.a.topic).toEqual(otherTopic)
    expect(moved.crossTopic).toBe(false)

    expect((await call('DELETE', `/notes/${target.b.evidence.noteId}`)).status).toBe(204)
    const after = await bridges()
    expect(after.bridges.some((b) => b.id === target.id)).toBe(false)
    expect(after.summary.evidenceLost).toBe(before.summary.evidenceLost + 1)
  })

  it('empty: 연결 0개', async () => {
    await start('empty')
    await enable()
    const graph = await bridges()
    expect(graph.bridges).toEqual([])
    expect(graph.topics).toHaveLength(8)
    expect(graph.summary).toEqual({
      understood: 0,
      confused: 0,
      known: 0,
      evidenceLost: 0,
      pending: 0,
    })
    expect(graph.pending).toEqual([])
  })

  it('pending: 답한 연결 없이 확인 전 연결만', async () => {
    await start('pending')
    await enable()
    const graph = await bridges()
    expect(graph.bridges).toEqual([])
    expect(graph.summary.pending).toBeGreaterThan(0)
    const { buildBridgeModel } = await app()
    const model = buildBridgeModel(graph, new Map())
    expect(model.links.length).toBeGreaterThan(0)
    expect(model.links.every((l) => l.count === 0 && l.pendingCount > 0)).toBe(true)
    expect(graph.topics.every((t) => t.crossCount + t.internalCount === 0)).toBe(true)
  })

  it('one: 연결 1개', async () => {
    await start('one')
    await enable()
    const graph = await bridges()
    expect(graph.bridges).toHaveLength(1)
    expect(graph.bridges[0].crossTopic).toBe(true)
    const { buildBridgeModel } = await app()
    expect(buildBridgeModel(graph, new Map()).links).toHaveLength(1)
  })

  it('single: 주제 1개, 주제 안 연결만', async () => {
    await start('single')
    await enable()
    const graph = await bridges()
    expect(graph.topics).toHaveLength(1)
    expect(graph.bridges.length).toBeGreaterThan(1)
    expect(graph.bridges.every((b) => !b.crossTopic)).toBe(true)
    expect(graph.topics[0].internalCount).toBe(graph.bridges.length)
    const { buildBridgeModel } = await app()
    expect(buildBridgeModel(graph, new Map()).links).toEqual([])
  })

  it('many: 주제 12개, 연결 40개 이상. 모든 주제가 이어져 있고 원 위 노드가 겹치지 않는다', async () => {
    await start('many')
    await enable()
    const graph = await bridges()
    expect(graph.topics).toHaveLength(12)
    expect(graph.bridges.length).toBeGreaterThanOrEqual(40)
    expect(graph.bridges.some((b) => !b.crossTopic)).toBe(true)
    expect(graph.bridges.some((b) => b.status === 'confused')).toBe(true)
    expect(graph.unassigned.crossCount).toBeGreaterThan(0)
    const { buildBridgeModel, bridgeLayout } = await app()
    const model = buildBridgeModel(graph, new Map())
    expect(model.nodes.filter((n) => n.connected)).toHaveLength(13) // 12개 주제 + 미분류
    expect(model.links.some((l) => l.count >= 3)).toBe(true)
    const layout = bridgeLayout(model.nodes, { width: 1000, height: 700 })
    const points = [...layout.anchors.values()]
    for (let i = 0; i < points.length; i++)
      for (let j = i + 1; j < points.length; j++)
        expect(Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y)).toBeGreaterThan(68)
  })

  it('확인 전 연결은 노트 쌍별 수도 주고, 그 합은 주제 쌍별 수와 같다', async () => {
    await start('default')
    await enable()
    const graph = await bridges()
    const sum = (list: { count: number }[]) => list.reduce((n, x) => n + x.count, 0)
    expect(graph.pendingNotes.length).toBeGreaterThan(0)
    expect(sum(graph.pendingNotes)).toBe(sum(graph.pending))
    for (const p of graph.pendingNotes) expect(p.a.noteId <= p.b.noteId).toBe(true)
  })

  it('notes: 한 주제에 이어진 노트가 열 개를 넘는다', async () => {
    await start('notes')
    await enable()
    const graph = await bridges()
    const os = graph.topics.find((t) => t.name === '운영체제')!
    const { buildBridgeModel } = await app()
    const model = buildBridgeModel(graph, new Map(), new Set([os.id]))
    expect(
      model.nodes.filter((n) => n.kind === 'note' && n.topicId === os.id).length,
    ).toBeGreaterThan(10)
  })

  it('--galaxy-demo와 함께 켜도 시작하고, 같은 이름의 주제를 두 번 만들지 않는다', async () => {
    await start('default', { galaxyDemo: true })
    await enable()
    const roots = await sidebar()
    expect(new Set(roots.map((t) => t.name)).size).toBe(roots.length)
    const graph = await bridges()
    expect(graph.topics.map((t) => t.id)).toEqual(roots.map((t) => t.id))
    // 예시 연결 + 알고 있던 내용 + 근거 소실. Galaxy 데모가 "이해가 안 됨"으로 등록한 추천도 연결이 된다
    const { example } = await app()
    expect(graph.bridges.length).toBeGreaterThanOrEqual(
      example.bridges.length + example.summary.known + example.summary.evidenceLost,
    )
  })
})
