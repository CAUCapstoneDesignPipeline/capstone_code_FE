import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

let server: ReturnType<typeof createMockServer>
let base: string
let token: string

/**
 * 저장 후 자동 분석은 테스트 안에서 시작되지 않을 만큼 늦추고(중간 상태를 확인할 수 있게),
 * 분석은 analyzeNow(명시적 요청)로 바로 돌린다.
 */
async function start(
  analysis: {
    fail?: boolean
    off?: boolean
    externalKnowledge?: boolean
    chatOff?: boolean
    galaxyDemo?: boolean
  } = {},
) {
  server = createMockServer({ analysis: { debounceMs: 10_000, runMs: 20, ...analysis } })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const res = await fetch(`${base}/auth/dev/token`, { method: 'POST' })
  token = ((await res.json()) as { accessToken: string }).accessToken
}

const stop = () => new Promise<void>((resolve) => server.close(() => resolve()))

beforeEach(() => start())
afterEach(stop)

async function call(method: string, path: string, body?: unknown, auth = true) {
  const headers: Record<string, string> = auth ? { Authorization: `Bearer ${token}` } : {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : undefined }
}

const errorCode = (r: { data: { error?: { code: string } } }) => r.data.error?.code

describe('주제', () => {
  it('처음에는 비어 있고 미분류 0', async () => {
    expect((await call('GET', '/topics')).data).toEqual({ topics: [], unassignedNoteCount: 0 })
  })

  it('만든 순서대로 sortOrder가 붙고, 같은 이름은 409 TOPIC_NAME_TAKEN', async () => {
    const a = await call('POST', '/topics', { name: ' 네트워크 ' })
    const b = await call('POST', '/topics', { name: 'DB' })
    expect(a.status).toBe(201)
    expect(a.data).toMatchObject({ name: '네트워크', sortOrder: 0, noteCount: 0 })
    expect(b.data.sortOrder).toBe(1)
    expect(errorCode(await call('POST', '/topics', { name: 'DB' }))).toBe('TOPIC_NAME_TAKEN')
    expect((await call('GET', '/topics')).data.topics.map((t: { name: string }) => t.name)).toEqual(
      ['네트워크', 'DB'],
    )
  })

  it("이름에 '/'가 있으면 VALIDATION_FAILED", async () => {
    const r = await call('POST', '/topics', { name: 'a/b' })
    expect(r.status).toBe(400)
    expect(r.data.error.details.fields).toEqual([{ field: 'name', reason: 'contains_slash' }])
  })

  it('/api 경로로도 받는다', async () => {
    expect((await call('GET', '/api/topics')).status).toBe(200)
  })
})

describe('주제 색 (docs api/rules.md "주제 색")', () => {
  it('최상위가 될 때 빈 칸 중 가장 작은 번호, 하위 주제는 null', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const b = (await call('POST', '/topics', { name: 'B' })).data
    const sub = (await call('POST', '/topics', { name: '하위', parentId: a.id })).data
    expect([a.colorSlot, b.colorSlot, sub.colorSlot]).toEqual([1, 2, null])
    // 하위로 옮기면 비우고, 다시 최상위로 오면 빈 칸을 받는다
    expect((await call('PUT', `/topics/${b.id}/parent`, { parentId: a.id })).data.colorSlot).toBe(
      null,
    )
    expect((await call('POST', '/topics', { name: 'C' })).data.colorSlot).toBe(2)
    expect((await call('PUT', `/topics/${b.id}/parent`, { parentId: null })).data.colorSlot).toBe(3)
    // 최상위 주제를 지우면 올라온 하위 주제가 빈 칸(지운 주제의 칸 포함)을 받는다
    await call('DELETE', `/topics/${a.id}`)
    const topics = (await call('GET', '/topics')).data.topics as {
      name: string
      colorSlot: number
    }[]
    expect(topics.find((t) => t.name === '하위')?.colorSlot).toBe(1)
  })

  it('PATCH로 색을 바꾸고, 범위 밖·하위 주제·빈 요청은 400', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const b = (await call('POST', '/topics', { name: 'B' })).data
    const sub = (await call('POST', '/topics', { name: '하위', parentId: a.id })).data
    // 다른 주제가 쓰는 칸도 고를 수 있다
    expect((await call('PATCH', `/topics/${b.id}`, { colorSlot: 1 })).data).toMatchObject({
      name: 'B',
      colorSlot: 1,
    })
    const reason = async (id: string, body: unknown) =>
      (await call('PATCH', `/topics/${id}`, body)).data.error.details.fields[0].reason
    expect(await reason(a.id, { colorSlot: 25 })).toBe('out_of_range')
    expect(await reason(sub.id, { colorSlot: 3 })).toBe('not_root')
    expect(await reason(a.id, {})).toBe('empty')
  })
})

describe('수강 학기 (docs api/rules.md "수강 학기", docs #61)', () => {
  const fieldOf = async (method: string, path: string, body: unknown) => {
    const r = await call(method, path, body)
    return [r.status, r.data.error?.details?.fields?.[0]]
  }

  it('학기를 쓰지 않으면 응답에 termYear·term이 없다 (null로도 오지 않는다)', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const sub = (await call('POST', '/topics', { name: '하위', parentId: a.id })).data
    expect(a).not.toHaveProperty('termYear')
    expect(a).not.toHaveProperty('term')
    expect(sub).not.toHaveProperty('termYear')
    const listed = (await call('GET', '/topics')).data.topics
    for (const t of listed) expect(Object.keys(t)).not.toContain('term')
    // 이름만 고쳐도 그대로다
    expect((await call('PATCH', `/topics/${a.id}`, { name: 'A2' })).data).not.toHaveProperty('term')
  })

  it('최상위 주제를 만들 때 쓰고, PATCH로 바꾸고 비운다 (보내지 않으면 그대로)', async () => {
    const a = (await call('POST', '/topics', { name: 'A', termYear: 2026, term: 'first' })).data
    expect(a).toMatchObject({ termYear: 2026, term: 'first' })
    expect((await call('PATCH', `/topics/${a.id}`, { name: 'B' })).data).toMatchObject({
      name: 'B',
      termYear: 2026,
      term: 'first',
    })
    expect(
      (await call('PATCH', `/topics/${a.id}`, { termYear: 2025, term: 'winter' })).data,
    ).toMatchObject({ termYear: 2025, term: 'winter' })
    const cleared = (await call('PATCH', `/topics/${a.id}`, { termYear: null, term: null })).data
    expect(cleared).not.toHaveProperty('termYear')
    expect(cleared).not.toHaveProperty('term')
    // 둘 다 null로 만들어도 받는다
    expect(
      (await call('POST', '/topics', { name: 'C', termYear: null, term: null })).data,
    ).not.toHaveProperty('term')
  })

  it('하나만 보내거나 한쪽만 null이면 400 (field는 빠졌거나 null인 쪽)', async () => {
    const a = (await call('POST', '/topics', { name: 'A', termYear: 2026, term: 'first' })).data
    expect(await fieldOf('POST', '/topics', { name: 'X', termYear: 2026 })).toEqual([
      400,
      { field: 'term', reason: 'invalid' },
    ])
    expect(await fieldOf('POST', '/topics', { name: 'X', term: 'first' })).toEqual([
      400,
      { field: 'termYear', reason: 'invalid' },
    ])
    expect(await fieldOf('PATCH', `/topics/${a.id}`, { termYear: 2026, term: null })).toEqual([
      400,
      { field: 'term', reason: 'invalid' },
    ])
    expect(await fieldOf('PATCH', `/topics/${a.id}`, { termYear: null, term: 'first' })).toEqual([
      400,
      { field: 'termYear', reason: 'invalid' },
    ])
    expect(await fieldOf('PATCH', `/topics/${a.id}`, { termYear: null })).toEqual([
      400,
      { field: 'term', reason: 'invalid' },
    ])
    // 실패한 요청은 아무것도 바꾸지 않는다
    expect((await call('GET', '/topics')).data.topics[0]).toMatchObject({
      termYear: 2026,
      term: 'first',
    })
  })

  it('연도 범위(2000~2100)와 학기 값을 검사한다', async () => {
    const body = (termYear: unknown, term: unknown) => ({ name: 'X', termYear, term })
    expect(await fieldOf('POST', '/topics', body(1999, 'first'))).toEqual([
      400,
      { field: 'termYear', reason: 'out_of_range' },
    ])
    expect(await fieldOf('POST', '/topics', body(2101, 'first'))).toEqual([
      400,
      { field: 'termYear', reason: 'out_of_range' },
    ])
    expect(await fieldOf('POST', '/topics', body(2025.5, 'first'))).toEqual([
      400,
      { field: 'termYear', reason: 'out_of_range' },
    ])
    expect(await fieldOf('POST', '/topics', body(2025, 'spring'))).toEqual([
      400,
      { field: 'term', reason: 'invalid' },
    ])
    expect((await call('POST', '/topics', body(2000, 'winter'))).status).toBe(201)
    expect((await call('POST', '/topics', { ...body(2100, 'summer'), name: 'Y' })).status).toBe(201)
  })

  it('하위 주제에는 null이 아닌 값을 받지 않고, 둘 다 null은 받되 바꾸는 것이 없다', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const sub = (await call('POST', '/topics', { name: '하위', parentId: a.id })).data
    expect(
      await fieldOf('POST', '/topics', {
        name: 'S',
        parentId: a.id,
        termYear: 2026,
        term: 'first',
      }),
    ).toEqual([400, { field: 'termYear', reason: 'not_root' }])
    expect(await fieldOf('PATCH', `/topics/${sub.id}`, { termYear: 2026, term: 'first' })).toEqual([
      400,
      { field: 'termYear', reason: 'not_root' },
    ])
    const same = await call('PATCH', `/topics/${sub.id}`, { termYear: null, term: null })
    expect(same.status).toBe(200)
    expect(same.data).not.toHaveProperty('termYear')
  })

  it('오류가 겹치면 형식 → 범위 → 주제 소유(404) → 최상위 여부 순으로 먼저 걸린 것을 준다', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const missing = randomUUID()
    expect(await fieldOf('POST', '/topics', { name: 'X', termYear: 1999, term: 'spring' })).toEqual(
      [400, { field: 'term', reason: 'invalid' }],
    )
    expect(
      await fieldOf('POST', '/topics', { name: 'X', parentId: missing, termYear: 2026 }),
    ).toEqual([400, { field: 'term', reason: 'invalid' }])
    expect(
      await fieldOf('POST', '/topics', {
        name: 'X',
        parentId: missing,
        termYear: 1999,
        term: 'first',
      }),
    ).toEqual([400, { field: 'termYear', reason: 'out_of_range' }])
    const notFound = await call('POST', '/topics', {
      name: 'X',
      parentId: missing,
      termYear: 2026,
      term: 'first',
    })
    expect([notFound.status, errorCode(notFound)]).toEqual([404, 'NOT_FOUND'])
    expect(
      await fieldOf('PATCH', `/topics/${missing}`, { termYear: 2026, term: 'spring' }),
    ).toEqual([400, { field: 'term', reason: 'invalid' }])
    expect(await fieldOf('PATCH', `/topics/${missing}`, { termYear: 1999, term: 'first' })).toEqual(
      [400, { field: 'termYear', reason: 'out_of_range' }],
    )
    const sub = (await call('POST', '/topics', { name: '하위', parentId: a.id })).data
    expect(await fieldOf('PATCH', `/topics/${sub.id}`, { termYear: 1999, term: 'first' })).toEqual([
      400,
      { field: 'termYear', reason: 'out_of_range' },
    ])
  })

  it('아래로 옮기면 비우고, 다시 최상위가 되어도 채우지 않는다', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const b = (await call('POST', '/topics', { name: 'B', termYear: 2026, term: 'second' })).data
    const moved = (await call('PUT', `/topics/${b.id}/parent`, { parentId: a.id })).data
    expect(moved).not.toHaveProperty('termYear')
    expect(moved).not.toHaveProperty('term')
    const back = (await call('PUT', `/topics/${b.id}/parent`, { parentId: null })).data
    expect(back).not.toHaveProperty('termYear')
    expect(back).not.toHaveProperty('term')
  })
})

