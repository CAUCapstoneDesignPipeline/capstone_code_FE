import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

// --reminder (전에 배운 내용 알림, docs #59 제안). 응답 모양은 src/api/types.ts의 NoteReminders를 따른다.
type Item = {
  keyword: string
  keywordKey: string
  startOffset: number
  endOffset: number
  surface: string
  timing: 'earlier' | 'unknown'
  source: {
    noteId: string
    noteTitle: string
    topicId: string | null
    topicName: string | null
    noteVersion: number
    startOffset: number
    endOffset: number
    quote: string
  }
}
type Reminders = { noteId: string; noteVersion: number | null; items: Item[] }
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

const note = async (title: string) => {
  const found = (
    await call<{ notes: { id: string; title: string }[] }>('GET', '/notes')
  ).data.notes.find((n) => n.title === title)
  return found!.id
}
const reminders = async (title: string) =>
  (await call<Reminders>('GET', `/notes/${await note(title)}/reminders`)).data
const setFlag = (body: unknown, key = 'reminder') =>
  call<Flag>('PUT', `/developer/features/${key}`, body)
const event = async (type: string, extra: Record<string, unknown> = {}) => ({
  noteId: await note('프로세스 스케줄러 메모'),
  sourceNoteId: await note('캐시 메모리'),
  keywordKey: '캐시 메모리',
  type,
  ...extra,
})

describe('--reminder가 없을 때', () => {
  it('reminderEnabled와 새 경로 셋이 없다', async () => {
    await start({ graphV2: 'default' })
    expect((await call('GET', '/features')).data).not.toHaveProperty('reminderEnabled')
    const titles = (await call('GET', '/notes')).data.notes.map((n: { title: string }) => n.title)
    expect(titles).not.toContain('프로세스 스케줄러 메모')
    expect((await call('GET', '/notes/abc/reminders')).status).toBe(404)
    expect((await call('POST', '/reminders/dismissals', { keywordKey: 'x' })).status).toBe(404)
    expect((await call('POST', '/reminders/events', {})).status).toBe(404)
    expect(
      (await call('GET', '/developer/features')).data.features.map((f: Flag) => f.key),
    ).toEqual(['graph_v2', 'graph_v2_sand', 'graph_v2_starfield'])
    expect((await setFlag({ enabled: true })).status).toBe(404)
    expect((server as unknown as { reminderEvents: () => unknown[] }).reminderEvents()).toEqual([])
  })
})

