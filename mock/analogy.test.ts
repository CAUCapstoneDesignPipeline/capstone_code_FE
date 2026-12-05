import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

// --analogy (비슷한 개념 추천, docs #55 제안). 응답 모양은 src/api/types.ts의 RecommendationAnalogy를 따른다.
type Evidence = {
  noteId: string
  noteTitle: string
  quote: string
  startOffset: number
  endOffset: number
}
type Card = {
  id: string
  kind?: 'conclusion' | 'analogy'
  conclusion: string
  evidenceA: Evidence
  evidenceB: Evidence
  externalKnowledge: unknown
  relatedKeywords: string[]
  analogy?: {
    idea: string
    mappings: { itemA: string; itemB: string; evidenceA: Evidence; evidenceB: Evidence }[]
    difference: string
    headingPathA: string[]
    headingPathB: string[]
  }
}
type Job = { outcome: string | null; recommendations: Card[] }
type Flag = { key: string; enabled: boolean; audience?: string }

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''

async function start(options: Parameters<typeof createMockServer>[0] = {}) {
  server = createMockServer({
    ...options,
    analysis: { debounceMs: 10_000, runMs: 20, ...options.analysis },
  })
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

async function call<T = any>(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T }
}

const cards = async () =>
  (await call<{ recommendations: Card[] }>('GET', '/recommendations')).data.recommendations
const noteId = async (title: string) =>
  (await call<{ notes: { id: string; title: string }[] }>('GET', '/notes')).data.notes.find(
    (n) => n.title === title,
  )!.id
async function job(noteTitle: string) {
  const made = await call<{ id: string }>(
    'POST',
    `/notes/${await noteId(noteTitle)}/recommendation-jobs`,
  )
  await new Promise((r) => setTimeout(r, 120))
  return (await call<Job>('GET', `/recommendation-jobs/${made.data.id}`)).data
}
const setFlag = (body: unknown, key = 'analogy') =>
  call<Flag>('PUT', `/developer/features/${key}`, body)

describe('--analogy가 없을 때', () => {
  it('analogyEnabled, kind, analogy, 비슷한 개념 노트가 없고 analogy 플래그도 없다', async () => {
    await start({ graphV2: 'default' })
    expect((await call('GET', '/features')).data).not.toHaveProperty('analogyEnabled')
    expect(await cards()).not.toContainEqual(expect.objectContaining({ kind: expect.anything() }))
    expect(
      (await call('GET', '/developer/features')).data.features.map((f: Flag) => f.key),
    ).toEqual(['graph_v2', 'graph_v2_sand', 'graph_v2_starfield'])
    expect((await setFlag({ enabled: true })).status).toBe(404)
  })
})