describe('로그인', () => {
  it('토큰이 없으면 401 UNAUTHENTICATED', async () => {
    const r = await call('GET', '/topics', undefined, false)
    expect(r.status).toBe(401)
    expect(errorCode(r)).toBe('UNAUTHENTICATED')
  })

  it('개발용 로그인 쿠키로 refresh하면 새 토큰을 받고, 쓴 refresh 토큰은 다시 못 쓴다', async () => {
    const login = await fetch(`${base}/auth/dev/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issueRefreshCookie: true }),
    })
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    const first = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { cookie } })
    expect(first.status).toBe(200)
    expect(((await first.json()) as { user: { providers: string[] } }).user.providers).toEqual([
      'dev',
    ])
    const again = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { cookie } })
    expect(again.status).toBe(401)
  })
})

describe('주제 순서', () => {
  it('모든 id를 보내면 그 순서로 0부터 다시 매긴다', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    const b = (await call('POST', '/topics', { name: 'B' })).data
    const r = await call('PUT', '/topics/order', { topicIds: [b.id, a.id] })
    expect(
      r.data.topics.map((t: { name: string; sortOrder: number }) => [t.name, t.sortOrder]),
    ).toEqual([
      ['B', 0],
      ['A', 1],
    ])
  })

  it('빠진 id가 있으면 409 TOPIC_ORDER_CONFLICT와 현재 목록', async () => {
    const a = (await call('POST', '/topics', { name: 'A' })).data
    await call('POST', '/topics', { name: 'B' })
    const r = await call('PUT', '/topics/order', { topicIds: [a.id] })
    expect(errorCode(r)).toBe('TOPIC_ORDER_CONFLICT')
    expect(r.data.error.details.current.topics).toHaveLength(2)
  })
})

describe('주제 계층 (docs Topic.parentId, BE #141)', () => {
  type T = { id: string; parentId: string | null; name: string; sortOrder: number }
  const list = async () => (await call('GET', '/topics')).data.topics as T[]
  const make = async (name: string, parentId: string | null = null) =>
    (await call('POST', '/topics', { name, parentId })).data as T

  it('parentId로 하위 주제를 만든다. 순서는 부모마다 0부터, 이름 중복은 같은 부모 안에서만', async () => {
    const net = await make('네트워크')
    const db = await make('DB')
    const tcp = await make('TCP', net.id)
    expect(tcp).toMatchObject({ parentId: net.id, sortOrder: 0 })
    expect((await make('TCP', db.id)).sortOrder).toBe(0)
    expect(errorCode(await call('POST', '/topics', { name: 'TCP', parentId: net.id }))).toBe(
      'TOPIC_NAME_TAKEN',
    )
    expect((await call('POST', '/topics', { name: 'x', parentId: randomUUID() })).status).toBe(404)
    // 목록은 모든 깊이를 한 배열로 (부모 다음에 그 하위)
    expect((await list()).map((t) => [t.name, t.parentId === null ? null : 'child'])).toEqual([
      ['네트워크', null],
      ['TCP', 'child'],
      ['DB', null],
      ['TCP', 'child'],
    ])
  })

  it('순서 변경은 한 부모 안의 id 전부만. 다른 부모의 id가 섞이면 409', async () => {
    const net = await make('네트워크')
    const a = await make('A', net.id)
    const b = await make('B', net.id)
    const r = await call('PUT', '/topics/order', { parentId: net.id, topicIds: [b.id, a.id] })
    expect(r.status).toBe(200)
    expect((await list()).filter((t) => t.parentId === net.id).map((t) => t.name)).toEqual([
      'B',
      'A',
    ])
    // 최상위 순서에 하위 주제를 섞으면 409
    const bad = await call('PUT', '/topics/order', { topicIds: [net.id, a.id] })
    expect(errorCode(bad)).toBe('TOPIC_ORDER_CONFLICT')
    expect(bad.data.error.details.current.topics).toHaveLength(3)
  })

  it('다른 주제 아래로 옮기면 하위 주제가 따라가고 새 부모의 마지막 순서. 자기 하위로는 400 cycle', async () => {
    const net = await make('네트워크')
    const db = await make('DB')
    const tcp = await make('TCP', net.id)
    await make('혼잡 제어', tcp.id)
    const moved = await call('PUT', `/topics/${tcp.id}/parent`, { parentId: db.id })
    expect(moved.data).toMatchObject({ parentId: db.id, sortOrder: 0 })
    const after = await list()
    expect(after.find((t) => t.name === '혼잡 제어')?.parentId).toBe(tcp.id)
    const cycle = await call('PUT', `/topics/${db.id}/parent`, { parentId: tcp.id })
    expect(cycle.status).toBe(400)
    expect(cycle.data.error.details.fields).toEqual([{ field: 'parentId', reason: 'cycle' }])
    // 최상위로
    expect((await call('PUT', `/topics/${tcp.id}/parent`, { parentId: null })).data).toMatchObject({
      parentId: null,
      sortOrder: 2,
    })
    // 새 부모에 같은 이름이 있으면 409
    await make('TCP', db.id)
    expect(errorCode(await call('PUT', `/topics/${tcp.id}/parent`, { parentId: db.id }))).toBe(
      'TOPIC_NAME_TAKEN',
    )
  })

  it('하위 주제를 지우면 그 하위 주제와 노트는 한 단계 위로 (미분류가 아니라 부모로)', async () => {
    const net = await make('네트워크')
    const tcp = await make('TCP', net.id)
    const cc = await make('혼잡 제어', tcp.id)
    await call('POST', '/notes', { title: '슬로 스타트', topicId: tcp.id })
    expect((await call('DELETE', `/topics/${tcp.id}`)).status).toBe(204)
    const after = await list()
    expect(after.find((t) => t.id === cc.id)?.parentId).toBe(net.id)
    expect(after.find((t) => t.id === net.id)).toMatchObject({ noteCount: 1 })
  })

  it('올라갈 곳에 같은 이름의 주제가 있으면 409 TOPIC_NAME_TAKEN (details.names)', async () => {
    const net = await make('네트워크')
    const tcp = await make('TCP', net.id)
    await make('혼잡 제어', tcp.id)
    await make('혼잡 제어', net.id)
    const r = await call('DELETE', `/topics/${tcp.id}`)
    expect(r.data.error).toMatchObject({
      code: 'TOPIC_NAME_TAKEN',
      details: { names: ['혼잡 제어'] },
    })
  })
})

describe('노트', () => {
  it('같은 주제 안에서만 제목이 유일하다', async () => {
    const net = (await call('POST', '/topics', { name: '네트워크' })).data
    const db = (await call('POST', '/topics', { name: 'DB' })).data
    const first = await call('POST', '/notes', { title: '재시도 정책', topicId: net.id })
    expect(first.status).toBe(201)
    expect(first.data).toMatchObject({ version: 0, body: '', topicId: net.id })
    expect(errorCode(await call('POST', '/notes', { title: '재시도 정책', topicId: net.id }))).toBe(
      'NOTE_TITLE_TAKEN',
    )
    expect((await call('POST', '/notes', { title: '재시도 정책', topicId: db.id })).status).toBe(
      201,
    )
    expect((await call('GET', '/topics')).data.topics[0].noteCount).toBe(1)
  })

  it('없는 주제에 만들면 404', async () => {
    const r = await call('POST', '/notes', {
      title: 'a',
      topicId: '00000000-0000-0000-0000-000000000000',
    })
    expect(errorCode(r)).toBe('NOT_FOUND')
  })

  it('수정하면 version이 오르고, 옛 version으로 저장하면 NOTE_CONFLICT와 현재 노트', async () => {
    const note = (await call('POST', '/notes', { title: '재시도 정책' })).data
    const a = await call('PUT', `/notes/${note.id}`, {
      title: '재시도 정책',
      body: 'A',
      version: 0,
    })
    expect(a.data.version).toBe(1)
    const b = await call('PUT', `/notes/${note.id}`, {
      title: '재시도 정책',
      body: 'B',
      version: 0,
    })
    expect(b.status).toBe(409)
    expect(b.data.error.code).toBe('NOTE_CONFLICT')
    expect(b.data.error.details.current).toMatchObject({ body: 'A', version: 1 })
  })

  it('지운 노트를 저장하면 NOT_FOUND', async () => {
    const note = (await call('POST', '/notes', { title: 'a' })).data
    expect((await call('DELETE', `/notes/${note.id}`)).status).toBe(204)
    const r = await call('PUT', `/notes/${note.id}`, { title: 'a', body: '', version: 0 })
    expect(errorCode(r)).toBe('NOT_FOUND')
  })

  it('이동해도 version은 그대로이고, 같은 제목이 있는 주제로는 옮기지 않는다', async () => {
    const db = (await call('POST', '/topics', { name: 'DB' })).data
    const note = (await call('POST', '/notes', { title: '인덱스' })).data
    await call('POST', '/notes', { title: '인덱스', topicId: db.id })
    expect(errorCode(await call('PUT', `/notes/${note.id}/topic`, { topicId: db.id }))).toBe(
      'NOTE_TITLE_TAKEN',
    )
    const other = (await call('POST', '/notes', { title: '샤딩' })).data
    await call('PUT', `/notes/${other.id}`, { title: '샤딩', body: 'x', version: 0 })
    const moved = await call('PUT', `/notes/${other.id}/topic`, { topicId: db.id })
    expect(moved.data).toMatchObject({ topicId: db.id, version: 1 })
  })

  it('검색: 제목·본문 부분 일치(대소문자 무시), 미분류만 보기', async () => {
    const net = (await call('POST', '/topics', { name: '네트워크' })).data
    await call('POST', '/notes', { title: '재시도 정책', topicId: net.id })
    await call('POST', '/notes', { title: '타임아웃', body: '실패하면 재시도한다. RETRY' })
    await call('POST', '/notes', { title: '인덱스' })

    const q = await call('GET', `/notes?q=${encodeURIComponent('재시도')}`)
    expect(q.data.notes.map((n: { title: string }) => n.title).sort()).toEqual(
      ['재시도 정책', '타임아웃'].sort(),
    )
    expect(q.data.notes.find((n: { title: string }) => n.title === '타임아웃').snippet).toContain(
      '재시도',
    )
    expect((await call('GET', '/notes?q=retry')).data.notes).toHaveLength(1)
    expect((await call('GET', '/notes?topicId=none')).data.notes).toHaveLength(2)
  })
})

describe('주제 삭제', () => {
  it('미분류에 같은 제목이 있으면 막고 겹치는 제목을 알려준다', async () => {
    const db = (await call('POST', '/topics', { name: 'DB' })).data
    await call('POST', '/notes', { title: '인덱스' })
    await call('POST', '/notes', { title: '인덱스', topicId: db.id })
    const r = await call('DELETE', `/topics/${db.id}`)
    expect(r.status).toBe(409)
    expect(r.data.error).toMatchObject({
      code: 'NOTE_TITLE_TAKEN',
      details: { titles: ['인덱스'] },
    })
  })

  it('겹치지 않으면 지우고 노트는 미분류로 옮긴다', async () => {
    const db = (await call('POST', '/topics', { name: 'DB' })).data
    await call('POST', '/notes', { title: '샤딩', topicId: db.id })
    expect((await call('DELETE', `/topics/${db.id}`)).status).toBe(204)
    expect((await call('GET', '/topics')).data).toEqual({ topics: [], unassignedNoteCount: 1 })
  })
})

async function noteWith(body: string, topicId: string | null = null) {
  const n = (await call('POST', '/notes', { title: '재시도 정책', topicId })).data
  return (await call('PUT', `/notes/${n.id}`, { title: n.title, body, version: 0 })).data
}

/** 명시적으로 분석을 요청하고 끝날 때까지 기다린다 */
async function analyzeNow(noteId: string) {
  await call('POST', `/notes/${noteId}/analysis`)
  return settledJob(noteId)
}

/** 가장 최근 작업이 끝날 때까지 기다린다 */
async function settledJob(noteId: string) {
  for (let i = 0; i < 100; i++) {
    const { job } = (await call('GET', `/notes/${noteId}/analysis`)).data
    if (job && (job.status === 'succeeded' || job.status === 'failed')) return job
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('분석이 끝나지 않았다')
}

describe('분석 작업 (draft)', () => {
  it('새로 만든 빈 노트는 분석한 적이 없다', async () => {
    const n = (await call('POST', '/notes', { title: '빈 노트' })).data
    expect((await call('GET', `/notes/${n.id}/analysis`)).data).toEqual({ job: null })
    expect((await call('GET', `/notes/${n.id}/graph`)).data).toEqual({
      noteId: n.id,
      analysis: null,
      concepts: [],
      relations: [],
    })
  })

  it('저장하면 pending이 생기고, 실행하면 running을 거쳐 succeeded', async () => {
    const n = await noteWith('**WAL**')
    const { job } = (await call('GET', `/notes/${n.id}/analysis`)).data
    expect(job).toMatchObject({ noteId: n.id, noteVersion: 1, status: 'pending', startedAt: null })
    const done = await analyzeNow(n.id)
    expect(done).toMatchObject({ id: job.id, status: 'succeeded', errorMessage: null })
    expect(done.startedAt).not.toBeNull()
  })

  it('연달아 저장하면 작업은 하나이고, 실행 전에 입력이 바뀌었으면 최신 version으로 새로 만든다', async () => {
    const n = await noteWith('**A**')
    const first = (await call('GET', `/notes/${n.id}/analysis`)).data.job
    await call('PUT', `/notes/${n.id}`, { title: n.title, body: '**A** **B**', version: 1 })
    expect((await call('GET', `/notes/${n.id}/analysis`)).data.job.id).toBe(first.id)
    // 실행 시점에 바뀐 입력을 보고 SUPERSEDED. 새 작업은 debounce를 기다린다.
    await call('POST', `/notes/${n.id}/analysis`)
    await new Promise((r) => setTimeout(r, 50))
    const next = (await call('GET', `/notes/${n.id}/analysis`)).data.job
    expect(next).toMatchObject({ noteVersion: 2, status: 'pending' })
    expect(next.id).not.toBe(first.id)
    expect(await analyzeNow(n.id)).toMatchObject({ id: next.id, status: 'succeeded' })
  })

  it('명시적 요청은 활성 작업이 있으면 그 작업을, 끝났으면 새 작업을 준다 (202)', async () => {
    const n = await noteWith('**A**')
    const active = (await call('GET', `/notes/${n.id}/analysis`)).data.job
    const r = await call('POST', `/notes/${n.id}/analysis`)
    expect(r.status).toBe(202)
    expect(r.data.id).toBe(active.id)
    await settledJob(n.id)
    const again = await call('POST', `/notes/${n.id}/analysis`)
    expect(again.data).toMatchObject({ status: 'pending', noteVersion: 1 })
    expect(again.data.id).not.toBe(active.id)
  })

  it('주제를 옮기면 version은 그대로지만 다시 분석하고, 근거의 주제가 바뀐다', async () => {
    const db = (await call('POST', '/topics', { name: 'DB' })).data
    const n = await noteWith('**A**와 **B**')
    await analyzeNow(n.id)
    await call('PUT', `/notes/${n.id}/topic`, { topicId: db.id })
    expect((await call('GET', `/notes/${n.id}/analysis`)).data.job).toMatchObject({
      noteVersion: 1,
      status: 'pending',
    })
    await analyzeNow(n.id)
    const g = (await call('GET', `/notes/${n.id}/graph`)).data
    expect(g.relations[0].evidence[0].topic).toEqual({ id: db.id, name: 'DB' })
  })

  it('AI 서버가 꺼져 있으면 failed와 오류 문구, 개념·관계는 비어 있다', async () => {
    await stop()
    await start({ fail: true })
    const n = await noteWith('**A**와 **B**')
    expect(await analyzeNow(n.id)).toMatchObject({
      status: 'failed',
      errorMessage: 'AI 서버에 연결하지 못했습니다.',
    })
    expect((await call('GET', `/notes/${n.id}/graph`)).data).toMatchObject({
      analysis: { status: 'failed' },
      concepts: [],
      relations: [],
    })
  })

  it('없는 노트는 404', async () => {
    const r = await call('GET', '/notes/00000000-0000-4000-8000-000000000999/analysis')
    expect(errorCode(r)).toBe('NOT_FOUND')
  })
})

describe('노트별 개념·관계 (draft)', () => {
  it('굵게 쓴 말이 개념이고, 한 문장의 개념끼리 관계가 되며 근거는 그 문장 (UTF-16 위치)', async () => {
    const topic = (await call('POST', '/topics', { name: '네트워크' })).data
    const body = '# 정리\n클라이언트는 **응답 시간 초과**가 되면 **재전송**한다. 끝.'
    const n = await noteWith(body, topic.id)
    await analyzeNow(n.id)
    const g = (await call('GET', `/notes/${n.id}/graph`)).data
    expect(g.analysis).toMatchObject({ noteId: n.id, noteVersion: 1, status: 'succeeded' })
    expect(g.concepts.map((c: { label: string }) => c.label)).toEqual(['응답 시간 초과', '재전송'])
    const m = g.concepts[1].mentions[0]
    expect(body.slice(m.startOffset, m.endOffset)).toBe('재전송')
    expect(g.relations).toHaveLength(1)
    const r = g.relations[0]
    expect(r).toMatchObject({
      source: { label: '응답 시간 초과' },
      target: { label: '재전송' },
      type: { code: 'causes', label: '원인' },
      origin: 'extracted',
      status: 'active',
    })
    expect(r.evidence[0]).toMatchObject({
      noteTitle: '재시도 정책',
      topic: { id: topic.id, name: '네트워크' },
      quote: '클라이언트는 **응답 시간 초과**가 되면 **재전송**한다.',
    })
    expect(body.slice(r.evidence[0].startOffset, r.evidence[0].endOffset)).toBe(r.evidence[0].quote)
  })

  it('결과는 마지막으로 성공한 분석의 것이고, 다시 저장해도 끝나기 전까지 그대로다', async () => {
    const n = await noteWith('**A**와 **B**')
    await analyzeNow(n.id)
    await call('PUT', `/notes/${n.id}`, { title: n.title, body: '없음', version: 1 })
    const g = (await call('GET', `/notes/${n.id}/graph`)).data
    expect(g.analysis.status).toBe('pending')
    expect(g.concepts).toHaveLength(2)
    await analyzeNow(n.id)
    expect((await call('GET', `/notes/${n.id}/graph`)).data.concepts).toEqual([])
  })

  it('별칭은 하나의 개념이고, 다시 불러와도 id가 같다', async () => {
    const n = await noteWith('**WAL**은 **Write Ahead Logging**과 같이 쓴다.')
    await analyzeNow(n.id)
    const a = (await call('GET', `/notes/${n.id}/graph`)).data
    const b = (await call('GET', `/notes/${n.id}/graph`)).data
    expect(a.concepts).toHaveLength(1)
    expect(a.concepts[0].mentions).toHaveLength(2)
    expect(a.relations).toEqual([])
    expect(b).toEqual(a)
  })
})

describe('페이지 그래프 (v0.4.0-draft · W3-13)', () => {
  it('노드는 모든 페이지, 같은 개념을 쓴 두 페이지는 선 1개(공유 키워드 포함)', async () => {
    const net = (await call('POST', '/topics', { name: '네트워크' })).data
    const db = (await call('POST', '/topics', { name: 'DB' })).data
    const a = (await call('POST', '/notes', { title: '재시도', topicId: net.id })).data
    await call('PUT', `/notes/${a.id}`, {
      title: '재시도',
      body: '**재전송**은 **중복 실행**이 되면 위험하다. **중복 행**도 생긴다.',
      version: 0,
    })
    const b = (await call('POST', '/notes', { title: '멱등성', topicId: db.id })).data
    await call('PUT', `/notes/${b.id}`, {
      title: '멱등성',
      body: '**중복 실행**은 **중복 행**을 만들기 때문.',
      version: 0,
    })
    const lonely = (await call('POST', '/notes', { title: '외톨이', topicId: null })).data
    await analyzeNow(a.id)
    await analyzeNow(b.id)

    const g = (await call('GET', '/graph')).data
    expect(g.scope).toBe('all')
    expect(g.nodes).toEqual(
      expect.arrayContaining([
        { id: a.id, title: '재시도', topicId: net.id },
        { id: b.id, title: '멱등성', topicId: db.id },
        { id: lonely.id, title: '외톨이', topicId: null },
      ]),
    )
    // 공유 키워드가 둘이어도 선은 하나
    expect(g.edges).toEqual([
      { sourceId: a.id, targetId: b.id, sharedKeywords: ['중복 실행', '중복 행'] },
    ])

    const topic = (await call('GET', `/graph?scope=topic&topicId=${db.id}`)).data
    expect(topic.nodes).toEqual([{ id: b.id, title: '멱등성', topicId: db.id }])
    expect(topic.edges).toEqual([])

    // 미분류(none)와 없는 주제(404)
    const none = (await call('GET', '/graph?scope=topic&topicId=none')).data
    expect(none.nodes).toEqual([{ id: lonely.id, title: '외톨이', topicId: null }])
    const missing = await call(
      'GET',
      '/graph?scope=topic&topicId=8a1d2f60-3c4b-4d8e-9f10-2b3c4d5e6f70',
    )
    expect(missing.status).toBe(404)
    expect(errorCode(missing)).toBe('NOT_FOUND')
  })

  it('scope가 틀리거나 필요한 id가 없으면 400 (scope=note는 v0.4에서 뺐다)', async () => {
    expect(errorCode(await call('GET', '/graph?scope=x'))).toBe('VALIDATION_FAILED')
    expect(errorCode(await call('GET', '/graph?scope=note'))).toBe('VALIDATION_FAILED')
    expect(errorCode(await call('GET', '/graph?scope=topic'))).toBe('VALIDATION_FAILED')
  })
})

describe('추천 (v0.4.0-draft)', () => {
  async function settledRecommendation(jobId: string) {
    for (let i = 0; i < 100; i++) {
      const job = (await call('GET', `/recommendation-jobs/${jobId}`)).data
      if (job.status === 'completed') return job
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('추천 작업이 끝나지 않음')
  }

  it('같은 키워드를 쓴 다른 노트가 있으면 근거 A·B(원문 위치 포함)로 추천한다', async () => {
    const a = (await call('POST', '/notes', { title: '재시도 정책' })).data
    const bodyA = '# 재시도\n클라이언트는 **재전송**한다.'
    await call('PUT', `/notes/${a.id}`, { title: '재시도 정책', body: bodyA, version: 0 })
    const b = (await call('POST', '/notes', { title: '멱등성' })).data
    const bodyB = '**재전송**해도 결과가 같다.'
    await call('PUT', `/notes/${b.id}`, { title: '멱등성', body: bodyB, version: 0 })

    const created = await call('POST', `/notes/${a.id}/recommendation-jobs`)
    expect(created.status).toBe(202)
    expect(created.data).toMatchObject({
      noteId: a.id,
      status: 'pending',
      outcome: null,
      recommendations: [],
    })
    // 끝나기 전에 다시 요청하면 같은 작업
    expect((await call('POST', `/notes/${a.id}/recommendation-jobs`)).data.id).toBe(created.data.id)

    const job = await settledRecommendation(created.data.id)
    expect(job.outcome).toBe('RECOMMENDED')
    expect(job.recommendations).toHaveLength(1)
    const [r] = job.recommendations
    expect(r).toMatchObject({ revision: 1, freshness: 'current' })
    expect(r.evidenceA).toEqual({
      noteId: a.id,
      noteTitle: '재시도 정책',
      noteVersion: 1,
      startOffset: bodyA.indexOf('클라이언트'),
      endOffset: bodyA.length,
      quote: '클라이언트는 **재전송**한다.',
    })
    expect(r.evidenceB).toMatchObject({ noteId: b.id, startOffset: 0, quote: bodyB })
    expect(r.relatedKeywords).toEqual(['재전송'])
    // 지금 AI는 외부 지식을 만들지 않는다 (AI #19)
    expect(r.externalKnowledge).toBeNull()
  })

  it('--external-knowledge면 예시 외부 지식을 준다', async () => {
    await stop()
    await start({ externalKnowledge: true })
    const a = (await call('POST', '/notes', { title: 'A', body: '**공유**한다.' })).data
    await call('POST', '/notes', { title: 'B', body: '**공유**된다.' })
    const created = await call('POST', `/notes/${a.id}/recommendation-jobs`)
    const [r] = (await settledRecommendation(created.data.id)).recommendations
    expect(r.externalKnowledge.sourceUrl).toMatch(/^https:/)
  })

  it('--fail-analysis면 추천 작업은 RECOMMENDATION_FAILED + 빈 배열로 끝난다', async () => {
    await stop()
    await start({ fail: true })
    const a = (await call('POST', '/notes', { title: 'A', body: '**공유**한다.' })).data
    await call('POST', '/notes', { title: 'B', body: '**공유**된다.' })
    const created = await call('POST', `/notes/${a.id}/recommendation-jobs`)
    const job = await settledRecommendation(created.data.id)
    expect(job).toMatchObject({ outcome: 'RECOMMENDATION_FAILED', recommendations: [] })
  })

  it('추천 카드에 답하면 204, 잘못된 답은 400, 없는 추천은 404', async () => {
    const a = (await call('POST', '/notes', { title: 'A', body: '**공유**한다.' })).data
    await call('POST', '/notes', { title: 'B', body: '**공유**된다.' })
    const created = await call('POST', `/notes/${a.id}/recommendation-jobs`)
    const [r] = (await settledRecommendation(created.data.id)).recommendations
    const send = (action: string) => call('POST', `/recommendations/${r.id}/feedback`, { action })
    // confused 뒤 최종 답은 204, 같은 답 재전송도 204
    expect((await send('confused')).status).toBe(204)
    expect((await send('known')).status).toBe(204)
    expect((await send('known')).status).toBe(204)
    // 최종 답 뒤 다른 답은 409 REVIEW_CONFLICT
    for (const other of ['understood', 'confused']) {
      const conflict = await send(other)
      expect(conflict.status).toBe(409)
      expect(errorCode(conflict)).toBe('REVIEW_CONFLICT')
    }
    expect(
      errorCode(await call('POST', `/recommendations/${r.id}/feedback`, { action: 'nope' })),
    ).toBe('VALIDATION_FAILED')
    expect((await call('POST', '/recommendations/nope/feedback', { action: 'known' })).status).toBe(
      404,
    )
  })

  it('다시 분석하면 같은 추천은 같은 id(결론은 조금 바뀜)이고, 이번에 안 나온 추천도 근거가 남아 있으면 남는다', async () => {
    const a = (await call('POST', '/notes', { title: 'A', body: '**가** **나** **다** **라**' }))
      .data
    await call('POST', '/notes', { title: 'B', body: '**가** **나** **다** **라**' })
    type Rec = { id: string; conclusion: string; freshness: string; revision: number }
    const run = async () =>
      (
        await settledRecommendation(
          (await call('POST', `/notes/${a.id}/recommendation-jobs`)).data.id,
        )
      ).recommendations as Rec[]
    const first = await run()
    expect(first).toHaveLength(4)
    expect(first.every((r) => r.freshness === 'current' && r.revision === 1)).toBe(true)
    const firstIds = first.map((r) => r.id)

    // 2회차는 하나를 빼고 새 id 셋을 더한다. 작업 응답은 노트의 답할 수 있는 추천 가운데 5개다
    await run()
    const open = (await call('GET', '/recommendations')).data.recommendations as (Rec & {
      status: string
    })[]
    expect(open).toHaveLength(7)
    expect(firstIds.every((id) => open.some((r) => r.id === id))).toBe(true)
    expect(open.every((r) => r.freshness === 'current' && r.status === 'pending')).toBe(true)
    const revised = open.find((r) => r.revision === 2)
    expect(revised?.conclusion).toContain('근거 갱신 rev 2')

    // 이번에 안 나온 추천에도 답할 수 있다
    const dropped = firstIds.find(
      (id) => !open.find((r) => r.id === id)?.conclusion.includes('2번째'),
    )
    expect(dropped).toBeDefined()
    expect(
      (await call('POST', `/recommendations/${dropped}/feedback`, { action: 'known' })).status,
    ).toBe(204)
    expect(
      (await call('GET', '/recommendations')).data.recommendations.some(
        (r: { id: string }) => r.id === dropped,
      ),
    ).toBe(false)
  })

  it('근거 노트 두 쪽 어디서 받아도 같은 추천이고, 근거 A는 받은 노트다', async () => {
    const a = (await call('POST', '/notes', { title: 'A', body: '**공유**한다.' })).data
    const b = (await call('POST', '/notes', { title: 'B', body: '**공유**된다.' })).data
    const fromA = (
      await settledRecommendation(
        (await call('POST', `/notes/${a.id}/recommendation-jobs`)).data.id,
      )
    ).recommendations
    // B는 따로 분석하지 않았지만, B의 작업도 같은 추천을 B 쪽으로 돌려 준다
    const fromB = (
      await settledRecommendation(
        (await call('POST', `/notes/${b.id}/recommendation-jobs`)).data.id,
      )
    ).recommendations
    expect(fromB.map((r: { id: string }) => r.id)).toEqual(fromA.map((r: { id: string }) => r.id))
    expect(fromB[0].evidenceA.noteId).toBe(b.id)
    expect(fromB[0].evidenceB.noteId).toBe(a.id)
  })

  it('이어질 노트가 없으면 NO_RECOMMENDATIONS + 빈 배열, 없는 작업·노트는 404', async () => {
    const a = (await call('POST', '/notes', { title: '혼자', body: '**외톨이**' })).data
    const created = await call('POST', `/notes/${a.id}/recommendation-jobs`)
    expect(await settledRecommendation(created.data.id)).toMatchObject({
      outcome: 'NO_RECOMMENDATIONS',
      recommendations: [],
    })
    expect((await call('GET', '/recommendation-jobs/nope')).status).toBe(404)
    expect((await call('POST', '/notes/nope/recommendation-jobs')).status).toBe(404)
  })
})

describe('추천 챗봇 (SSE, docs PR #22)', () => {
  async function card() {
    const a = (await call('POST', '/notes', { title: 'A', body: '**공유**한다.' })).data
    await call('POST', '/notes', { title: 'B', body: '**공유**된다.' })
    const created = await call('POST', `/notes/${a.id}/recommendation-jobs`)
    for (let i = 0; i < 100; i++) {
      const job = (await call('GET', `/recommendation-jobs/${created.data.id}`)).data
      if (job.status === 'completed') return job.recommendations[0] as { id: string }
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('추천 작업이 끝나지 않음')
  }
  const chat = async (id: string, body: unknown) => {
    const res = await fetch(`${base}/recommendations/${id}/chat`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, type: res.headers.get('content-type'), text }
  }
  /** SSE 본문 → [event, data] */
  const events = (text: string) =>
    text
      .split('\n\n')
      .filter(Boolean)
      .map((block) => {
        const [e, d] = block.split('\n')
        return [e.replace('event:', ''), JSON.parse(d.replace('data:', ''))] as const
      })

  it('start · delta… · done 순서로 보내고, conversationId를 돌려준다', async () => {
    const r = await card()
    const res = await chat(r.id, {
      conversationId: 'c-1',
      messages: [{ role: 'user', content: '쉽게 풀어 줘' }],
    })
    expect(res.status).toBe(200)
    expect(res.type).toMatch(/^text\/event-stream/)
    const list = events(res.text)
    expect(list[0]).toEqual(['start', { conversationId: 'c-1' }])
    expect(list.at(-1)).toEqual(['done', { stopReason: 'end_turn' }])
    const deltas = list.filter(([e]) => e === 'delta')
    expect(deltas.length).toBeGreaterThan(1)
  })

  it("'끊김'이 든 질문은 글 몇 조각 뒤 CHAT_INTERRUPTED error 이벤트로 끝난다", async () => {
    const r = await card()
    const list = events((await chat(r.id, { messages: [{ role: 'user', content: '끊김' }] })).text)
    expect(list.at(-1)).toEqual([
      'error',
      { code: 'CHAT_INTERRUPTED', message: '답변이 중간에 끊겼습니다.', retryable: true },
    ])
    expect(list.some(([e]) => e === 'delta')).toBe(true)
  })

  it('대화 형식이 틀리면 400, 없는 추천은 404, 너무 길면 413', async () => {
    const r = await card()
    const u = (content: string) => ({ role: 'user', content })
    const a = (content: string) => ({ role: 'assistant', content })
    for (const messages of [[], [a('x')], [u('x'), a('y')], [u('x'), u('y')], [u('')]]) {
      expect((await chat(r.id, { messages })).status).toBe(400)
    }
    expect((await chat('nope', { messages: [u('x')] })).status).toBe(404)
    const long = Array.from({ length: 17 }, (_, i) => (i % 2 ? a : u)('가'.repeat(4000)))
    const res = await chat(r.id, { messages: long })
    expect(res.status).toBe(413)
    expect(JSON.parse(res.text).error.code).toBe('CHAT_INPUT_TOO_LARGE')
  })

  it('--chat-off면 503 AI_UNAVAILABLE', async () => {
    await stop()
    await start({ chatOff: true })
    const r = await card()
    const res = await chat(r.id, { messages: [{ role: 'user', content: 'x' }] })
    expect(res.status).toBe(503)
    expect(JSON.parse(res.text).error).toMatchObject({
      code: 'AI_UNAVAILABLE',
      details: { reason: 'CHAT_DISABLED' },
    })
  })
})

describe('AI 기능 여부 (AI-off 계약)', () => {
  it('기본은 분석·그래프를 켠 상태이고, 로그인 없이 받는다', async () => {
    expect((await call('GET', '/capabilities', undefined, false)).data).toEqual({
      analysisEnabled: true,
      graphEnabled: true,
      discoveriesEnabled: true,
    })
  })

  it('--ai-off: 지금 BE처럼 모두 꺼지고, 저장해도 작업이 없고, 분석 요청은 503, 그래프 경로는 404', async () => {
    await stop()
    await start({ off: true })
    expect((await call('GET', '/capabilities', undefined, false)).data).toEqual({
      analysisEnabled: false,
      graphEnabled: false,
      discoveriesEnabled: false,
    })
    const n = await noteWith('**A**와 **B**')
    expect((await call('GET', `/notes/${n.id}/analysis`)).data).toEqual({ job: null })
    const r = await call('POST', `/notes/${n.id}/analysis`)
    expect(r.status).toBe(503)
    expect(r.data.error).toMatchObject({
      code: 'AI_UNAVAILABLE',
      details: { reason: 'NOT_DEPLOYED' },
    })
    expect((await call('GET', `/notes/${n.id}/graph`)).status).toBe(404)
    expect((await call('GET', '/graph')).status).toBe(404)
    expect(
      errorCode(await call('POST', '/notes/00000000-0000-4000-8000-000000000999/analysis')),
    ).toBe('NOT_FOUND')
  })
})

describe('Galaxy 그래프 (계약 TopicGraph · BE #143, --galaxy-demo)', () => {
  type Level = {
    topics: {
      id: string
      name: string
      keywordCount: number
      hasChildren: boolean
      childTopicCount: number
      hasRecommended: boolean
      hasConfused: boolean
    }[]
    keywords: {
      id: string
      label: string
      origin: string
      topicId: string
      confused: boolean
      documents: { noteId: string; title: string }[]
      external?: boolean
      homePath?: { id: string; name: string }[]
    }[]
    edges: {
      sourceId: string
      targetId: string
      relationCount?: number
      evidence?: {
        noteId: string
        noteTitle: string
        noteVersion: number
        startOffset: number
        endOffset: number
        quote: string
      }[]
    }[]
    unassigned: { keywordCount: number; hasRecommended: boolean; hasConfused: boolean } | null
  }
  const level = async (topicId?: string) => {
    const r = await call('GET', topicId ? `/graph/topics/${topicId}` : '/graph/topics')
    expect(r.status).toBe(200)
    return r.data as Level
  }
  const named = (l: Level, name: string) => l.topics.find((t) => t.name === name)!

  it('플래그가 없으면 경로가 없다 (404)', async () => {
    const r = await call('GET', '/graph/topics')
    expect(r.status).toBe(404)
    expect(errorCode(r)).toBe('NOT_FOUND')
  })

  describe('데모 데이터', () => {
    beforeEach(async () => {
      await stop()
      await start({ galaxyDemo: true })
    })

    it('최상위: 주제만 (키워드 없음). 최상위 주제는 사이드바 주제와 같은 id', async () => {
      const root = await level()
      expect(root.keywords).toEqual([])
      expect(root.topics.map((t) => t.name)).toEqual([
        '네트워크',
        'DB',
        '알고리즘',
        'Linux',
        '읽을거리',
      ])
      const sidebar = (await call('GET', '/topics')).data as {
        topics: { id: string; parentId: string | null; name: string }[]
      }
      expect(sidebar.topics.filter((t) => t.parentId === null).map((t) => t.id)).toEqual(
        root.topics.map((t) => t.id),
      )
      // 하위 주제도 사이드바(주제 목록)에 같은 id로 있다
      const net = await level(named(root, '네트워크').id)
      const transport = sidebar.topics.find((t) => t.name === '전송 계층')!
      expect(transport.parentId).toBe(named(root, '네트워크').id)
      expect(named(net, '전송 계층').id).toBe(transport.id)
      // 키워드가 없는 주제, 안에 추천 지식이 있는 주제
      expect(named(root, '읽을거리')).toMatchObject({ keywordCount: 0, hasChildren: false })
      expect(named(root, '네트워크')).toMatchObject({ childTopicCount: 2, hasRecommended: true })
      expect(named(root, 'DB').hasRecommended).toBe(false)
    })

    it('주제 안: 하위 주제 + 그 주제에 바로 속한 키워드만, 2단계 이상 들어간다', async () => {
      const root = await level()
      const net = await level(named(root, '네트워크').id)
      expect(net.topics.map((t) => t.name)).toEqual(['전송 계층', '신뢰성'])
      // 다른 주제 키워드(손님, external)를 빼면 모두 이 주제에 바로 속한다
      expect(
        net.keywords
          .filter((k) => !k.external)
          .every((k) => k.topicId === named(root, '네트워크').id),
      ).toBe(true)
      expect(net.keywords.map((k) => k.label)).not.toContain('TCP')
      expect(net.keywords.find((k) => k.label === '멱등한 쓰기 설계')?.origin).toBe('generated')

      const transport = await level(named(net, '전송 계층').id)
      const congestion = await level(named(transport, '혼잡 제어').id)
      expect(congestion.topics).toEqual([])
      expect(congestion.keywords.map((k) => k.label)).toContain('혼잡 윈도우')
    })

    it('다른 주제 키워드(손님, docs #33 · BE #157): home 경로·근거 달린 선, 손님끼리 선 없음', async () => {
      const root = await level()
      const net = await level(named(root, '네트워크').id)
      const guests = net.keywords.filter((k) => k.external)
      expect(guests.map((k) => k.label).sort()).toEqual(['데드락', '트랜잭션'])
      const db = named(root, 'DB')
      for (const g of guests) {
        expect(g.topicId).toBe(db.id)
        expect(g.homePath).toEqual([{ id: db.id, name: 'DB' }])
      }
      const tx = guests.find((k) => k.label === '트랜잭션')!
      const retry = net.keywords.find((k) => k.label === '재시도')!
      const edge = net.edges.find(
        (e) =>
          [e.sourceId, e.targetId].includes(tx.id) && [e.sourceId, e.targetId].includes(retry.id),
      )!
      expect(edge.relationCount).toBe(1)
      const [evidence] = edge.evidence!
      // 근거 문장은 그 노트 본문의 그 자리에 있다 (노트 열기 → 강조)
      const note = await call('GET', `/notes/${evidence.noteId}`)
      expect(note.data.title).toBe(evidence.noteTitle)
      expect(note.data.version).toBe(evidence.noteVersion)
      expect((note.data.body as string).slice(evidence.startOffset, evidence.endOffset)).toBe(
        evidence.quote,
      )
      // docs #33: 모든 키워드에 external·homePath, 모든 선에 relationCount·evidence
      expect(
        net.keywords.every((k) => typeof k.external === 'boolean' && Array.isArray(k.homePath)),
      ).toBe(true)
      expect(net.edges.every((e) => (e.relationCount ?? 0) >= 1 && Array.isArray(e.evidence))).toBe(
        true,
      )
      expect(retry.homePath).toEqual([{ id: named(root, '네트워크').id, name: '네트워크' }])
      // 데드락–트랜잭션은 DB 안 관계지만 네트워크 단계에서는 둘 다 손님이라 선이 없다
      const guestIds = new Set(guests.map((g) => g.id))
      expect(net.edges.some((e) => guestIds.has(e.sourceId) && guestIds.has(e.targetId))).toBe(
        false,
      )
    })

    it('손님은 반대쪽 주제에서도 같은 규칙: DB 단계에 네트워크 키워드, 하위 주제 안 키워드는 손님이 아니다', async () => {
      const root = await level()
      const db = await level(named(root, 'DB').id)
      expect(
        db.keywords
          .filter((k) => k.external)
          .map((k) => [k.label, k.homePath?.map((s) => s.name)])
          .sort(),
      ).toEqual([
        ['멱등성', ['네트워크']],
        ['재시도', ['네트워크']],
        ['타임아웃', ['네트워크']],
      ])
      // 최상위에는 키워드가 없으므로 손님도 없다
      expect(root.keywords).toEqual([])
    })

    describe('"이해 안 됨" 지식 노드 (BE #170 가정, W3-23c)', () => {
      type Knowledge = Level['keywords'][number] & {
        understanding?: string | null
        recommendation?: { id: string; conclusion: string }
      }
      const knowledgeAt = async () => {
        const root = await level()
        const net = await level(named(root, '네트워크').id)
        const node = (net.keywords as Knowledge[]).find((k) => k.understanding != null)
        return { root, net, node }
      }

      it('confused 지식은 home 주제에 generated + understanding confused로, 경로 키워드와 선으로 이어진다', async () => {
        const { net, node } = await knowledgeAt()
        expect(node).toMatchObject({
          label: '트랜잭션 재실행 조건',
          origin: 'generated',
          understanding: 'confused',
        })
        // 챗봇을 열 추천 (계약 반영 전 가정)
        expect(node!.recommendation?.conclusion).toContain('멱등')
        const ends = (id: string) =>
          net.edges
            .filter((e) => e.sourceId === id || e.targetId === id)
            .map((e) => (e.sourceId === id ? e.targetId : e.sourceId))
        const labels = new Map(net.keywords.map((k) => [k.id, k]))
        expect(
          ends(node!.id)
            .map((id) => [labels.get(id)?.label, labels.get(id)?.external ?? false])
            .sort(),
        ).toEqual([
          ['재시도', false],
          ['트랜잭션', true],
        ])
        // 챗봇이 이 추천으로 답한다
        const res = await fetch(`${base}/recommendations/${node!.recommendation!.id}/chat`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: '쉽게 설명해 주세요' }] }),
        })
        expect(res.status).toBe(200)
        expect(await res.text()).toContain('event:')
      })

      it('understood로 답하면 같은 노드가 understood(◆), known이면 노드가 없어진다', async () => {
        const first = (await knowledgeAt()).node!
        const id = first.recommendation!.id
        expect(
          (await call('POST', `/recommendations/${id}/feedback`, { action: 'understood' })).status,
        ).toBe(204)
        const after = await knowledgeAt()
        expect(after.node).toMatchObject({ id: first.id, understanding: 'understood' })
        expect(named(after.root, '네트워크').hasRecommended).toBe(true)
      })

      it('검색에도 understanding이 온다 (◇)', async () => {
        const results = (await call('GET', `/graph/search?q=${encodeURIComponent('재실행')}`)).data
          .results as {
          name: string
          origin: string
          understanding?: string
          path: { name: string }[]
        }[]
        expect(results).toEqual([
          expect.objectContaining({
            name: '트랜잭션 재실행 조건',
            origin: 'generated',
            understanding: 'confused',
            path: [expect.objectContaining({ name: '네트워크' })],
          }),
        ])
      })

      it('known으로 답하면 지식 노드와 그 선이 없어진다', async () => {
        const first = (await knowledgeAt()).node!
        await call('POST', `/recommendations/${first.recommendation!.id}/feedback`, {
          action: 'known',
        })
        const after = await knowledgeAt()
        expect(after.node).toBeUndefined()
        expect(
          after.net.edges.some((e) => e.sourceId === first.id || e.targetId === first.id),
        ).toBe(false)
      })
    })

    it('키워드의 문서는 열 수 있는 노트다', async () => {
      const root = await level()
      const net = await level(named(root, '네트워크').id)
      const doc = net.keywords.find((k) => k.label === '재시도')!.documents[0]
      const note = await call('GET', `/notes/${doc.noteId}`)
      expect(note.status).toBe(200)
      expect(note.data.title).toBe(doc.title)
    })

    it('손님의 home도 저장소를 따른다: DB를 옮기면 경로가 바뀌고, 지우면 미분류 손님이 된다', async () => {
      const root = await level()
      const netId = named(root, '네트워크').id
      const db = named(root, 'DB')
      const algo = named(root, '알고리즘')
      const tx = async () => (await level(netId)).keywords.find((k) => k.label === '트랜잭션')!
      expect((await call('PUT', `/topics/${db.id}/parent`, { parentId: algo.id })).status).toBe(200)
      expect(await tx()).toMatchObject({
        external: true,
        topicId: db.id,
        homePath: [
          { id: algo.id, name: '알고리즘' },
          { id: db.id, name: 'DB' },
        ],
      })
      await call('PUT', `/topics/${db.id}/parent`, { parentId: null })
      expect((await call('DELETE', `/topics/${db.id}`)).status).toBeLessThan(300)
      expect(await tx()).toMatchObject({
        external: true,
        topicId: null,
        homePath: [{ id: 'none', name: '미분류' }],
      })
    })

    it('주제 계층은 저장소를 따른다: 만든·옮긴·지운 하위 주제가 다음 응답에 보인다 (FE #66)', async () => {
      const root = await level()
      const netId = named(root, '네트워크').id
      const dbId = named(root, 'DB').id

      // 사이드바에서 만든 하위 주제가 그 주제 안에 보인다 (키워드 없음)
      const created = await call('POST', '/topics', { name: '재전송', parentId: netId })
      expect(created.status).toBe(201)
      const net = await level(netId)
      expect(net.topics.map((t) => t.name)).toEqual(['전송 계층', '신뢰성', '재전송'])
      expect(named(net, '재전송')).toMatchObject({ keywordCount: 0, hasChildren: false })
      expect(named(await level(), '네트워크').childTopicCount).toBe(3)
      // 깊은 하위 주제도 경로를 따라 들어간다
      const deep = await call('POST', '/topics', { name: '빠른 재전송', parentId: created.data.id })
      expect((await level(created.data.id)).topics.map((t) => t.id)).toEqual([deep.data.id])
      const search = (await call('GET', '/graph/search?q=빠른')).data as {
        results: { id: string; path: { name: string }[] }[]
      }
      expect(search.results[0]).toMatchObject({ id: deep.data.id })
      expect(search.results[0].path.map((p) => p.name)).toEqual(['네트워크', '재전송'])

      // 옮기면 새 부모 안에 보이고, 키워드도 따라간다
      const reliability = named(net, '신뢰성')
      expect(
        (await call('PUT', `/topics/${reliability.id}/parent`, { parentId: dbId })).status,
      ).toBe(200)
      expect((await level(netId)).topics.map((t) => t.name)).not.toContain('신뢰성')
      const db = await level(dbId)
      expect(named(db, '신뢰성').keywordCount).toBe(2)

      // 지우면 그 주제의 키워드는 지울 때의 부모로 올라간다 (노트가 한 단계 위로 가는 것과 같다)
      expect((await call('DELETE', `/topics/${reliability.id}`)).status).toBe(204)
      expect((await call('GET', `/graph/topics/${reliability.id}`)).status).toBe(404)
      expect((await level(dbId)).keywords.map((k) => k.label)).toContain('지수 백오프')
      expect((await level(netId)).keywords.map((k) => k.label)).not.toContain('지수 백오프')
      // 최상위 주제를 지우면 키워드는 미분류로
      const algo = named(await level(), '알고리즘')
      expect((await call('DELETE', `/topics/${algo.id}`)).status).toBe(204)
      expect((await level('none')).keywords.map((k) => k.label)).toContain('BFS')
    })

    it('선은 양 끝이 그 단계에 있을 때만', async () => {
      const root = await level()
      const ids = new Set(root.topics.map((t) => t.id))
      expect(root.edges.length).toBeGreaterThan(0)
      expect(root.edges.every((e) => ids.has(e.sourceId) && ids.has(e.targetId))).toBe(true)
    })

    it('미분류 노트의 키워드: 최상위에 요약, /graph/topics/none에 키워드(topicId null)', async () => {
      const root = await level()
      expect(root.unassigned?.keywordCount).toBe(2)
      const none = await level('none')
      expect(none.topics).toEqual([])
      expect(none.unassigned).toBeNull()
      expect(none.keywords.map((k) => [k.label, k.topicId])).toEqual([
        ['캐시', null],
        ['TTL', null],
      ])
      const note = await call('GET', `/notes/${none.keywords[0].documents[0].noteId}`)
      expect(note.data).toMatchObject({ title: '캐시 메모', topicId: null })
    })

    it('없는 주제는 404, UUID도 none도 아니면 400', async () => {
      const missing = await call('GET', `/graph/topics/${randomUUID()}`)
      expect(missing.status).toBe(404)
      expect(errorCode(missing)).toBe('NOT_FOUND')
      const bad = await call('GET', '/graph/topics/nope')
      expect(bad.status).toBe(400)
      expect(errorCode(bad)).toBe('VALIDATION_FAILED')
    })

    it.each(['known', 'understood'])(
      'confused 뒤 %s로 답하면 키워드·주제·검색 표시가 사라진다',
      async (action) => {
        const a = (await call('POST', '/notes', { title: 'WAL A' })).data
        const b = (await call('POST', '/notes', { title: 'WAL B' })).data
        for (const n of [a, b])
          await call('PUT', `/notes/${n.id}`, {
            title: n.title,
            body: '**wal**을 먼저 기록한다.',
            version: 0,
          })
        const created = (await call('POST', `/notes/${a.id}/recommendation-jobs`)).data
        let cards: { id: string }[] = []
        for (let i = 0; i < 100; i++) {
          const job = (await call('GET', `/recommendation-jobs/${created.id}`)).data
          if (job.status === 'completed') {
            cards = job.recommendations
            break
          }
          await new Promise((r) => setTimeout(r, 10))
        }
        expect(cards).toHaveLength(1)
        // DB 주제의 hasConfused는 데모 추천(트랜잭션, W3-23c)으로 처음부터 true라 키워드와 검색만 본다
        const marked = async () => {
          const root = await level()
          const inside = await level(named(root, 'DB').id)
          const results = (await call('GET', '/graph/search?q=wal')).data.results
          return [inside.keywords.find((k) => k.label === 'WAL')?.confused, results[0].confused]
        }
        expect(await marked()).toEqual([false, false])
        expect(
          (await call('POST', `/recommendations/${cards[0].id}/feedback`, { action: 'confused' }))
            .status,
        ).toBe(204)
        expect(await marked()).toEqual([true, true])
        expect(
          (await call('POST', `/recommendations/${cards[0].id}/feedback`, { action })).status,
        ).toBe(204)
        expect(await marked()).toEqual([false, false])
      },
    )

    it('고정 데모 키워드도 실제 추천에 최종 답을 보내면 표시를 해제한다', async () => {
      const notes = []
      for (const title of ['TTL A', 'TTL B']) {
        const n = (await call('POST', '/notes', { title })).data
        await call('PUT', `/notes/${n.id}`, { title, body: '**TTL**을 정한다.', version: 0 })
        notes.push(n)
      }
      const created = (await call('POST', `/notes/${notes[0].id}/recommendation-jobs`)).data
      let cardId = ''
      for (let i = 0; i < 100; i++) {
        const job = (await call('GET', `/recommendation-jobs/${created.id}`)).data
        if (job.status === 'completed') {
          cardId = job.recommendations[0].id
          break
        }
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(cardId).not.toBe('')
      await call('POST', `/recommendations/${cardId}/feedback`, { action: 'confused' })
      expect((await level('none')).keywords.find((k) => k.label === 'TTL')?.confused).toBe(true)
      await call('POST', `/recommendations/${cardId}/feedback`, { action: 'known' })
      expect((await level('none')).keywords.find((k) => k.label === 'TTL')?.confused).toBe(false)
      expect((await level()).unassigned?.hasConfused).toBe(false)
    })

    it('근거를 지우면 이해 안 됨 표시가 사라지고, 되돌리면 같은 추천의 표시가 되살아난다', async () => {
      const notes = []
      const body = '**WAL**을 기록한다.'
      for (const title of ['복원 A', '복원 B']) {
        const n = (await call('POST', '/notes', { title })).data
        await call('PUT', `/notes/${n.id}`, { title, body, version: 0 })
        notes.push(n)
      }
      const created = (await call('POST', `/notes/${notes[0].id}/recommendation-jobs`)).data
      let cardId = ''
      for (let i = 0; i < 100; i++) {
        const job = (await call('GET', `/recommendation-jobs/${created.id}`)).data
        if (job.status === 'completed') {
          cardId = job.recommendations[0].id
          break
        }
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(cardId).not.toBe('')
      await call('POST', `/recommendations/${cardId}/feedback`, { action: 'confused' })
      await call('PUT', `/notes/${notes[0].id}`, { title: notes[0].title, body: '', version: 1 })
      expect((await call('GET', '/graph/search?q=WAL')).data.results[0].confused).toBe(false)
      const lost = await call('POST', `/recommendations/${cardId}/feedback`, { action: 'known' })
      expect(errorCode(lost)).toBe('RECOMMENDATION_STALE')
      await call('PUT', `/notes/${notes[0].id}`, { title: notes[0].title, body, version: 2 })
      expect((await call('GET', '/graph/search?q=WAL')).data.results[0].confused).toBe(true)
      expect(
        (await call('POST', `/recommendations/${cardId}/feedback`, { action: 'known' })).status,
      ).toBe(204)
    })

    it('같은 키워드의 다른 confused 추천은 유지하고 근거 노트가 삭제되면 해제한다', async () => {
      const notes = []
      for (const title of ['WAL A', 'WAL B', 'WAL C']) {
        const n = (await call('POST', '/notes', { title })).data
        await call('PUT', `/notes/${n.id}`, { title, body: '**WAL**을 기록한다.', version: 0 })
        notes.push(n)
      }
      const created = (await call('POST', `/notes/${notes[0].id}/recommendation-jobs`)).data
      let cards: { id: string; evidenceB: { noteId: string } }[] = []
      for (let i = 0; i < 100; i++) {
        const job = (await call('GET', `/recommendation-jobs/${created.id}`)).data
        if (job.status === 'completed') {
          cards = job.recommendations
          break
        }
        await new Promise((r) => setTimeout(r, 10))
      }
      expect(cards).toHaveLength(2)
      for (const card of cards)
        await call('POST', `/recommendations/${card.id}/feedback`, { action: 'confused' })
      await call('POST', `/recommendations/${cards[0].id}/feedback`, { action: 'known' })
      const confused = async () =>
        (await call('GET', '/graph/search?q=WAL')).data.results[0].confused
      expect(await confused()).toBe(true)
      await call('DELETE', `/notes/${cards[1].evidenceB.noteId}`)
      expect(await confused()).toBe(false)
    })

    it('"이해 안 됨": 키워드 confused, 주제·미분류 hasConfused는 하위까지 본다. 주제 안 단계의 unassigned는 null', async () => {
      const root = await level()
      expect(named(root, '네트워크').hasConfused).toBe(true)
      // 데모 추천(재시도 + 트랜잭션, "이해가 안 됨", W3-23c)의 경로 키워드 트랜잭션이 DB에 있다
      expect(named(root, 'DB').hasConfused).toBe(true)
      expect(named(root, '알고리즘').hasConfused).toBe(false)
      expect(root.unassigned?.hasConfused).toBe(true)
      const net = await level(named(root, '네트워크').id)
      expect(net.unassigned).toBeNull()
      expect(named(net, '전송 계층').hasConfused).toBe(true)
      expect(named(net, '신뢰성').hasConfused).toBe(false)
      expect(
        net.keywords
          .filter((k) => k.confused)
          .map((k) => k.label)
          .sort(),
      ).toEqual(['재시도', '트랜잭션'])
      const transport = await level(named(net, '전송 계층').id)
      expect(transport.keywords.map((k) => [k.label, k.confused])).toEqual([
        ['TCP', false],
        ['3-way 핸드셰이크', true],
      ])
      const none = await level('none')
      expect(none.keywords.map((k) => [k.label, k.confused])).toEqual([
        ['캐시', false],
        ['TTL', true],
      ])
    })
  })
})

describe('Galaxy 검색 (계약 GraphSearch · BE #144, --galaxy-demo)', () => {
  type Result = {
    kind: 'topic' | 'keyword'
    id: string
    name: string
    origin: string
    confused: boolean
    path: { id: string; name: string }[]
  }
  const search = async (q: string) => {
    const r = await call('GET', `/graph/search?q=${encodeURIComponent(q)}`)
    expect(r.status).toBe(200)
    return (r.data as { results: Result[] }).results
  }
  const pathNames = (r: Result) => r.path.map((s) => s.name).join(' › ')

  it('플래그가 없으면 경로가 없다 (404)', async () => {
    const r = await call('GET', '/graph/search?q=a')
    expect(r.status).toBe(404)
    expect(errorCode(r)).toBe('NOT_FOUND')
  })

  describe('데모 데이터', () => {
    beforeEach(async () => {
      await stop()
      await start({ galaxyDemo: true })
    })

    it('같은 이름이 두 경로에 있으면 결과도 둘', async () => {
      const results = await search('타임아웃')
      expect(results.map((r) => [r.kind, pathNames(r)])).toEqual([
        ['keyword', '네트워크'],
        ['keyword', 'DB › 동시성'],
      ])
      expect(new Set(results.map((r) => r.id)).size).toBe(2)
    })

    it('2단계 이상 깊은 키워드도 최상위부터의 전체 경로, ◆(generated) 구분', async () => {
      const [pacing] = await search('페이싱')
      expect(pacing).toMatchObject({ kind: 'keyword', origin: 'generated' })
      expect(pathNames(pacing)).toBe('네트워크 › 전송 계층 › 혼잡 제어')
      // 경로의 주제 id로 그 단계를 받으면 그 키워드가 있다
      const level = await call('GET', `/graph/topics/${pacing.path[2].id}`)
      expect((level.data as { keywords: { id: string }[] }).keywords.map((k) => k.id)).toContain(
        pacing.id,
      )
    })

    it('미분류 키워드는 none 주제 아래, 주제 결과는 자기 자신을 빼고 주제가 먼저', async () => {
      const [cache] = await search('캐시')
      expect(cache.path).toEqual([{ id: 'none', name: '미분류' }])
      const results = await search('계층')
      expect(results[0]).toMatchObject({ kind: 'topic', name: '전송 계층' })
      expect(pathNames(results[0])).toBe('네트워크')
      const [top] = await search('네트워크')
      expect(top).toMatchObject({ kind: 'topic', path: [] })
    })

    it('대소문자 무시, 빈 q·범위 밖 limit은 400', async () => {
      expect((await search('tcp')).map((r) => r.name)).toContain('TCP')
      const r = await call('GET', '/graph/search?q=%20')
      expect(r.status).toBe(400)
      expect(errorCode(r)).toBe('VALIDATION_FAILED')
      for (const limit of ['0', '51', 'x']) {
        const bad = await call('GET', `/graph/search?q=a&limit=${limit}`)
        expect(bad.status).toBe(400)
        expect(errorCode(bad)).toBe('VALIDATION_FAILED')
      }
    })

    it('같은 종류 안에서는 정확히 일치, 앞부분 일치, 이름 순', async () => {
      const ranked = await search('t')
      const keywords = ranked.filter((r) => r.kind === 'keyword').map((r) => r.name)
      // 'TCP'·'TTL'(앞부분 일치)이 'RTT'(가운데 일치)보다 먼저, 앞부분 일치끼리는 이름 순
      expect(keywords.indexOf('TCP')).toBeLessThan(keywords.indexOf('RTT'))
      expect(keywords.indexOf('TTL')).toBeLessThan(keywords.indexOf('RTT'))
      expect(keywords.indexOf('TCP')).toBeLessThan(keywords.indexOf('TTL'))
    })

    it('confused: 키워드는 TopicGraph와 같고, 주제는 항상 false', async () => {
      const [handshake] = await search('핸드셰이크')
      expect(handshake).toMatchObject({ kind: 'keyword', confused: true })
      const [ttl] = await search('ttl')
      expect(ttl).toMatchObject({ kind: 'keyword', confused: true })
      expect((await search('타임아웃')).every((r) => r.confused === false)).toBe(true)
      const [transport] = await search('전송 계층')
      expect(transport).toMatchObject({ kind: 'topic', confused: false })
    })
  })
})

describe('MCP 연결 동의 (계약 반영 전 가정, BE #163)', () => {
  it('요청을 보여 주고, 허용하면 돌아갈 주소를 주며 같은 요청은 다시 쓸 수 없다', async () => {
    const id = `req-${randomUUID()}`
    const shown = await call('GET', `/oauth/requests/${id}`)
    expect(shown.status).toBe(200)
    expect(shown.data).toMatchObject({
      clientName: 'Claude',
      redirectHost: 'claude.ai',
      localClient: false,
      scopes: ['capstone:read', 'capstone:write'],
    })
    const decided = await call('POST', `/oauth/requests/${id}/decision`, {
      approve: true,
      allowWrite: false,
    })
    expect(decided.data).toEqual({ redirectUrl: '/?mockOAuth=approved&write=false' })
    expect(errorCode(await call('GET', `/oauth/requests/${id}`))).toBe('NOT_FOUND')
  })

  it('만료된 요청은 404, 읽기 전용·루프백 요청, 로그인 필요', async () => {
    expect(errorCode(await call('GET', '/oauth/requests/expired-1'))).toBe('NOT_FOUND')
    expect((await call('GET', `/oauth/requests/readonly-${randomUUID()}`)).data.scopes).toEqual([
      'capstone:read',
    ])
    expect((await call('GET', `/oauth/requests/local-${randomUUID()}`)).data).toMatchObject({
      clientName: 'Claude Code',
      localClient: true,
    })
    expect((await call('GET', '/oauth/requests/x', undefined, false)).status).toBe(401)
    const denied = await call('POST', `/oauth/requests/deny-${randomUUID()}/decision`, {
      approve: false,
      allowWrite: true,
    })
    expect(denied.data).toEqual({ redirectUrl: '/?mockOAuth=denied' })
  })
})