describe('--reminder', () => {
  it('GET /features에 reminderEnabled: true', async () => {
    await start({ reminder: true })
    expect((await call('GET', '/features')).data).toMatchObject({ reminderEnabled: true })
  })

  it('조회: 처음 나온 곳의 위치와 예전 노트의 문장이 지금 본문과 맞고 no-store다', async () => {
    await start({ reminder: true })
    const id = await note('프로세스 스케줄러 메모')
    const res = await call<Reminders>('GET', `/notes/${id}/reminders`)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = (await call<{ body: string; version: number }>('GET', `/notes/${id}`)).data
    expect(res.data.noteId).toBe(id)
    expect(res.data.noteVersion).toBe(body.version)
    expect(res.data.items.map((i) => [i.keyword, i.keywordKey, i.timing])).toEqual([
      ['캐시 메모리', '캐시 메모리', 'earlier'],
      ['Round Robin', 'round robin', 'unknown'],
    ])
    for (const i of res.data.items) {
      expect(body.body.slice(i.startOffset, i.endOffset)).toBe(i.surface)
      expect(i.startOffset).toBe(body.body.indexOf(i.surface))
      const src = (await call<{ body: string }>('GET', `/notes/${i.source.noteId}`)).data.body
      expect(src.slice(i.source.startOffset, i.source.endOffset)).toBe(i.source.quote)
    }
    // 같은 키워드가 세 번 나와도 표시는 한 곳이다
    expect(body.body.split('캐시 메모리').length - 1).toBeGreaterThan(1)
    expect(res.data.items.filter((i) => i.keyword === '캐시 메모리')).toHaveLength(1)
  })

  describe('수강 학기로 가리는 timing (docs #61)', () => {
    const setTerm = (id: string, term: unknown) => call('PATCH', `/topics/${id}`, term)
    const topicByName = async (name: string) =>
      (await call<{ topics: { id: string; name: string }[] }>('GET', '/topics')).data.topics.find(
        (t) => t.name === name,
      )!
    const timings = async (title: string) =>
      (await reminders(title)).items.map((i) => [i.keyword, i.timing])

    it('데모 주제 일부에만 서로 다른 학기가 있고 하나는 없다', async () => {
      await start({ reminder: true })
      const topics = (await call<{ topics: Record<string, unknown>[] }>('GET', '/topics')).data
        .topics
      const term = (name: string) => {
        const t = topics.find((x) => x.name === name)!
        return [t.termYear, t.term]
      }
      expect(term('컴퓨터구조')).toEqual([2025, 'first'])
      expect(term('운영체제')).toEqual([2026, 'first'])
      expect(term('데이터베이스')).toEqual([undefined, undefined])
    })

    it('앞이면 earlier, 같으면 unknown, 뒤면 표시를 뺀다. 학기를 고치면 다음 조회에 바로 반영된다', async () => {
      await start({ reminder: true })
      const os = (await topicByName('운영체제')).id
      const arch = (await topicByName('컴퓨터구조')).id
      expect(await timings('프로세스 스케줄러 메모')).toEqual([
        ['캐시 메모리', 'earlier'],
        ['Round Robin', 'unknown'],
      ])
      await setTerm(os, { termYear: 2025, term: 'first' })
      expect(await timings('프로세스 스케줄러 메모')).toEqual([
        ['캐시 메모리', 'unknown'],
        ['Round Robin', 'unknown'],
      ])
      await setTerm(os, { termYear: 2024, term: 'winter' })
      expect(await timings('프로세스 스케줄러 메모')).toEqual([['Round Robin', 'unknown']])
      // 같은 연도에서는 first < summer < second < winter
      await setTerm(arch, { termYear: 2025, term: 'summer' })
      await setTerm(os, { termYear: 2025, term: 'second' })
      expect((await timings('프로세스 스케줄러 메모'))[0]).toEqual(['캐시 메모리', 'earlier'])
      await setTerm(os, { termYear: 2025, term: 'first' })
      expect((await timings('프로세스 스케줄러 메모'))[0]).toEqual(['Round Robin', 'unknown'])
    })

    it('한쪽이라도 학기가 없으면 unknown이다 (노트의 작성 시각은 쓰지 않는다)', async () => {
      await start({ reminder: true })
      const os = (await topicByName('운영체제')).id
      await setTerm(os, { termYear: null, term: null })
      expect(await timings('프로세스 스케줄러 메모')).toEqual([
        ['캐시 메모리', 'unknown'],
        ['Round Robin', 'unknown'],
      ])
      await setTerm(os, { termYear: 2020, term: 'first' })
      await setTerm((await topicByName('컴퓨터구조')).id, { termYear: null, term: null })
      expect((await timings('프로세스 스케줄러 메모'))[0]).toEqual(['캐시 메모리', 'unknown'])
    })

    it('다른 과목 아래로 옮기면 그 노트는 최상위 과목의 학기를 따른다', async () => {
      await start({ reminder: true })
      const arch = await topicByName('컴퓨터구조')
      const os = await topicByName('운영체제')
      await call('PUT', `/topics/${arch.id}/parent`, { parentId: os.id })
      // 컴퓨터구조 노트는 최상위 주제 운영체제의 학기를 따라 같은 학기가 된다
      const items = (await reminders('프로세스 스케줄러 메모')).items
      expect(items.find((i) => i.keyword === '캐시 메모리')?.timing).toBe('unknown')
    })
  })

  it('다른 주제의 예전 노트이고, 미분류 예전 노트는 topicId·topicName이 null이다', async () => {
    await start({ reminder: true })
    const own = await note('프로세스 스케줄러 메모')
    const [cache, rr] = (await call<Reminders>('GET', `/notes/${own}/reminders`)).data.items
    expect(cache.source).toMatchObject({ noteTitle: '캐시 메모리', topicName: '컴퓨터구조' })
    expect(cache.source.topicId).not.toBeNull()
    expect(rr.source).toMatchObject({ noteTitle: '스케줄링 정리', topicId: null, topicName: null })
    const topics = (await call<{ topics: { id: string; name: string }[] }>('GET', '/topics')).data
      .topics
    const own2 = (await call<{ topicId: string }>('GET', `/notes/${own}`)).data.topicId
    expect(cache.source.topicId).not.toBe(own2)
    expect(topics.find((t) => t.id === own2)?.name).toBe('운영체제')
  })

  it('키워드가 코드 블록 안에서 먼저 나오면 그 위치를 준다 (건너뛰는 일은 앱이 한다)', async () => {
    await start({ reminder: true })
    const id = await note('웹 서버 구조')
    const { data } = await call<Reminders>('GET', `/notes/${id}/reminders`)
    const text = (await call<{ body: string }>('GET', `/notes/${id}`)).data.body
    expect(data.items).toHaveLength(1)
    const [item] = data.items
    expect(text.slice(item.startOffset, item.endOffset)).toBe('해시 테이블')
    expect(text.lastIndexOf('```', item.startOffset)).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('```', item.startOffset)).toBeGreaterThan(item.startOffset)
    expect(text.split('해시 테이블').length - 1).toBeGreaterThan(1)
  })

  it('알림이 없는 노트는 noteVersion null, 빈 목록이고 없는 노트는 404다', async () => {
    await start({ reminder: true })
    expect(await reminders('인덱스 개요')).toMatchObject({ noteVersion: null, items: [] })
    expect(
      (await call('GET', '/notes/00000000-0000-4000-8000-000000000000/reminders')).status,
    ).toBe(404)
    expect(
      (await call('GET', `/notes/${await note('인덱스 개요')}/reminders`, undefined, false)).status,
    ).toBe(401)
  })

  it('그만 보기: 그 키워드가 조회에서 빠지고 같은 키워드를 다시 보내도 204다 (표기만 달라도 같은 키)', async () => {
    await start({ reminder: true })
    expect(
      (await call('POST', '/reminders/dismissals', { keywordKey: '캐시 메모리' })).status,
    ).toBe(204)
    expect((await reminders('프로세스 스케줄러 메모')).items.map((i) => i.keyword)).toEqual([
      'Round Robin',
    ])
    expect(
      (await call('POST', '/reminders/dismissals', { keywordKey: '캐시 메모리' })).status,
    ).toBe(204)
    expect(
      (await call('POST', '/reminders/dismissals', { keywordKey: ' ROUND  Robin ' })).status,
    ).toBe(204)
    expect(await reminders('프로세스 스케줄러 메모')).toMatchObject({ items: [] })
    // 다른 노트의 알림은 그대로다
    expect((await reminders('웹 서버 구조')).items).toHaveLength(1)
  })

  it('그만 보기 입력 검증: keywordKey가 없거나 1~200자가 아니면 400', async () => {
    await start({ reminder: true })
    for (const body of [
      {},
      { keywordKey: '' },
      { keywordKey: 'a'.repeat(201) },
      { keywordKey: 1 },
    ]) {
      const res = await call('POST', '/reminders/dismissals', body)
      expect(res.status).toBe(400)
      expect(res.data.error.details.fields[0].field).toBe('keywordKey')
    }
    expect(
      (await call('POST', '/reminders/dismissals', { keywordKey: 'a'.repeat(200) })).status,
    ).toBe(204)
  })

  it('열람 기록은 메모리에 쌓이고 같은 열람을 다시 보내면 한 건 더 쌓인다', async () => {
    await start({ reminder: true })
    const events = () =>
      (server as unknown as { reminderEvents: () => Record<string, string>[] }).reminderEvents()
    expect((await call('POST', '/reminders/events', await event('opened'))).status).toBe(204)
    expect((await call('POST', '/reminders/events', await event('opened'))).status).toBe(204)
    expect(
      (
        await call(
          'POST',
          '/reminders/events',
          await event('navigated', { keywordKey: ' 캐시 메모리 ' }),
        )
      ).status,
    ).toBe(204)
    expect(events().map((e) => [e.type, e.keywordKey])).toEqual([
      ['opened', '캐시 메모리'],
      ['opened', '캐시 메모리'],
      ['navigated', '캐시 메모리'],
    ])
    // 어떤 조회에도 영향이 없다
    expect((await reminders('프로세스 스케줄러 메모')).items).toHaveLength(2)
  })

  it('열람 기록 입력 검증: 형식이 틀리면 400, 없는 노트는 404이고 기록하지 않는다', async () => {
    await start({ reminder: true })
    const events = () => (server as unknown as { reminderEvents: () => unknown[] }).reminderEvents()
    const field = async (extra: Record<string, unknown>) => {
      const res = await call('POST', '/reminders/events', await event('opened', extra))
      return [res.status, res.data?.error?.details?.fields?.[0]?.field]
    }
    expect(await field({ type: 'closed' })).toEqual([400, 'type'])
    expect(await field({ noteId: 'abc' })).toEqual([400, 'noteId'])
    expect(await field({ sourceNoteId: undefined })).toEqual([400, 'sourceNoteId'])
    expect(await field({ keywordKey: '' })).toEqual([400, 'keywordKey'])
    const ghost = '00000000-0000-4000-8000-000000000000'
    expect((await field({ noteId: ghost }))[0]).toBe(404)
    expect((await field({ sourceNoteId: ghost }))[0]).toBe(404)
    expect(events()).toEqual([])
  })

  it('플래그 audience: 켤 때 생략하면 저장값 유지, 끄면 developers로 되돌린다. 목록은 reminder 행이 먼저다', async () => {
    await start({ reminder: true, graphV2: 'default' })
    const list = (await call('GET', '/developer/features')).data.features as Flag[]
    expect(list.map((f) => f.key)).toEqual([
      'reminder',
      'graph_v2',
      'graph_v2_sand',
      'graph_v2_starfield',
    ])
    expect(list[0]).toMatchObject({ enabled: true, audience: 'developers' })
    expect((await setFlag({ enabled: true, audience: 'all' })).data.audience).toBe('all')
    expect((await setFlag({ enabled: true })).data.audience).toBe('all')
    expect((await setFlag({ enabled: false, audience: 'all' })).data).toMatchObject({
      enabled: false,
      audience: 'developers',
    })
    expect((await setFlag({ enabled: true, audience: 'everyone' })).status).toBe(400)
    expect((await setFlag({ enabled: 'yes' })).status).toBe(400)
    expect((await setFlag({ enabled: true, audience: 'all' }, 'graph_v2')).status).toBe(400)
  })

  it('analogy와 따로 켜고 끈다', async () => {
    await start({ reminder: true, analogy: true })
    const keys = (await call('GET', '/developer/features')).data.features.map((f: Flag) => f.key)
    expect(keys).toEqual(['analogy', 'reminder'])
    await setFlag({ enabled: false })
    expect((await call('GET', '/features')).data).toMatchObject({ analogyEnabled: true })
    expect((await call('GET', '/features')).data).not.toHaveProperty('reminderEnabled')
  })

  it('플래그를 끄면 reminderEnabled가 없고 조회는 빈 목록, 그만 보기·열람 기록은 본문이 틀려도 404다. 다시 켜면 그만 보기가 그대로다', async () => {
    await start({ reminder: true })
    await call('POST', '/reminders/dismissals', { keywordKey: 'Round Robin' })
    await setFlag({ enabled: false })
    expect((await call('GET', '/features')).data).not.toHaveProperty('reminderEnabled')
    expect(await reminders('프로세스 스케줄러 메모')).toMatchObject({
      noteVersion: null,
      items: [],
    })
    // 남의 노트·없는 노트는 꺼져 있어도 404다
    expect(
      (await call('GET', '/notes/00000000-0000-4000-8000-000000000000/reminders')).status,
    ).toBe(404)
    for (const [path, body] of [
      ['/reminders/dismissals', { keywordKey: '캐시 메모리' }],
      ['/reminders/dismissals', {}],
      ['/reminders/events', await event('opened')],
      ['/reminders/events', {}],
    ] as const) {
      const res = await call('POST', path, body)
      expect(res.status).toBe(404)
      expect(res.data.error.code).toBe('NOT_FOUND')
    }
    expect((server as unknown as { reminderEvents: () => unknown[] }).reminderEvents()).toEqual([])
    await setFlag({ enabled: true })
    expect((await reminders('프로세스 스케줄러 메모')).items.map((i) => i.keyword)).toEqual([
      '캐시 메모리',
    ])
  })

  it('옵션을 주어도 노트 목록 말고 다른 응답의 모양은 같다 (분석·추천·그래프)', async () => {
    await start({ reminder: true })
    expect((await call('GET', '/recommendations')).data).toEqual({ recommendations: [] })
    expect((await call('GET', '/capabilities')).data).toEqual({
      analysisEnabled: true,
      graphEnabled: true,
      discoveriesEnabled: true,
    })
  })
})