describe('--analogy', () => {
  it('GET /features에 analogyEnabled: true, 카드는 노트에 맞는 근거와 함께 3장', async () => {
    await start({ analogy: true })
    expect((await call('GET', '/features')).data).toMatchObject({ analogyEnabled: true })
    const analogy = (await cards()).filter((c) => c.kind === 'analogy')
    expect(analogy).toHaveLength(3)
    for (const c of analogy) {
      const a = c.analogy!
      expect(a.mappings.length).toBeGreaterThanOrEqual(2)
      expect(a.mappings.length).toBeLessThanOrEqual(3)
      expect(c.conclusion).toBe(a.idea)
      expect(c.evidenceA).toEqual(a.mappings[0].evidenceA)
      expect(c.evidenceB).toEqual(a.mappings[0].evidenceB)
      expect(c.externalKnowledge).toBeNull()
      expect(c.relatedKeywords).toEqual([])
      expect(a.difference).not.toBe('')
      expect(a.headingPathA.length).toBeGreaterThan(0)
      // 근거 위치가 본문과 맞고, 한 줄이다
      for (const e of a.mappings.flatMap((m) => [m.evidenceA, m.evidenceB])) {
        const body = (await call<{ body: string }>('GET', `/notes/${e.noteId}`)).data.body
        expect(body.slice(e.startOffset, e.endOffset)).toBe(e.quote)
        expect(e.quote).not.toContain('\n')
      }
    }
  })

  it('추천 작업은 새 결론 카드 뒤에 비슷한 개념 카드를, 요청한 노트를 A로 돌려 준다', async () => {
    await start({ analogy: true })
    const done = await job('CPU 스케줄링')
    expect(done.outcome).toBe('RECOMMENDED')
    const [card] = done.recommendations
    expect(card.kind).toBe('analogy')
    expect(card.evidenceA.noteTitle).toBe('CPU 스케줄링')
    expect(card.analogy!.headingPathA).toEqual(['CPU 스케줄링', 'Round Robin'])
    expect(card.analogy!.mappings[0].evidenceA.noteTitle).toBe('CPU 스케줄링')
  })

  it('새 결론 카드가 있으면 그 뒤에 오고, 모든 카드에 kind가 온다', async () => {
    await start({ analogy: true })
    const t = await call<{ id: string }>('POST', '/topics', { name: '실험' })
    const note = await call<{ id: string }>('POST', '/notes', {
      title: '재시도',
      topicId: t.data.id,
      body: '요청은 **멱등성**이 필요하다.',
    })
    await call('POST', '/notes', {
      title: '멱등',
      topicId: null,
      body: '**멱등성**은 같은 결과다.',
    })
    const made = await call<{ id: string }>('POST', `/notes/${note.data.id}/recommendation-jobs`)
    await new Promise((r) => setTimeout(r, 120))
    const done = (await call<Job>('GET', `/recommendation-jobs/${made.data.id}`)).data
    expect(done.recommendations.map((c) => c.kind)).toEqual(['conclusion'])
    const list = await cards()
    expect(list.every((c) => c.kind === 'conclusion' || c.kind === 'analogy')).toBe(true)
  })

  it('답하기와 챗봇이 기존 카드처럼 동작한다', async () => {
    await start({ analogy: true })
    const [card] = (await cards()).filter((c) => c.kind === 'analogy')
    const chat = await fetch(`${base}/recommendations/${card.id}/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '설명해 줘' }] }),
    })
    expect(chat.status).toBe(200)
    expect(await chat.text()).toContain('event:done')
    for (const [action, status] of [
      ['confused', 204],
      ['understood', 204],
      ['understood', 204],
      ['known', 409],
    ] as const)
      expect((await call('POST', `/recommendations/${card.id}/feedback`, { action })).status).toBe(
        status,
      )
    expect((await cards()).some((c) => c.id === card.id)).toBe(false)
  })

  it('그래프 v2 연결에 kind가 오고, 답한 비슷한 개념 카드는 analogy도 온다', async () => {
    await start({ analogy: true, graphV2: 'default' })
    const [card] = (await cards()).filter((c) => c.kind === 'analogy')
    await call('POST', `/recommendations/${card.id}/feedback`, { action: 'understood' })
    await call('PUT', '/developer/features/graph_v2', { enabled: true })
    const graph = (await call('GET', '/graph/bridges')).data
    const bridge = graph.bridges.find((b: { id: string }) => b.id === card.id)
    expect(bridge).toMatchObject({ kind: 'analogy', conclusion: card.analogy!.idea })
    expect(bridge.analogy.idea).toBe(card.analogy!.idea)
    expect(bridge.externalKnowledge).toBeNull()
    expect(
      graph.bridges
        .filter((b: { kind: string }) => b.kind !== 'analogy')
        .every((b: { kind: string }) => b.kind === 'conclusion'),
    ).toBe(true)
  })

  it('플래그 audience: 켤 때 생략하면 저장값 유지, 끄면 developers로 되돌린다, 다른 key는 400', async () => {
    await start({ analogy: true, graphV2: 'default' })
    const list = (await call('GET', '/developer/features')).data.features as Flag[]
    expect(list.map((f) => f.key)).toEqual([
      'analogy',
      'graph_v2',
      'graph_v2_sand',
      'graph_v2_starfield',
    ])
    expect(list[0]).toMatchObject({ enabled: true, audience: 'developers' })
    expect(list[1]).not.toHaveProperty('audience')
    expect((await setFlag({ enabled: true, audience: 'all' })).data.audience).toBe('all')
    expect((await setFlag({ enabled: true })).data.audience).toBe('all')
    expect((await setFlag({ enabled: false, audience: 'all' })).data).toMatchObject({
      enabled: false,
      audience: 'developers',
    })
    expect((await setFlag({ enabled: true })).data.audience).toBe('developers')
    expect((await setFlag({ enabled: true, audience: 'everyone' })).status).toBe(400)
    expect((await setFlag({ enabled: true, audience: 'all' }, 'graph_v2')).status).toBe(400)
    expect((await setFlag({ enabled: true }, 'graph_v2')).status).toBe(200)
  })

  it('플래그를 끄면 옵션이 없을 때와 같다 (필드·카드 없음, 답·챗봇 404). 다시 켜면 돌아온다', async () => {
    await start({ analogy: true })
    const [card] = (await cards()).filter((c) => c.kind === 'analogy')
    await setFlag({ enabled: false })
    expect((await call('GET', '/features')).data).not.toHaveProperty('analogyEnabled')
    const list = await cards()
    expect(list.some((c) => 'kind' in c || 'analogy' in c)).toBe(false)
    expect((await job('이더넷')).outcome).toBe('NO_RECOMMENDATIONS')
    expect(
      (await call('POST', `/recommendations/${card.id}/feedback`, { action: 'known' })).status,
    ).toBe(404)
    const chat = await call('POST', `/recommendations/${card.id}/chat`, {
      messages: [{ role: 'user', content: 'x' }],
    })
    expect(chat.status).toBe(404)
    await setFlag({ enabled: true })
    expect((await cards()).filter((c) => c.kind === 'analogy')).toHaveLength(3)
  })

  it('--developer-demo의 작업 상세에 실행 기록이 붙고, 목록에는 붙지 않는다. 옵션이 없으면 없다', async () => {
    await start({ analogy: true, developer: 'demo' })
    const jobs = (await call('GET', '/developer/analysis-jobs?limit=100')).data.jobs
    expect(jobs.some((j: object) => 'analogy' in j)).toBe(false)
    const runs = []
    for (const j of jobs.slice(0, 20)) {
      const detail = (await call('GET', `/developer/analysis-jobs/${j.id}`)).data
      if (detail.analogy) runs.push(detail.analogy)
    }
    expect(runs.map((r) => r.status)).toEqual(expect.arrayContaining(['completed', 'skipped']))
    for (const r of runs) expect(r.attempts).toBeLessThanOrEqual(6)
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    await start({ developer: 'demo' })
    const plain = (
      await call('GET', '/developer/analysis-jobs/00000000-0000-4000-8000-000000000002')
    ).data
    expect(plain).not.toHaveProperty('analogy')
  })
})
