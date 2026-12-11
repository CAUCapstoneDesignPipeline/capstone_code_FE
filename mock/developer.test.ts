import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { createMockServer } from './server.mjs'

type Job = {
  id: string
  noteId: string
  noteTitle?: string | null
  createdAt: string
  status: string
  stages: { completed: boolean }[]
  inputs: { factsCacheHit: boolean | null }[]
  results: Record<string, unknown>
}
type JobList = { jobs: Job[] }

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''
async function start(mode?: 'demo' | 'empty') {
  server = createMockServer({ developer: mode, analysis: { off: true } })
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
async function call<T = unknown>(path: string, auth = true) {
  const response = await fetch(base + path, {
    headers: auth ? { Authorization: `Bearer ${token}` } : {},
  })
  return {
    status: response.status,
    data: (await response.json()) as T,
    cache: response.headers.get('cache-control'),
  }
}
it('로그인을 먼저 확인하고 기본 mock은 개발자 조회를 허용하지 않는다', async () => {
  await start()
  expect((await call('/developer/analysis-jobs', false)).status).toBe(401)
  const forbidden = await call<{ error: { code: string } }>('/developer/analysis-jobs?limit=bad')
  expect(forbidden.status).toBe(403)
  expect(forbidden.data.error.code).toBe('FORBIDDEN')
  expect(forbidden.cache).toBe('no-store')
})
it('AI-off와 독립적으로 합성 목록·상세를 주고 원문·추천 결론은 주지 않는다', async () => {
  await start('demo')
  const list = await call<JobList>('/developer/analysis-jobs?limit=100')
  expect(list.status).toBe(200)
  expect(list.data.jobs.length).toBeGreaterThan(50)
  const failed = list.data.jobs.find((j: { status: string }) => j.status === 'failed')
  const detail = await call<Job>(`/developer/analysis-jobs/${failed!.id}`)
  expect(detail.data).toMatchObject({
    id: failed!.id,
    status: 'failed',
    failureCode: 'INVALID_RESPONSE',
  })
  expect(detail.data.stages.some((s: { completed: boolean }) => !s.completed)).toBe(true)
  expect(
    detail.data.inputs.some((i: { factsCacheHit: boolean | null }) => i.factsCacheHit === null),
  ).toBe(true)
  // 다른 사용자의 노트: 제목은 null이고 카드 목록은 오지 않는다
  expect(detail.data).toHaveProperty('noteTitle', null)
  expect(detail.data).not.toHaveProperty('cards')
  expect(detail.data.results).not.toHaveProperty('conclusions')
})
it('status·createdAt 하한 포함/상한 제외·limit으로 페이지를 거른다', async () => {
  await start('demo')
  const first = (await call<JobList>('/developer/analysis-jobs?limit=2')).data.jobs
  const next = (
    await call<JobList>(
      `/developer/analysis-jobs?limit=2&to=${encodeURIComponent(first[1].createdAt)}`,
    )
  ).data.jobs
  expect(next.map((j: { id: string }) => j.id)).not.toContain(first[1].id)
  const boundary = await call<JobList>(
    `/developer/analysis-jobs?from=${encodeURIComponent(first[1].createdAt)}&to=${encodeURIComponent(first[0].createdAt)}`,
  )
  expect(boundary.data.jobs.map((j: { id: string }) => j.id)).toEqual([first[1].id])
  const failed = await call<JobList>('/developer/analysis-jobs?status=failed')
  expect(failed.data.jobs.every((j: { status: string }) => j.status === 'failed')).toBe(true)
  for (const q of [
    'limit=0',
    'limit=101',
    'status=oops',
    'from=oops',
    'from=2026-11-30T00:00:00Z&to=2026-11-29T00:00:00Z',
  ])
    expect((await call(`/developer/analysis-jobs?${q}`)).status).toBe(400)
  expect((await call('/developer/analysis-jobs/nope')).status).toBe(400)
  expect((await call('/developer/analysis-jobs/00000000-0000-4000-8000-999999999999')).status).toBe(
    404,
  )
})
it('noteId로 거르고 정규 UUID가 아니면 400이다. 자신의 노트는 제목과 저장 카드를 준다', async () => {
  await start('demo')
  const all = (await call<JobList>('/developer/analysis-jobs?limit=100')).data.jobs
  const own = all.find((j) => j.noteTitle && j.status === 'succeeded')!
  const filtered = (await call<JobList>(`/developer/analysis-jobs?noteId=${own.noteId}`)).data.jobs
  expect(filtered.length).toBeGreaterThan(0)
  expect(filtered.every((j) => j.noteId === own.noteId)).toBe(true)
  expect((await call('/developer/analysis-jobs?noteId=nope')).status).toBe(400)
  const detail = await call<{ cards: { conclusion: string }[] }>(
    `/developer/analysis-jobs/${own.id}`,
  )
  expect(detail.data.cards.length).toBeGreaterThan(0)
  expect(detail.data.cards.every((c) => [...c.conclusion].length <= 80)).toBe(true)
})
it('--link-cards와 함께 쓰면 게시한 작업에 연결형 실행 기록이 붙고, 맨 앞 작업은 시간이 흐르며 진행한다', async () => {
  server = createMockServer({ developer: 'demo', analysis: { off: true }, linkCards: true })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  token = (
    (await (await fetch(`${base}/auth/dev/token`, { method: 'POST' })).json()) as {
      accessToken: string
    }
  ).accessToken
  type LinkJob = Job & { link?: { status: string; calls: string[]; queuedAt: string } }
  const list = (await call<JobList>('/developer/analysis-jobs?limit=100')).data.jobs
  const details = await Promise.all(
    list.map(async (j) => (await call<LinkJob>(`/developer/analysis-jobs/${j.id}`)).data),
  )
  expect(details[0].status).toBe('running')
  expect(details[0].link).toBeUndefined()
  const statuses = new Set(details.flatMap((j) => (j.link ? [j.link.status] : [])))
  for (const s of ['completed', 'partial', 'failed', 'skipped']) expect(statuses).toContain(s)
  expect(details.filter((j) => j.link).every((j) => j.status === 'succeeded')).toBe(true)
})
it('빈 결과 시나리오', async () => {
  await start('empty')
  expect((await call('/developer/analysis-jobs')).data).toEqual({ jobs: [] })
})
