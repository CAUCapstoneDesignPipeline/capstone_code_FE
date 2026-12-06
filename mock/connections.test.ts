import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { readZip } from './fakeZip.mjs'
import { createMockServer } from './server.mjs'

// 연결한 노트 (docs #63 제안): 플래그 connections_home·folder_link, 분석 진행 현황·일괄 접수, 예시 노트, 폴더 연결과 동기화,
// 읽기 전용, 내보내기, 탈퇴. 변환(--conversion)은 conversion.test.ts에 있다.

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''

async function start(options: Parameters<typeof createMockServer>[0] = {}) {
  server = createMockServer({
    ...options,
    analysis: { debounceMs: 10_000, runMs: 15, ...options.analysis },
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await login()
}

async function login() {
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

async function call<T = any>(method: string, path: string, body?: unknown, auth = true) {
  const headers: Record<string, string> = {}
  if (auth) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return {
    status: res.status,
    headers: res.headers,
    data: (text ? JSON.parse(text) : undefined) as T,
  }
}

const code = (r: { data: any }) => r.data?.error?.code

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

type Progress = {
  noteCount: number
  analyzedCount: number
  runningCount: number
  waitingCount: number
  failedCount: number
  excludedCount: number
}

async function untilIdle(): Promise<Progress> {
  for (let i = 0; i < 300; i++) {
    const p = (await call<Progress>('GET', '/analysis/progress')).data
    if (p.runningCount + p.waitingCount === 0) return p
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('분석이 끝나지 않았다')
}

/** 예시 노트를 넣고 노트 목록을 돌려준다 (넣기는 분석 작업을 만들지 않아 일괄 접수를 시험하기 좋다) */
async function examples() {
  await call('POST', '/example-notes')
  return (await call('GET', '/notes')).data.notes as {
    id: string
    title: string
    topicId: string
  }[]
}

const NEW_FLAGS = ['connectionsHomeEnabled', 'folderLinkEnabled', 'conversionEnabled']

describe('옵션이 없는 기본 서버', () => {
  it('새 필드와 만드는 경로가 모두 없다 (기존 응답 그대로)', async () => {
    await start()
    const features = (await call('GET', '/features')).data
    for (const key of NEW_FLAGS) expect(features).not.toHaveProperty(key)

    for (const [method, path, body] of [
      ['GET', '/analysis/progress'],
      ['POST', '/analysis/batch', {}],
      ['POST', '/example-notes'],
      ['POST', '/note-links', { kind: 'folder', name: '노트' }],
      ['POST', '/source-files'],
      ['POST', '/conversions', {}],
    ] as const) {
      const r = await call(method, path, body)
      expect([path, r.status, code(r)]).toEqual([path, 404, 'NOT_FOUND'])
    }

    // 추천 목록에는 noteCardLimit·checkRank가 없다
    expect((await call('GET', '/recommendations')).data).toEqual({ recommendations: [] })
  })

  it('직접 쓴 노트의 응답에는 새 필드가 하나도 없고 topicId는 null로 온다', async () => {
    await start()
    const created = (await call('POST', '/notes', { title: '메모', body: '본문' })).data
    const keys = ['id', 'topicId', 'title', 'body', 'version', 'createdAt', 'updatedAt']
    expect(Object.keys(created).sort()).toEqual([...keys].sort())
    expect(created.topicId).toBeNull()
    const listed = (await call('GET', '/notes')).data.notes[0]
    expect(Object.keys(listed).sort()).toEqual(
      ['id', 'topicId', 'title', 'snippet', 'version', 'updatedAt'].sort(),
    )
    const put = await call('PUT', `/notes/${created.id}`, {
      title: '메모',
      body: '고침',
      version: 0,
    })
    expect(Object.keys(put.data).sort()).toEqual([...keys].sort())
  })

  it('치우는 요청은 플래그 없이 열려 있다: 연결 목록은 비어 있고 예시 지우기는 204', async () => {
    await start()
    expect((await call('GET', '/note-links')).data).toEqual({ links: [] })
    expect((await call('DELETE', '/example-notes')).status).toBe(204)
  })

  it('개발자 플래그 목록에도 새 플래그가 없다', async () => {
    await start({ analogy: true })
    const keys = (await call('GET', '/developer/features')).data.features.map(
      (f: { key: string }) => f.key,
    )
    expect(keys).toEqual(['analogy'])
  })
})

describe('플래그', () => {
  it('connections_home만 켜면 그 필드만 오고, PUT으로 끄면 사라지고 새 요청은 404다', async () => {
    await start({ connectionsHome: true })
    expect((await call('GET', '/features')).data).toMatchObject({ connectionsHomeEnabled: true })
    expect((await call('GET', '/features')).data).not.toHaveProperty('folderLinkEnabled')
    expect((await call('GET', '/developer/features')).data.features).toMatchObject([
      { key: 'connections_home', enabled: true, audience: 'developers' },
    ])

    const off = await call('PUT', '/developer/features/connections_home', { enabled: false })
    expect(off.data).toMatchObject({ enabled: false, audience: 'developers' })
    expect((await call('GET', '/features')).data).not.toHaveProperty('connectionsHomeEnabled')
    expect((await call('POST', '/example-notes')).status).toBe(404)
    // 두 플래그가 모두 꺼지면 본문이 틀려도 404다
    expect((await call('POST', '/analysis/batch', { noteIds: 'x' })).status).toBe(404)
    expect((await call('GET', '/analysis/progress')).status).toBe(404)
    // 치우는 요청은 그대로 열려 있다
    expect((await call('DELETE', '/example-notes')).status).toBe(204)
  })

  it('folder_link는 따로 켜고, 둘 가운데 하나만 켜도 진행 현황과 일괄 접수는 열린다', async () => {
    await start({ folderLink: true })
    const features = (await call('GET', '/features')).data
    expect(features).toMatchObject({ folderLinkEnabled: true })
    expect(features).not.toHaveProperty('connectionsHomeEnabled')
    expect((await call('GET', '/analysis/progress')).status).toBe(200)
    expect((await call('POST', '/analysis/batch')).status).toBe(202)
    // 예시 노트 넣기는 connections_home이 필요하다
    expect((await call('POST', '/example-notes')).status).toBe(404)
  })

  it('audience를 받고, 끄면 developers로 돌아간다', async () => {
    await start({ connectionsHome: true, folderLink: true })
    const all = await call('PUT', '/developer/features/folder_link', {
      enabled: true,
      audience: 'all',
    })
    expect(all.data).toMatchObject({ key: 'folder_link', enabled: true, audience: 'all' })
    const off = await call('PUT', '/developer/features/folder_link', {
      enabled: false,
      audience: 'all',
    })
    expect(off.data).toMatchObject({ enabled: false, audience: 'developers' })
    expect(
      (await call('PUT', '/developer/features/connections_home', { enabled: true, audience: 'x' }))
        .status,
    ).toBe(400)
  })
})

describe('예시 노트', () => {
  it('넣으면 과목마다 최상위 주제가 생기고 example 표시가 붙는다. 다시 넣으면 200이다', async () => {
    await start({ connectionsHome: true })
    const first = await call('POST', '/example-notes')
    expect(first.status).toBe(201)
    expect(first.data.noteCount).toBeGreaterThanOrEqual(2)
    const topics = (await call('GET', '/topics')).data.topics
    expect(topics.length).toBeGreaterThanOrEqual(2)
    const notes = (await call('GET', '/notes')).data.notes
    expect(notes).toHaveLength(first.data.noteCount)
    expect(notes.every((n: { example?: boolean }) => n.example === true)).toBe(true)

    const again = await call('POST', '/example-notes')
    expect(again.status).toBe(200)
    expect(again.data).toEqual(first.data)
  })

  it('넣기는 분석 작업을 만들지 않는다', async () => {
    await start({ connectionsHome: true })
    await call('POST', '/example-notes')
    const p = (await call('GET', '/analysis/progress')).data
    expect(p).toMatchObject({ analyzedCount: 0, runningCount: 0, waitingCount: 0 })
    const id = (await call('GET', '/notes')).data.notes[0].id
    expect((await call('GET', `/notes/${id}/analysis`)).data.job).toBeNull()
  })

  it('고쳐도 example이 남고, 지우면 모두 사라진다. 사용자가 노트를 더한 주제는 남는다', async () => {
    await start({ connectionsHome: true })
    await call('POST', '/example-notes')
    const [first] = (await call('GET', '/notes')).data.notes
    const edited = await call('PUT', `/notes/${first.id}`, {
      title: first.title,
      body: '내가 고친 글',
      version: first.version,
    })
    expect(edited.data.example).toBe(true)

    const topics = (await call('GET', '/topics')).data.topics
    const kept = topics.find((t: { id: string }) => t.id === first.topicId)
    await call('POST', '/notes', { title: '내 노트', topicId: kept.id })

    expect((await call('DELETE', '/example-notes')).status).toBe(204)
    const rest = (await call('GET', '/notes')).data.notes
    expect(rest.map((n: { title: string }) => n.title)).toEqual(['내 노트'])
    // 노트가 남은 주제만 남고 빈 주제는 함께 지워졌다
    expect((await call('GET', '/topics')).data.topics.map((t: { id: string }) => t.id)).toEqual([
      kept.id,
    ])
    expect((await call('DELETE', '/example-notes')).status).toBe(204)
  })

  it('묶음의 노트가 모두 같은 제목과 겹쳐 하나도 넣지 못하면 200이고 noteCount는 0이다', async () => {
    await start({ connectionsHome: true })
    const { EXAMPLE_NOTE_SETS } = await import('./fakeExampleNotes.mjs')
    for (const set of EXAMPLE_NOTE_SETS) {
      const topic = (await call('POST', '/topics', { name: set.topic })).data
      for (const note of set.notes)
        await call('POST', '/notes', { title: note.title, topicId: topic.id, body: '내 글' })
    }
    const res = await call('POST', '/example-notes')
    expect([res.status, res.data]).toEqual([200, { noteCount: 0 }])
  })

  it('이미 있는 같은 이름의 주제를 쓰고 같은 제목의 노트는 덮어쓰지 않는다', async () => {
    await start({ connectionsHome: true })
    const topic = (await call('POST', '/topics', { name: '운영체제' })).data
    await call('POST', '/notes', { title: '교착 상태', topicId: topic.id, body: '내 글' })
    await call('POST', '/example-notes')
    const mine = (await call('GET', `/notes?topicId=${topic.id}`)).data.notes
    expect(mine.find((n: { title: string }) => n.title === '교착 상태').example).toBeUndefined()
    // 예시를 지워도 원래 있던 주제와 노트는 남는다
    await call('DELETE', '/example-notes')
    expect((await call('GET', '/topics')).data.topics.map((t: { id: string }) => t.id)).toEqual([
      topic.id,
    ])
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)
  })
})

describe('분석 진행 현황과 일괄 접수', () => {
  it('접수하면 대기 → 분석되고, 다시 보내면 accepted가 0이다', async () => {
    await start({ connectionsHome: true })
    const { noteCount } = (await call('POST', '/example-notes')).data
    const batch = await call('POST', '/analysis/batch')
    expect(batch.status).toBe(202)
    expect(batch.data.accepted).toBe(noteCount)
    expect(batch.data.progress).toMatchObject({ noteCount })
    expect(batch.data.progress.waitingCount + batch.data.progress.runningCount).toBe(noteCount)

    const done = await untilIdle()
    expect(done).toEqual({
      noteCount,
      analyzedCount: noteCount,
      runningCount: 0,
      waitingCount: 0,
      failedCount: 0,
      excludedCount: 0,
    })
    const again = await call('POST', '/analysis/batch')
    expect(again.status).toBe(202)
    expect(again.data.accepted).toBe(0)
  })

  it('응답은 no-store이고, 빈 본문과 50,000자 초과는 excluded로 센다', async () => {
    await start({ connectionsHome: true })
    await call('POST', '/notes', { title: '빈 노트', body: '  \n' })
    await call('POST', '/notes', { title: '긴 노트', body: '가'.repeat(50_001) })
    // 예시 노트 수 (앞에서 만든 두 노트는 뺀다)
    const count = (await examples()).length - 2
    const res = await call<Progress>('GET', '/analysis/progress')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.data).toMatchObject({ noteCount: count + 2, excludedCount: 2 })
    // 분석 대상이 아닌 노트는 접수에서 넘어간다 (오류가 아니다)
    const batch = await call('POST', '/analysis/batch')
    expect(batch.data.accepted).toBe(count)
  })

  it('대기 상한에 닿으면 일부만 받고 나머지는 accepted에 세지 않는다. 앞의 작업이 끝나면 다시 대상이다', async () => {
    await start({ connectionsHome: true, batchMaxWaiting: 2 })
    const notes = await examples()
    expect(notes.length).toBeGreaterThan(2)
    const batch = await call('POST', '/analysis/batch')
    expect([batch.status, batch.data.accepted]).toEqual([202, 2])
    expect(batch.data.progress.waitingCount + batch.data.progress.runningCount).toBe(2)
    await untilIdle()
    const again = await call('POST', '/analysis/batch')
    expect(again.data.accepted).toBe(Math.min(2, notes.length - 2))
  })

  it('noteIds를 주면 그 노트만 접수한다. 형식이 틀리면 400, 남의 노트가 섞이면 404', async () => {
    await start({ connectionsHome: true })
    const [a, b] = await examples()
    const one = await call('POST', '/analysis/batch', { noteIds: [a.id] })
    expect(one.data.accepted).toBe(1)
    await untilIdle()
    expect((await call('GET', `/notes/${b.id}/analysis`)).data.job).toBeNull()

    for (const noteIds of [[], 'x', [a.id, a.id], ['abc'], Array(501).fill(a.id)]) {
      const r = await call('POST', '/analysis/batch', { noteIds })
      expect([noteIds, r.status, code(r)]).toEqual([noteIds, 400, 'VALIDATION_FAILED'])
    }
    const foreign = '11111111-1111-4111-8111-111111111111'
    expect((await call('POST', '/analysis/batch', { noteIds: [b.id, foreign] })).status).toBe(404)
    // 거절한 요청은 아무것도 접수하지 않았다
    expect((await call('GET', '/analysis/progress')).data.waitingCount).toBe(0)
  })

  it('AI가 꺼져 있으면 접수는 503이고 진행 현황은 저장된 값으로 답한다', async () => {
    await start({ connectionsHome: true, analysis: { off: true } })
    await call('POST', '/notes', { title: 'a', body: '**가**' })
    const batch = await call('POST', '/analysis/batch')
    expect([batch.status, code(batch)]).toEqual([503, 'AI_UNAVAILABLE'])
    expect((await call('GET', '/analysis/progress')).data).toMatchObject({
      noteCount: 1,
      waitingCount: 0,
    })
  })

  it('분석이 실패하면 failedCount로 세고, 다시 접수하면 대상이 된다', async () => {
    await start({ connectionsHome: true, analysis: { fail: true } })
    const count = (await examples()).length
    await call('POST', '/analysis/batch')
    expect((await untilIdle()).failedCount).toBe(count)
    expect((await call('POST', '/analysis/batch')).data.accepted).toBe(count)
  })

  it('한 번에 하나씩 분석하고, 다른 과목에 분석된 노트가 있는 노트부터 고른다', async () => {
    await start({ connectionsHome: true })
    await call('POST', '/example-notes')
    const notes = (await call('GET', '/notes')).data.notes as {
      id: string
      title: string
      topicId: string
    }[]
    const topics = (await call('GET', '/topics')).data.topics as { id: string; name: string }[]
    const nameOf = (topicId: string) => topics.find((t) => t.id === topicId)?.name
    const os = notes.filter((n) => nameOf(n.topicId) === '운영체제')
    // 운영체제 노트 하나만 먼저 분석해 두면, 나머지 접수에서는 네트워크 노트가 먼저다 (다른 과목에 분석된 노트가 있다)
    await call('POST', '/analysis/batch', { noteIds: [os[0]!.id] })
    await untilIdle()
    await call('POST', '/analysis/batch')
    await untilIdle()
    const order = server!.batchOrder()
    expect(order[0]).toBe(os[0]!.id)
    const rest = order.slice(1)
    expect(rest).toHaveLength(notes.length - 1)
    expect(nameOf(notes.find((n) => n.id === rest[0])!.topicId)).toBe('네트워크')
  })

  it('기다리는 노트를 직접 요청하면 대기열에서 빠져 단건으로 분석한다', async () => {
    await start({ connectionsHome: true, analysis: { runMs: 80 } })
    const ids = (await examples()).map((n) => n.id)
    await call('POST', '/analysis/batch')
    // 첫 노트는 이미 분석 중이다. 그 밖에서 하나를 직접 요청한다
    const [running] = server!.batchOrder()
    const target = ids.find((id) => id !== running)!
    await call('POST', `/notes/${target}/analysis`)
    await untilIdle()
    expect(server!.batchOrder()).not.toContain(target)
    expect((await call('GET', '/analysis/progress')).data.analyzedCount).toBe(ids.length)
  })
})

describe('폴더 연결과 동기화', () => {
  const file = (path: string, body?: string, extra: Record<string, unknown> = {}) => ({
    path,
    modifiedAt: '2026-11-20T08:14:00Z',
    sha256: sha(body ?? path),
    ...(body === undefined ? {} : { body }),
    ...extra,
  })

  async function startSync(syncLimits?: Record<string, number>) {
    await start({ folderLink: true, syncLimits })
    const link = (await call('POST', '/note-links', { kind: 'folder', name: ' 강의 노트 ' })).data
    const sync = (await call('POST', `/note-links/${link.id}/syncs`)).data
    return { link, sync }
  }
  const files = (linkId: string, syncId: string, list: unknown[]) =>
    call('POST', `/note-links/${linkId}/syncs/${syncId}/files`, { files: list })
  const finish = (linkId: string, syncId: string) =>
    call('POST', `/note-links/${linkId}/syncs/${syncId}/finish`)

  it('연결을 만들면 처음에는 노트 0개이고 lastSyncedAt이 null이다', async () => {
    const { link, sync } = await startSync()
    expect(link).toMatchObject({
      kind: 'folder',
      name: '강의 노트',
      noteCount: 0,
      missingCount: 0,
      lastSyncedAt: null,
    })
    expect(sync).toMatchObject({
      linkId: link.id,
      limits: {
        maxFilesPerRequest: 200,
        maxRequestBytes: 4_194_304,
        maxNotes: 5000,
        maxBodyChars: 1_000_000,
        maxAnalyzableChars: 50_000,
        maxFolderDepth: 10,
        maxNewTopicsPerRequest: 200,
        maxTopics: 2000,
      },
    })
    expect((await call('GET', '/note-links')).data.links).toEqual([link])
  })

  it('연결 입력 검사와 열한 번째 연결 409', async () => {
    await start({ folderLink: true })
    for (const body of [
      {},
      { kind: 'x', name: 'a' },
      { kind: 'folder', name: '  ' },
      { kind: 'folder', name: 'a'.repeat(101) },
    ])
      expect((await call('POST', '/note-links', body)).status).toBe(400)
    for (let i = 0; i < 10; i++)
      expect(
        (await call('POST', '/note-links', { kind: 'folder', name: `폴더 ${i}` })).status,
      ).toBe(201)
    const over = await call('POST', '/note-links', { kind: 'folder', name: '열한 번째' })
    expect([over.status, code(over)]).toEqual([409, 'NOTE_LINK_LIMIT_EXCEEDED'])
  })

  it('본문 없이 목록만 보내면 needs_body, 본문을 넣어 다시 보내면 created다. 폴더가 주제가 된다', async () => {
    const { link, sync } = await startSync()
    const list = [
      file('운영체제/3주차/프로세스.md', '# 프로세스\n본문'),
      file('운영체제/요약.txt', '요약'),
      file('루트 메모.markdown', '미분류 메모'),
    ]
    const first = await files(
      link.id,
      sync.id,
      list.map(({ body: _b, ...rest }) => rest),
    )
    expect(first.data.results.map((r: { status: string }) => r.status)).toEqual([
      'needs_body',
      'needs_body',
      'needs_body',
    ])
    expect((await call('GET', '/notes')).data.notes).toEqual([])

    const second = await files(link.id, sync.id, list)
    expect(
      second.data.results.map((r: { path: string; status: string }) => [r.path, r.status]),
    ).toEqual([
      ['운영체제/3주차/프로세스.md', 'created'],
      ['운영체제/요약.txt', 'created'],
      ['루트 메모.markdown', 'created'],
    ])

    const topics = (await call('GET', '/topics')).data.topics
    const os = topics.find((t: { name: string }) => t.name === '운영체제')
    const week = topics.find((t: { name: string }) => t.name === '3주차')
    expect(os.parentId).toBeNull()
    expect(week.parentId).toBe(os.id)
    const notes = (await call('GET', '/notes')).data.notes
    const byTitle = Object.fromEntries(notes.map((n: { title: string }) => [n.title, n]))
    expect(byTitle['프로세스'].topicId).toBe(week.id)
    expect(byTitle['요약'].topicId).toBe(os.id)
    expect(byTitle['루트 메모'].topicId).toBeNull()
    expect(byTitle['프로세스']).toMatchObject({
      source: 'folder',
      linkId: link.id,
      externalPath: '운영체제/3주차/프로세스.md',
      readOnly: true,
    })
    // 동기화는 분석 작업을 만들지 않는다
    expect((await call('GET', `/notes/${byTitle['프로세스'].id}/analysis`)).data.job).toBeNull()

    const done = await finish(link.id, sync.id)
    expect(done.data).toMatchObject({ noteCount: 3, missingCount: 0 })
    expect(typeof done.data.lastSyncedAt).toBe('string')
  })

  it('같은 해시는 unchanged, 바뀌면 body 없이는 needs_body, 본문을 넣으면 updated(version +1)다', async () => {
    const { link, sync } = await startSync()
    await files(link.id, sync.id, [file('a.md', '처음')])
    await finish(link.id, sync.id)

    const second = (await call('POST', `/note-links/${link.id}/syncs`)).data
    const same = await files(link.id, second.id, [
      { path: 'a.md', modifiedAt: '2026-11-20T08:14:00Z', sha256: sha('처음') },
    ])
    expect(same.data.results[0]).toMatchObject({ status: 'unchanged' })
    const changed = { path: 'a.md', modifiedAt: '2026-12-01T00:00:00Z', sha256: sha('바뀜') }
    expect((await files(link.id, second.id, [changed])).data.results[0].status).toBe('needs_body')
    const updated = await files(link.id, second.id, [{ ...changed, body: '바뀜' }])
    expect(updated.data.results[0]).toMatchObject({ status: 'updated' })
    const note = (await call('GET', `/notes/${updated.data.results[0].noteId}`)).data
    expect(note).toMatchObject({
      body: '바뀜',
      version: 1,
      externalModifiedAt: '2026-12-01T00:00:00Z',
    })
    // 목록에는 externalModifiedAt이 없다
    expect((await call('GET', '/notes')).data.notes[0]).not.toHaveProperty('externalModifiedAt')
  })

  it('건너뛴 파일은 이유를 주고, 같은 제목은 번호를 붙인다', async () => {
    const { link, sync } = await startSync()
    await call('POST', '/notes', { title: '개요', body: '내 노트' })
    const res = await files(link.id, sync.id, [
      file('개요.md', '연결 노트'),
      file('개요.txt', '확장자만 다른 파일'),
      file('사진.png', 'x'),
      file('.obsidian/설정.md', 'x'),
      file(`${'가'.repeat(51)}/a.md`, 'x'),
      file('큰 파일.md', '가'.repeat(1_000_001)),
    ])
    expect(
      res.data.results.map((r: { status: string; reason?: string }) => [r.status, r.reason]),
    ).toEqual([
      ['created', undefined],
      ['created', undefined],
      ['skipped', 'unsupported_type'],
      ['skipped', 'hidden'],
      ['skipped', 'invalid_name'],
      ['skipped', 'too_large'],
    ])
    const titles = (await call('GET', '/notes')).data.notes
      .map((n: { title: string }) => n.title)
      .sort()
    expect(titles).toEqual(['개요', '개요 (1)', '개요 (2)'])
  })

  it('50,000자를 넘는 본문은 들어오되 tooLongToAnalyze이고 excluded로 센다', async () => {
    const { link, sync } = await startSync()
    const res = await files(link.id, sync.id, [file('긴.md', '가'.repeat(50_001))])
    expect(res.data.results[0]).toMatchObject({ status: 'created', tooLongToAnalyze: true })
    expect((await call('POST', '/analysis/batch')).data.progress).toMatchObject({
      noteCount: 1,
      excludedCount: 1,
    })
  })

  it('경로 형식이 틀리면 요청 전체를 400으로 거절하고 아무것도 반영하지 않는다', async () => {
    const { link, sync } = await startSync()
    const bad = [
      '/a.md',
      'a.md/',
      'a//b.md',
      './a.md',
      'a/../b.md',
      'a\\b.md',
      'a\u0001.md',
      'a\u0085.md',
      'a\u2028.md',
      'a\u200b.md',
      'a\u202e.md',
      'a\ud800.md',
      'a/'.repeat(600) + 'b.md',
      `${'가'.repeat(256)}.md`,
      '',
    ]
    for (const path of bad) {
      const r = await files(link.id, sync.id, [file('ok.md', '정상'), file(path, 'x')])
      expect([path.length, r.status, code(r)]).toEqual([path.length, 400, 'VALIDATION_FAILED'])
      expect(r.data.error.details.fields[0].field).toBe('files[1].path')
    }
    const dup = await files(link.id, sync.id, [file('a.md', 'x'), file('a.md', 'x')])
    expect(dup.status).toBe(400)
    // 이모지 조합에 쓰는 U+200C·U+200D는 받는다
    const zwj = await files(link.id, sync.id, [file('a\u200d.md', 'x')])
    expect(zwj.status).toBe(200)
  })

  it('폴더가 maxFolderDepth단계를 넘는 경로는 400 too_deep이고 아무것도 반영하지 않는다', async () => {
    const { link, sync } = await startSync({ maxFolderDepth: 2 })
    const ok = await files(link.id, sync.id, [file('a/b/c.md')])
    expect(ok.status).toBe(200)
    const deep = await files(link.id, sync.id, [file('ok.md', '정상'), file('a/b/c/d.md', 'x')])
    expect([deep.status, code(deep)]).toEqual([400, 'VALIDATION_FAILED'])
    expect(deep.data.error.details.fields[0]).toEqual({
      field: 'files[1].path',
      reason: 'too_deep',
    })
    expect((await call('GET', '/notes')).data.notes).toEqual([])
  })

  it('본문에 U+0000이나 짝 없는 서로게이트가 있으면 그 파일만 unsupported_type으로 넘긴다', async () => {
    const { link, sync } = await startSync()
    const r = await files(link.id, sync.id, [
      file('utf16.txt', 'a\u0000b\u0000'),
      file('반쪽.md', 'x\udc00y'),
      file('정상.md', '정상'),
    ])
    expect(r.status).toBe(200)
    expect(
      r.data.results.map((x: { status: string; reason?: string }) => x.reason ?? x.status),
    ).toEqual(['unsupported_type', 'unsupported_type', 'created'])
  })

  it('파일 수·크기·노트 수가 한도를 넘으면 413이고 반영하지 않는다', async () => {
    const { link, sync } = await startSync({
      maxFilesPerRequest: 2,
      maxRequestBytes: 400,
      maxNotes: 2,
    })
    const many = await files(link.id, sync.id, [
      file('1.md', 'a'),
      file('2.md', 'b'),
      file('3.md', 'c'),
    ])
    expect([many.status, code(many)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
    const big = await files(link.id, sync.id, [file('1.md', '가'.repeat(500))])
    expect(big.status).toBe(413)
    await files(link.id, sync.id, [file('1.md', 'a'), file('2.md', 'b')])
    const over = await files(link.id, sync.id, [file('3.md', 'c')])
    expect(over.status).toBe(413)
    expect((await call('GET', '/notes')).data.notes).toHaveLength(2)
  })

  it('한 요청의 새 주제 수와 계정의 주제 수가 한도를 넘으면 413이고 반영하지 않는다', async () => {
    const { link, sync } = await startSync({ maxNewTopicsPerRequest: 2, maxTopics: 4 })
    // 가/나/다 세 폴더가 새 주제가 된다
    const three = await files(link.id, sync.id, [file('가/나/다/x.md', 'x')])
    expect([three.status, code(three)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
    expect((await call('GET', '/topics')).data.topics).toEqual([])
    // 나눠 보내면 된다. 이미 있는 주제에 넣는 파일과 목록만 보내는 파일은 세지 않는다
    expect((await files(link.id, sync.id, [file('가/나/x.md', 'x')])).status).toBe(200)
    expect(
      (
        await files(link.id, sync.id, [
          file('가/나/다/x.md', 'x'),
          file('라/y.md'),
          file('z.md', 'z'),
        ])
      ).status,
    ).toBe(200)
    // 계정의 주제는 4개까지다 (지금 가·나·다 셋)
    expect((await files(link.id, sync.id, [file('마/x.md', 'x')])).status).toBe(200)
    const over = await files(link.id, sync.id, [file('바/x.md', 'x')])
    expect([over.status, code(over)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
    expect(over.data.error.message).toContain('주제 수')
    // 직접 만드는 주제는 이 한도를 보지 않는다
    expect((await call('POST', '/topics', { name: '내 주제' })).status).toBe(201)
  })

  it('계정의 연결된 노트 수(끊고 남긴 노트 포함)가 한도를 넘으면 413이다', async () => {
    await start({ folderLink: true, accountLinkedNotes: 2 })
    const first = (await call('POST', '/note-links', { kind: 'folder', name: 'a' })).data
    const s1 = (await call('POST', `/note-links/${first.id}/syncs`)).data
    await files(first.id, s1.id, [file('1.md', '1'), file('2.md', '2')])
    // 끊고 남겨도 센다
    await call('DELETE', `/note-links/${first.id}?notes=keep`)
    const second = (await call('POST', '/note-links', { kind: 'folder', name: 'b' })).data
    const s2 = (await call('POST', `/note-links/${second.id}/syncs`)).data
    const over = await files(second.id, s2.id, [file('3.md', '3')])
    expect([over.status, code(over)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
    expect((await call('GET', '/notes')).data.notes).toHaveLength(2)
  })

  it('끝낼 때 오지 않은 경로의 노트에 사라짐 표시가 붙고, 다시 오면 그 요청에서 풀린다', async () => {
    const { link, sync } = await startSync()
    await files(link.id, sync.id, [file('a.md', 'A'), file('b.md', 'B'), file('c.md', 'C')])
    await finish(link.id, sync.id)

    const second = (await call('POST', `/note-links/${link.id}/syncs`)).data
    // b는 본문 없이 목록에만 와도 본 경로다. c는 오지 않는다
    await files(link.id, second.id, [file('a.md'), file('b.md')])
    const done = await finish(link.id, second.id)
    expect(done.data).toMatchObject({ noteCount: 3, missingCount: 1 })
    const notes = (await call('GET', '/notes')).data.notes
    const missing = notes.filter((n: { externalMissing?: boolean }) => n.externalMissing)
    expect(missing.map((n: { title: string }) => n.title)).toEqual(['c'])

    const third = (await call('POST', `/note-links/${link.id}/syncs`)).data
    await files(link.id, third.id, [file('c.md')])
    expect(
      (await call('GET', '/notes')).data.notes.some(
        (n: { externalMissing?: boolean }) => n.externalMissing,
      ),
    ).toBe(false)
  })

  it('syncId는 진행 중인 하나만 맞다: 다시 시작한 뒤, 끝낸 뒤, 없는 id는 409', async () => {
    const { link, sync } = await startSync()
    const next = (await call('POST', `/note-links/${link.id}/syncs`)).data
    for (const r of [
      await files(link.id, sync.id, [file('a.md', 'a')]),
      await finish(link.id, sync.id),
      await files(link.id, 'nope', [file('a.md', 'a')]),
    ])
      expect([r.status, code(r)]).toEqual([409, 'NOTE_LINK_SYNC_CONFLICT'])
    expect((await finish(link.id, next.id)).status).toBe(200)
    expect(code(await finish(link.id, next.id))).toBe('NOTE_LINK_SYNC_CONFLICT')
    expect(code(await files(link.id, next.id, [file('a.md', 'a')]))).toBe('NOTE_LINK_SYNC_CONFLICT')
  })

  it('없는 연결은 404이고 확인 순서는 연결 → 동기화 id다', async () => {
    await start({ folderLink: true })
    const missing = '22222222-2222-4222-8222-222222222222'
    expect((await call('POST', `/note-links/${missing}/syncs`)).status).toBe(404)
    expect((await call('POST', `/note-links/${missing}/syncs/x/files`, { files: [] })).status).toBe(
      404,
    )
    expect((await call('POST', `/note-links/${missing}/syncs/x/finish`)).status).toBe(404)
  })

  it('folder_link를 끄면 만드는 요청은 본문이 틀려도 404이고, 들어온 노트와 목록은 남는다', async () => {
    const { link, sync } = await startSync()
    await files(link.id, sync.id, [file('a.md', 'A')])
    await call('PUT', '/developer/features/folder_link', { enabled: false })
    expect((await call('POST', '/note-links', {})).status).toBe(404)
    expect((await call('POST', `/note-links/${link.id}/syncs`)).status).toBe(404)
    expect((await files(link.id, sync.id, 'x' as never)).status).toBe(404)
    expect((await finish(link.id, sync.id)).status).toBe(404)
    expect((await call('GET', '/note-links')).data.links).toHaveLength(1)
    const note = (await call('GET', '/notes')).data.notes[0]
    expect(note).toMatchObject({ readOnly: true, source: 'folder' })
    expect(
      code(await call('PUT', `/notes/${note.id}`, { title: 'x', body: 'y', version: 0 })),
    ).toBe('NOTE_READ_ONLY')
  })

  it('연결된 노트는 고치기·옮기기가 409 NOTE_READ_ONLY이고 삭제와 분석 요청은 된다', async () => {
    const { link, sync } = await startSync()
    const created = await files(link.id, sync.id, [file('a.md', '본문'), file('b.md', '둘')])
    const [a, b] = created.data.results.map((r: { noteId: string }) => r.noteId)
    const topic = (await call('POST', '/topics', { name: '새 주제' })).data

    // 형식 오류(400)는 지금처럼 먼저다
    expect((await call('PUT', `/notes/${a}`, { title: '', body: '', version: 0 })).status).toBe(400)
    // 읽기 전용 검사는 version 비교와 제목 중복 검사보다 먼저다
    const put = await call('PUT', `/notes/${a}`, { title: 'b', body: 'x', version: 99 })
    expect([put.status, code(put)]).toEqual([409, 'NOTE_READ_ONLY'])
    expect(put.data.error).not.toHaveProperty('details')
    const move = await call('PUT', `/notes/${a}/topic`, { topicId: topic.id })
    expect([move.status, code(move)]).toEqual([409, 'NOTE_READ_ONLY'])
    expect((await call('GET', `/notes/${a}`)).data.topicId).toBeNull()

    expect((await call('POST', `/notes/${a}/analysis`)).status).toBe(202)
    expect((await call('DELETE', `/notes/${b}`)).status).toBe(204)
    expect((await call('GET', '/note-links')).data.links[0].noteCount).toBe(1)
  })

  it('연결 끊기: keep은 노트를 읽기 전용으로 남기고 linkId만 뺀다. delete는 노트를 지운다', async () => {
    const { link, sync } = await startSync()
    await files(link.id, sync.id, [file('폴더/a.md', 'A'), file('b.md', 'B')])
    await finish(link.id, sync.id)
    const second = (await call('POST', '/note-links', { kind: 'folder', name: '둘째' })).data
    const secondSync = (await call('POST', `/note-links/${second.id}/syncs`)).data
    await files(second.id, secondSync.id, [file('c.md', 'C')])

    expect((await call('DELETE', `/note-links/${link.id}`)).status).toBe(400)
    expect((await call('DELETE', `/note-links/${link.id}?notes=all`)).status).toBe(400)
    // notes 검사는 연결 소유 확인보다 먼저다
    expect((await call('DELETE', '/note-links/33333333-3333-4333-8333-333333333333')).status).toBe(
      400,
    )
    expect(
      (await call('DELETE', '/note-links/33333333-3333-4333-8333-333333333333?notes=keep')).status,
    ).toBe(404)

    expect((await call('DELETE', `/note-links/${link.id}?notes=keep`)).status).toBe(204)
    const notes = (await call('GET', '/notes')).data.notes
    const kept = notes.filter((n: { title: string }) => ['a', 'b'].includes(n.title))
    expect(kept).toHaveLength(2)
    for (const n of kept) {
      expect(n).toMatchObject({ source: 'folder', readOnly: true })
      expect(n).not.toHaveProperty('linkId')
    }
    // 동기화가 만든 주제는 남는다
    expect(
      (await call('GET', '/topics')).data.topics.map((t: { name: string }) => t.name),
    ).toContain('폴더')

    expect((await call('DELETE', `/note-links/${second.id}?notes=delete`)).status).toBe(204)
    expect(
      (await call('GET', '/notes')).data.notes.map((n: { title: string }) => n.title).sort(),
    ).toEqual(['a', 'b'])
    expect((await call('GET', '/note-links')).data.links).toEqual([])
    expect(code(await call('DELETE', `/note-links/${second.id}?notes=keep`))).toBe('NOT_FOUND')
  })

  it('연결된 노트의 일괄 분석 순서는 바깥 파일의 수정 시각으로 견준다', async () => {
    const { link, sync } = await startSync()
    const res = await files(link.id, sync.id, [
      file('오래된.md', 'old', { modifiedAt: '2020-01-01T00:00:00Z' }),
      file('최근.md', 'new', { modifiedAt: '2026-11-30T00:00:00Z' }),
    ])
    const [old, recent] = res.data.results.map((r: { noteId: string }) => r.noteId)
    await call('POST', '/analysis/batch')
    await untilIdle()
    expect(server!.batchOrder()).toEqual([recent, old])
  })
})

describe('내보내기', () => {
  async function exported(query = '') {
    const res = await fetch(`${base}/account/export${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    return { res, entries: res.status === 200 ? readZip(Buffer.from(await res.arrayBuffer())) : [] }
  }

  it('노트가 없으면 빈 zip이고 attachment·no-store 헤더가 붙는다', async () => {
    await start()
    const { res, entries } = await exported()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/zip')
    expect(res.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="capstone-notes-\d{8}\.zip"$/,
    )
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(entries).toEqual([])
  })

  it('주제 폴더 구조로 본문 그대로 담고, 못 쓰는 이름은 고친다', async () => {
    await start()
    const topic = (await call('POST', '/topics', { name: 'CON' })).data
    const sub = (await call('POST', '/topics', { name: '하위: 주제', parentId: topic.id })).data
    await call('POST', '/notes', { title: '미분류 글', body: '# 미분류\n한글' })
    await call('POST', '/notes', { title: 'a?b*c.', topicId: topic.id, body: '1' })
    await call('POST', '/notes', { title: '...', topicId: topic.id, body: '2' })
    await call('POST', '/notes', { title: 'nul', topicId: sub.id, body: '3' })
    await call('POST', '/notes', { title: 'Report', topicId: sub.id, body: '4' })
    await call('POST', '/notes', { title: 'REPORT', topicId: sub.id, body: '5' })
    const { entries } = await exported()
    const byPath = Object.fromEntries(entries.map((e) => [e.path, e.data]))
    expect(byPath).toEqual({
      '미분류 글.md': '# 미분류\n한글',
      '_CON/a_b_c.md': '1',
      '_CON/_.md': '2',
      '_CON/하위_ 주제/_nul.md': '3',
      '_CON/하위_ 주제/Report.md': '4',
      '_CON/하위_ 주제/REPORT (1).md': '5',
    })
    for (const { path } of entries) {
      expect(path.startsWith('/')).toBe(false)
      expect(path.split('/').some((p) => p === '' || p === '.' || p === '..')).toBe(false)
    }
  })

  it('연결된 노트는 includeLinked=true일 때만 담는다. 예시 노트는 직접 쓴 노트로 담긴다', async () => {
    await start({ connectionsHome: true, folderLink: true })
    await call('POST', '/notes', { title: '내 노트', body: 'mine' })
    await call('POST', '/example-notes')
    const link = (await call('POST', '/note-links', { kind: 'folder', name: 'f' })).data
    const sync = (await call('POST', `/note-links/${link.id}/syncs`)).data
    await call('POST', `/note-links/${link.id}/syncs/${sync.id}/files`, {
      files: [
        { path: '바깥/외부.md', modifiedAt: '2026-11-20T08:14:00Z', sha256: sha('x'), body: 'x' },
      ],
    })
    const plain = (await exported()).entries.map((e) => e.path)
    expect(plain).toContain('내 노트.md')
    expect(plain.some((p) => p.endsWith('교착 상태.md'))).toBe(true)
    expect(plain).not.toContain('바깥/외부.md')
    expect((await exported('?includeLinked=false')).entries.map((e) => e.path)).toEqual(plain)
    expect((await exported('?includeLinked=true')).entries.map((e) => e.path)).toContain(
      '바깥/외부.md',
    )
    expect((await exported('?includeLinked=yes')).res.status).toBe(400)
  })

  it('로그인이 필요하다', async () => {
    await start()
    expect((await call('GET', '/account/export', undefined, false)).status).toBe(401)
  })

  it('--cut-export면 200으로 받기 시작한 뒤 오류 본문 없이 끊긴다', async () => {
    await start({ analysis: { cutExport: true } })
    await call('POST', '/notes', { title: '메모', body: '본문'.repeat(50) })
    const res = await fetch(`${base}/account/export`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.status).toBe(200)
    await expect(res.arrayBuffer()).rejects.toThrow()
  })

  it('--fail-export면 500 INTERNAL이고 노트는 그대로다', async () => {
    await start({ analysis: { failExport: true } })
    await call('POST', '/notes', { title: '메모' })
    const failed = await call('GET', '/account/export')
    expect([failed.status, code(failed)]).toEqual([500, 'INTERNAL'])
    expect((await call('GET', '/account/export', undefined, false)).status).toBe(401)
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)
  })
})

describe('탈퇴', () => {
  it('확인 문구가 다르면 400이고 아무것도 지우지 않는다', async () => {
    await start()
    await call('POST', '/notes', { title: '메모' })
    for (const body of [{}, { confirm: '' }, { confirm: '삭제' }, { confirm: '계정삭제' }]) {
      const r = await call('POST', '/account/delete', body)
      expect([r.status, code(r)]).toEqual([400, 'VALIDATION_FAILED'])
      expect(r.data.error.details.fields).toEqual([{ field: 'confirm', reason: 'invalid' }])
    }
    expect((await call('POST', '/account/delete')).status).toBe(400)
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)
  })

  it('성공하면 204와 만료 쿠키를 주고 모든 자료와 이미 발급된 토큰이 사라진다', async () => {
    await start({ connectionsHome: true, folderLink: true })
    await call('POST', '/example-notes')
    await call('POST', '/note-links', { kind: 'folder', name: 'f' })
    await call('POST', '/topics', { name: '주제' })
    const oldToken = token

    const res = await call('POST', '/account/delete', { confirm: ' 계정 삭제 ' })
    expect(res.status).toBe(204)
    expect(res.headers.get('Set-Cookie')).toMatch(/CAPSTONE_REFRESH=;.*Max-Age=0/)
    // 이미 발급된 액세스 토큰은 401이다
    expect((await call('GET', '/notes')).status).toBe(401)
    expect(token).toBe(oldToken)

    // 같은 계정으로 다시 들어오면 빈 계정이다
    await login()
    expect((await call('GET', '/notes')).data.notes).toEqual([])
    expect((await call('GET', '/topics')).data).toEqual({ topics: [], unassignedNoteCount: 0 })
    expect((await call('GET', '/note-links')).data.links).toEqual([])
    expect((await call('GET', '/analysis/progress')).data.noteCount).toBe(0)
  })
})

describe('탈퇴가 실패하는 서버 (--fail-account-delete)', () => {
  it('확인 문구가 맞아도 500 INTERNAL이고 계정과 토큰이 그대로 남는다', async () => {
    await start({ analysis: { failAccountDelete: true } })
    await call('POST', '/notes', { title: '메모' })
    const failed = await call('POST', '/account/delete', { confirm: '계정 삭제' })
    expect([failed.status, code(failed)]).toEqual([500, 'INTERNAL'])
    expect(failed.headers.get('Set-Cookie')).toBeNull()
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)
  })
})

describe('추천의 노트별 카드 장수와 순서', () => {
  /** 같은 키워드 셋을 공유하는 두 노트: 한 노트의 추천은 카드 3장이다 */
  async function pair() {
    const body = '**가나**는 이렇다.\n\n**다라**는 이렇다.\n\n**마바**는 이렇다.'
    const a = (await call('POST', '/notes', { title: '노트 A', body })).data
    const b = (await call('POST', '/notes', { title: '노트 B', body })).data
    return { a, b }
  }
  async function jobCards(noteId: string) {
    const created = await call('POST', `/notes/${noteId}/recommendation-jobs`)
    for (let i = 0; i < 200; i++) {
      const job = (await call('GET', `/recommendation-jobs/${created.data.id}`)).data
      if (job.status === 'completed') return job.recommendations as { id: string }[]
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('추천 작업이 끝나지 않았다')
  }

  it('꺼져 있으면 noteCardLimit·checkRank가 없고 작업은 전부 준다', async () => {
    await start()
    const { a } = await pair()
    expect(await jobCards(a.id)).toHaveLength(3)
    const list = (await call('GET', '/recommendations')).data
    expect(list).not.toHaveProperty('noteCardLimit')
    expect(list.recommendations).toHaveLength(3)
    for (const r of list.recommendations) expect(r).not.toHaveProperty('checkRank')
  })

  it('켜면 noteCardLimit과 겹치지 않는 checkRank가 오고 목록 순서는 그대로다', async () => {
    await start({ connectionsHome: true })
    const { a } = await pair()
    await jobCards(a.id)
    const list = (await call('GET', '/recommendations')).data
    expect(list.noteCardLimit).toBe(1)
    const ranks = list.recommendations.map((r: { checkRank: number }) => r.checkRank)
    expect([...ranks].sort()).toEqual([0, 1, 2])

    const off = await call('PUT', '/developer/features/connections_home', { enabled: false })
    expect(off.status).toBe(200)
    const plain = (await call('GET', '/recommendations')).data
    expect(plain).not.toHaveProperty('noteCardLimit')
    expect(plain.recommendations.map((r: { id: string }) => r.id)).toEqual(
      list.recommendations.map((r: { id: string }) => r.id),
    )
  })

  it('추천 작업 조회는 검사 결과 순으로 설정한 장수만큼만 카드 수로 준다', async () => {
    await start({ connectionsHome: true, noteCardLimit: 2 })
    const { a } = await pair()
    const cards = await jobCards(a.id)
    expect(cards).toHaveLength(2)
    expect(cards[0]).not.toHaveProperty('checkRank')
    const list = (await call('GET', '/recommendations')).data
    expect(list.noteCardLimit).toBe(2)
    const byRank = [...list.recommendations].sort(
      (x: { checkRank: number }, y: { checkRank: number }) => x.checkRank - y.checkRank,
    )
    expect(cards.map((c) => c.id)).toEqual(byRank.slice(0, 2).map((r: { id: string }) => r.id))
  })
})

describe('근거로 쓰인 노트의 삭제', () => {
  it('추천의 근거 노트도 지울 수 있고 그 추천은 목록에서 빠진다', async () => {
    await start()
    const body = '**가나**는 이렇다.'
    const a = (await call('POST', '/notes', { title: 'A', body })).data
    const b = (await call('POST', '/notes', { title: 'B', body })).data
    await call('POST', `/notes/${a.id}/recommendation-jobs`)
    await new Promise((r) => setTimeout(r, 60))
    expect((await call('GET', '/recommendations')).data.recommendations).toHaveLength(1)
    expect((await call('DELETE', `/notes/${b.id}`)).status).toBe(204)
    expect((await call('GET', '/recommendations')).data.recommendations).toEqual([])
  })
})
