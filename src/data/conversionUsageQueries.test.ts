import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  cancelConversion,
  confirmConversion,
  deleteSourceFile,
  getConversionUsage,
  startConversion,
  uploadSourceFile,
  type ConversionUsage,
  type Features,
} from '../api'
import {
  cancelConversionOptions,
  confirmConversionOptions,
  conversionUsageOptions,
  keys,
  startConversionFromFileOptions,
} from './queries'

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getConversionUsage: vi.fn(),
  uploadSourceFile: vi.fn(),
  startConversion: vi.fn(),
  deleteSourceFile: vi.fn(),
  confirmConversion: vi.fn(),
  cancelConversion: vi.fn(),
}))

const usage = vi.mocked(getConversionUsage)

const OFF: Features = {
  graphV2Enabled: false,
  graphV2StarfieldEnabled: false,
  graphV2SandEnabled: false,
}
const ON: Features = { ...OFF, convertHandwritingEnabled: true }

const USAGE: ConversionUsage = {
  usedPages: 37,
  pendingPages: 0,
  limitPages: 200,
  resetAt: '2026-12-31T15:00:00Z',
  externalProvider: 'google',
}

describe('필기 변환 사용량 조회', () => {
  let qc: QueryClient
  let unsubscribe = () => {}
  beforeEach(() => {
    qc = new QueryClient()
    usage.mockReset()
    usage.mockResolvedValue(USAGE)
  })
  afterEach(() => {
    unsubscribe()
    qc.clear()
  })
  const observe = (features: Features | undefined) => {
    const observer = new QueryObserver(qc, conversionUsageOptions(features))
    unsubscribe = observer.subscribe(() => {})
    return observer
  }

  it.each([
    ['플래그 필드가 없으면', OFF],
    ['convertHandwritingEnabled가 false면', { ...OFF, convertHandwritingEnabled: false }],
    ['기능 플래그를 아직 받지 못했으면', undefined],
  ])('%s 요청이 나가지 않는다', (_, features) => {
    const observer = observe(features)
    expect(usage).not.toHaveBeenCalled()
    expect(observer.getCurrentResult().data).toBeUndefined()
  })

  it('꺼져 있으면 캐시에 값이 있어도 data로 주지 않고 다시 받지도 않는다', async () => {
    qc.setQueryData(keys.conversionUsage, USAGE)
    const observer = observe(OFF)
    expect(observer.getCurrentResult().data).toBeUndefined()
    await qc.invalidateQueries({ queryKey: keys.conversionUsage })
    expect(usage).not.toHaveBeenCalled()
  })

  it('켜져 있으면 사용량을 받는다', async () => {
    const observer = observe(ON)
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(USAGE))
    expect(usage).toHaveBeenCalledTimes(1)
  })

  it('세션 중에 꺼지면 같은 관찰자의 data도 바로 사라진다', async () => {
    const observer = observe(ON)
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(USAGE))
    observer.setOptions(conversionUsageOptions(OFF))
    expect(observer.getCurrentResult().data).toBeUndefined()
  })
})

describe('변환 시작·확정·취소 뒤 사용량 다시 받기', () => {
  let qc: QueryClient
  const stale = () => qc.getQueryState(keys.conversionUsage)?.isInvalidated
  beforeEach(() => {
    qc = new QueryClient()
    qc.setQueryData(keys.conversionUsage, USAGE)
    for (const fn of [
      startConversion,
      uploadSourceFile,
      deleteSourceFile,
      confirmConversion,
      cancelConversion,
    ])
      vi.mocked(fn).mockReset()
    vi.mocked(uploadSourceFile).mockResolvedValue({ fileId: 'f1' } as never)
  })
  afterEach(() => qc.clear())

  const start = (handwritten?: boolean) =>
    new MutationObserver(qc, startConversionFromFileOptions(qc)).mutate({
      file: new Blob(['x']),
      idempotencyKey: 'k1',
      handwritten,
    })

  it('시작하면 handwritten을 그대로 넘기고 사용량을 무효로 한다', async () => {
    vi.mocked(startConversion).mockResolvedValue({ id: 'c1' } as never)
    expect(stale()).toBe(false)
    await start(true)
    expect(startConversion).toHaveBeenCalledWith('f1', 'k1', true)
    expect(stale()).toBe(true)
  })

  it('한도 오류로 시작하지 못해도 사용량을 다시 받고 올린 원본을 지운다', async () => {
    vi.mocked(startConversion).mockRejectedValue(
      new ApiError('CONVERSION_PAGE_LIMIT_EXCEEDED', '한도', 409),
    )
    vi.mocked(deleteSourceFile).mockResolvedValue(undefined)
    await expect(start(true)).rejects.toMatchObject({ code: 'CONVERSION_PAGE_LIMIT_EXCEEDED' })
    expect(deleteSourceFile).toHaveBeenCalledWith('f1')
    expect(stale()).toBe(true)
  })

  it('확정·취소해도 사용량을 무효로 한다', async () => {
    vi.mocked(confirmConversion).mockResolvedValue({ noteId: 'n1' } as never)
    await new MutationObserver(qc, confirmConversionOptions(qc)).mutate({
      conversionId: 'c1',
      input: {} as never,
    })
    expect(stale()).toBe(true)
    qc.setQueryData(keys.conversionUsage, USAGE)
    expect(stale()).toBe(false)
    vi.mocked(cancelConversion).mockResolvedValue(undefined)
    await new MutationObserver(qc, cancelConversionOptions(qc)).mutate('c1')
    expect(stale()).toBe(true)
  })

  it('플래그가 꺼져 쿼리가 없으면 무효로 해도 요청이 나가지 않는다', async () => {
    vi.mocked(startConversion).mockResolvedValue({ id: 'c1' } as never)
    const observer = new QueryObserver(qc, conversionUsageOptions(OFF))
    const unsubscribe = observer.subscribe(() => {})
    await start()
    expect(startConversion).toHaveBeenCalledWith('f1', 'k1', undefined)
    expect(usage).not.toHaveBeenCalled()
    unsubscribe()
  })
})
