import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

// --link-cards (연결형 카드, docs #92 제안). 응답 모양은 src/api/types.ts의 Recommendation(kind=link)·RecommendationLink를 따른다.
type Evidence = {
  noteId: string
  noteTitle: string
  quote: string
  startOffset: number
  endOffset: number
}
type Card = {
  id: string
  kind?: string
  conclusion: string
  evidenceA: Evidence
  evidenceB: Evidence
  externalKnowledge: { summary: string; sourceUrl: string } | null
  relatedKeywords: string[]
  link?: { reach: string; warnings: string[] }
}
type Job = { outcome: string | null; recommendations: Card[]; linkStatus?: string }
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
const setFlag = (body: unknown) => call<Flag>('PUT', '/developer/features/link_cards', body)

describe('--link-cards가 없을 때', () => {
  it('linkCardsEnabled, kind=link 카드, link_cards 플래그가 없다', async () => {
    await start({ graphV2: 'default' })
    expect((await call('GET', '/features')).data).not.toHaveProperty('linkCardsEnabled')
    expect(await cards()).not.toContainEqual(expect.objectContaining({ kind: 'link' }))
    expect((await setFlag({ enabled: true })).status).toBe(404)
  })
})

describe('--link-cards', () => {
  it('GET /features에 linkCardsEnabled: true, 카드는 계약대로 기존 필드를 채우고 link를 준다', async () => {
    await start({ linkCards: true })
    expect((await call('GET', '/features')).data).toMatchObject({ linkCardsEnabled: true })
    const links = (await cards()).filter((c) => c.kind === 'link')
    // 정상·경고·출처 없음·깨진 주소 (근거가 사라진 카드는 답한 카드라 목록에 없다)
    expect(links).toHaveLength(4)
    for (const c of links) {
      expect(c.relatedKeywords).toEqual([])
      expect(['derived', 'extended', 'hop']).toContain(c.link!.reach)
      for (const e of [c.evidenceA, c.evidenceB]) {
        const body = (await call<{ body: string }>('GET', `/notes/${e.noteId}`)).data.body
        expect(body.slice(e.startOffset, e.endOffset)).toBe(e.quote)
      }
    }
    expect(links.filter((c) => c.externalKnowledge === null)).toHaveLength(1)
    expect(links.some((c) => c.link!.warnings.length === 2)).toBe(true)
  })

  it('추천 작업은 연결형 카드를 최대 3장 주고 linkStatus를 준다', async () => {
    await start({ linkCards: true })
    const done = await job('재시도 정책')
    expect(done.outcome).toBe('RECOMMENDED')
    expect(done.linkStatus).toBe('completed')
    expect(done.recommendations.filter((c) => c.kind === 'link')).toHaveLength(3)
    expect(done.recommendations.every((c) => c.evidenceA.noteTitle === '재시도 정책')).toBe(true)
  })

  it('플래그를 끄면 카드·필드·답이 사라지고, 끌 때 audience는 developers로 돌아간다', async () => {
    await start({ linkCards: true })
    const [card] = (await cards()).filter((c) => c.kind === 'link')
    expect((await setFlag({ enabled: true, audience: 'all' })).data.audience).toBe('all')
    const off = await setFlag({ enabled: false, audience: 'all' })
    expect(off.data).toMatchObject({ key: 'link_cards', enabled: false, audience: 'developers' })
    expect((await call('GET', '/features')).data).not.toHaveProperty('linkCardsEnabled')
    expect(await cards()).not.toContainEqual(expect.objectContaining({ kind: 'link' }))
    expect(
      (await call('POST', `/recommendations/${card.id}/feedback`, { action: 'known' })).status,
    ).toBe(404)
    const done = await job('재시도 정책')
    expect(done).not.toHaveProperty('linkStatus')
  })

  it('그래프 v2를 함께 켜면 근거가 사라진 연결형 연결이 kind·link와 함께 온다', async () => {
    await start({ linkCards: true, graphV2: 'default' })
    await call('PUT', '/developer/features/graph_v2', { enabled: true })
    const graph = (
      await call<{ bridges: { kind?: string; link?: unknown; evidenceLost: boolean }[] }>(
        'GET',
        '/graph/bridges',
      )
    ).data
    const lost = graph.bridges.filter((b) => b.kind === 'link')
    expect(lost).toHaveLength(1)
    expect(lost[0]).toMatchObject({ evidenceLost: true, link: { reach: 'extended', warnings: [] } })
  })
})
