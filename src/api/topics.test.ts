import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setSession } from './client'
import { createTopic, updateTopic } from './topics'

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  vi.stubGlobal('fetch', fetchMock)
  setSession({ accessToken: 'tok', expiresIn: 900 } as never)
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ id: 't1' })))
})
afterEach(() => {
  setSession(null)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fetchMock.mockReset()
})

const sent = () => {
  const [raw, options] = fetchMock.mock.calls[0]
  const init = options as RequestInit
  return { url: String(raw), method: init.method, body: JSON.parse(String(init.body)) }
}

it('수강 학기를 보내지 않으면 요청 본문에 termYear·term이 없다', async () => {
  await createTopic({ name: '운영체제' })
  expect(sent().body).toEqual({ name: '운영체제' })
  expect(sent().body).not.toHaveProperty('termYear')
  expect(sent().body).not.toHaveProperty('term')
})

it('최상위 주제를 만들 때 수강 학기를 함께 보낸다', async () => {
  await createTopic({ name: '운영체제', termYear: 2026, term: 'first' })
  expect(sent()).toMatchObject({
    url: 'http://api.test/api/topics',
    method: 'POST',
    body: { name: '운영체제', termYear: 2026, term: 'first' },
  })
})

it('고칠 때 수강 학기만 보낼 수 있고, 비울 때는 둘 다 null이다', async () => {
  await updateTopic('t 1', { termYear: 2025, term: 'second' })
  expect(sent()).toMatchObject({
    url: 'http://api.test/api/topics/t%201',
    method: 'PATCH',
    body: { termYear: 2025, term: 'second' },
  })
  fetchMock.mockClear()
  await updateTopic('t 1', { termYear: null, term: null })
  expect(sent().body).toEqual({ termYear: null, term: null })
  fetchMock.mockClear()
  await updateTopic('t 1', { name: '새 이름' })
  expect(sent().body).toEqual({ name: '새 이름' })
})
