import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSession } from './client'
import { downloadSourceFile, getConversionUsage, startConversion } from './conversions'
import { ApiError, pageLimitDetails } from './errors'
import { isConvertHandwritingEnabled, type Features } from './features'
import type { ConversionJob, ConversionResult, ConversionUsage } from './types'

// 필기 변환 (docs #73, 팀 확인 전 제안)의 API 함수와 타입

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://api.test/api')
  vi.stubGlobal('fetch', fetchMock)
  setSession({ accessToken: 'tok', expiresIn: 900 } as never)
})
afterEach(() => {
  setSession(null)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fetchMock.mockReset()
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const call = () => {
  const [raw, options] = fetchMock.mock.calls[0]
  return { url: String(raw), options: options as RequestInit }
}
const sentBody = () => JSON.parse(String(call().options.body))

describe('변환 시작의 handwritten', () => {
  it('true일 때만 필드를 보낸다', async () => {
    fetchMock.mockResolvedValue(json({ id: 'c1' }, 202))
    await startConversion('f1', 'k1', true)
    expect(call().url).toBe('http://api.test/api/conversions')
    expect(sentBody()).toEqual({ fileId: 'f1', idempotencyKey: 'k1', handwritten: true })
  })

  it.each([
    ['주지 않으면', undefined],
    ['false면', false],
  ])('%s 필드를 넣지 않는다 (필드를 모르는 옛 서버는 400이다)', async (_, handwritten) => {
    fetchMock.mockResolvedValue(json({ id: 'c1' }, 202))
    await startConversion('f1', 'k1', handwritten)
    expect(sentBody()).toEqual({ fileId: 'f1', idempotencyKey: 'k1' })
    expect(call().options.body).not.toContain('handwritten')
  })

  it('작업의 handwritten·progress, 쪽의 route, 결과의 unknownRegions 타입이 계약대로다', () => {
    const job: ConversionJob = {
      id: 'c1',
      fileId: 'f1',
      status: 'running',
      conversionRevision: 1,
      resultRevision: null,
      errorCode: null,
      handwritten: true,
      progress: { totalPages: 20, finishedPages: 7 },
    }
    const result: ConversionResult = {
      conversionId: 'c1',
      resultRevision: 1,
      markdown: '글 [읽지 못함]',
      markdownSha256: 'x',
      pages: [{ page: 1, status: 'converted', errorCode: null, route: 'handwriting' }],
      unknownRegions: [{ page: 1, reason: '흐림', hint: '오른쪽 여백' }],
    }
    expect(job.progress?.finishedPages).toBe(7)
    expect(result.pages[0].route).toBe('handwriting')
    expect(result.unknownRegions?.[0].reason).toBe('흐림')
  })
})

describe('GET /conversion-usage', () => {
  const usage: ConversionUsage = {
    usedPages: 37,
    pendingPages: 20,
    limitPages: 200,
    resetAt: '2026-12-31T15:00:00Z',
    externalProvider: 'google',
  }

  it('이번 달 쪽 수를 받는다', async () => {
    fetchMock.mockResolvedValue(json(usage))
    expect(await getConversionUsage()).toEqual(usage)
    expect(call().url).toBe('http://api.test/api/conversion-usage')
    expect(call().options.method).toBe('GET')
  })

  it('플래그가 꺼진 계정은 404 NOT_FOUND다', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'NOT_FOUND', message: '없음' } }, 404))
    await expect(getConversionUsage()).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 })
  })
})

describe('GET /source-files/{fileId}', () => {
  it('원본을 파일로 받는다', async () => {
    fetchMock.mockResolvedValue(
      new Response('%PDF-1.4', {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': "attachment; filename*=UTF-8''%EA%B0%95%EC%9D%98.pdf",
        },
      }),
    )
    const file = await downloadSourceFile('f/1')
    expect(call().url).toBe('http://api.test/api/source-files/f%2F1')
    expect((call().options.headers as Record<string, string>).Accept).toContain(
      'application/octet-stream',
    )
    expect(file.filename).toBe('강의.pdf')
    expect(await file.blob.text()).toBe('%PDF-1.4')
  })

  it('남의 것·지워진 것은 404 NOT_FOUND다', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'NOT_FOUND', message: '없음' } }, 404))
    await expect(downloadSourceFile('f1')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('CONVERSION_PAGE_LIMIT_EXCEEDED', () => {
  it('오류 코드로 받고 details를 계약 모양으로 읽는다', async () => {
    const details = {
      usedPages: 150,
      pendingPages: 20,
      limitPages: 200,
      requestedPages: 40,
      resetAt: '2026-12-31T15:00:00Z',
    }
    fetchMock.mockResolvedValue(
      json({ error: { code: 'CONVERSION_PAGE_LIMIT_EXCEEDED', message: '한도', details } }, 409),
    )
    const error = await startConversion('f1', 'k1', true).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'CONVERSION_PAGE_LIMIT_EXCEEDED', status: 409 })
    expect(pageLimitDetails(error as ApiError)).toEqual(details)
  })

  it('details가 계약 모양이 아니면 undefined다', () => {
    const e = new ApiError('CONVERSION_PAGE_LIMIT_EXCEEDED', '한도', 409, { usedPages: 1 })
    expect(pageLimitDetails(e)).toBeUndefined()
  })
})

it('convertHandwritingEnabled가 true일 때만 켜진 것으로 본다 (받지 못했거나 필드가 없으면 꺼짐)', () => {
  const base: Features = {
    graphV2Enabled: false,
    graphV2StarfieldEnabled: false,
    graphV2SandEnabled: false,
  }
  expect(isConvertHandwritingEnabled(undefined)).toBe(false)
  expect(isConvertHandwritingEnabled(base)).toBe(false)
  expect(isConvertHandwritingEnabled({ ...base, convertHandwritingEnabled: false })).toBe(false)
  expect(isConvertHandwritingEnabled({ ...base, conversionEnabled: true })).toBe(false)
  expect(isConvertHandwritingEnabled({ ...base, convertHandwritingEnabled: true })).toBe(true)
})
