import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { listDeveloperAnalysisJobs, getDeveloperAnalysisJob } from './developer'
import { setSession } from './client'

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  vi.stubGlobal('fetch', fetchMock)
  setSession({
    accessToken: 'test-developer',
    tokenType: 'Bearer',
    expiresIn: 1800,
    user: { id: 'dev', email: 'dev@example.test', displayName: 'dev', providers: ['google'] },
  })
})
afterEach(() => {
  setSession(null)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fetchMock.mockReset()
})

it('인증을 포함해 계약의 목록 필터만 전송한다', async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ jobs: [] })))
  expect(
    await listDeveloperAnalysisJobs({
      status: 'failed',
      from: '2026-11-28T00:00:00Z',
      to: '2026-11-29T00:00:00Z',
      limit: 50,
    }),
  ).toEqual({ jobs: [] })
  const [raw, options] = fetchMock.mock.calls[0]
  const url = new URL(raw)
  expect(url.pathname).toBe('/api/developer/analysis-jobs')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    status: 'failed',
    from: '2026-11-28T00:00:00Z',
    to: '2026-11-29T00:00:00Z',
    limit: '50',
  })
  expect(options.headers.Authorization).toBe('Bearer test-developer')
})
it('상세 id를 인코딩하고 FORBIDDEN을 인증 재시도 없이 전달한다', async () => {
  fetchMock.mockResolvedValue(
    new Response(
      JSON.stringify({
        error: { code: 'FORBIDDEN', message: '개발자 계정만 사용할 수 있습니다.' },
      }),
      { status: 403 },
    ),
  )
  await expect(getDeveloperAnalysisJob('bad/id')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(fetchMock.mock.calls[0][0]).toBe('http://api.test/api/developer/analysis-jobs/bad%2Fid')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
