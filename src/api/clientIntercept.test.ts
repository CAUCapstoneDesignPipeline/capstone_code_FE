import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerRequestInterceptor } from './client'
import { updateNote } from './notes'
import { streamRecommendationChat } from './recommendations'

const BASE = 'http://api.test/api'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', BASE)
  fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify({ id: 'n1', version: 2 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  )
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

/** 보낸 요청에서 비교할 것 (signal은 요청마다 새로 만들어 뺀다) */
function sent() {
  return (fetchMock.mock.calls as [string, RequestInit][]).map(([url, init]) => ({
    url,
    method: init.method,
    headers: init.headers,
    body: init.body,
    credentials: init.credentials,
  }))
}

const input = { title: '제목', body: '본문', version: 1 }

describe('client.ts 가로채기 등록점', () => {
  it('등록된 처리기가 없거나 맡지 않으면 요청이 등록점이 없던 때와 같다', async () => {
    await updateNote('n1', input)
    const plain = sent()
    fetchMock.mockClear()

    const pass = vi.fn(() => null)
    const unregister = registerRequestInterceptor(pass)
    await updateNote('n1', input)
    unregister()

    expect(pass).toHaveBeenCalledWith({
      method: 'PUT',
      path: '/notes/n1',
      query: undefined,
      body: input,
    })
    expect(sent()).toEqual(plain)
    expect(plain).toEqual([
      {
        url: `${BASE}/notes/n1`,
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        credentials: 'same-origin',
      },
    ])
  })

  it('맡은 요청은 fetch 대신 그 응답을 쓰고, 풀면 다시 fetch로 간다', async () => {
    const unregister = registerRequestInterceptor(() =>
      Promise.resolve(new Response(JSON.stringify({ id: 'n1', version: 9 }), { status: 200 })),
    )
    expect(await updateNote('n1', input)).toEqual({ id: 'n1', version: 9 })
    expect(fetchMock).not.toHaveBeenCalled()
    unregister()
    await updateNote('n1', input)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('스트림 요청(챗봇)도 같은 등록점을 거친다', async () => {
    const seen: string[] = []
    const unregister = registerRequestInterceptor(({ path }) => {
      seen.push(path)
      return Promise.resolve(
        new Response('event: done\ndata: {"stopReason":"end_turn"}\n\n', { status: 200 }),
      )
    })
    const events = []
    for await (const e of streamRecommendationChat('r1', { messages: [] })) events.push(e)
    unregister()
    expect(seen).toEqual(['/recommendations/r1/chat'])
    expect(events).toEqual([{ type: 'done', stopReason: 'end_turn' }])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('나중에 등록한 것만 남고, 앞의 해제 함수는 나중 것을 풀지 않는다', async () => {
    const first = registerRequestInterceptor(() => null)
    const second = registerRequestInterceptor(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    )
    first()
    expect(await updateNote('n1', input)).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
    second()
  })
})
