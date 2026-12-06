import { describe, expect, it } from 'vitest'
import {
  ApiError,
  type ConversionJob,
  type ConversionResult,
  type ConversionUsage,
} from '../../api'
import {
  handwritingOffer,
  isHandwritingGone,
  pageLimitHit,
  pageLimitLine,
  pdfFailure,
  pdfPhase,
  pdfProgressLine,
  pdfUnsupportedLine,
  pdfUploadErrorMessage,
  remainingPages,
  remainingPagesLine,
  resetDayLabel,
  PDF_UNSUPPORTED_LINE,
  PDF_UNSUPPORTED_LINE_HANDWRITING,
  type PdfFlowState,
} from './pdfImport'

// 필기 변환 (docs #73, 팀 확인 전 제안)의 올리기·진행 로직

const err = (code: string, status: number, details?: Record<string, unknown>) =>
  new ApiError(code as never, '서버 문구', status, details)

const usage = (change: Partial<ConversionUsage> = {}): ConversionUsage => ({
  usedPages: 150,
  pendingPages: 20,
  limitPages: 200,
  resetAt: '2026-12-31T15:00:00Z',
  externalProvider: 'google',
  ...change,
})

describe('남은 쪽 수', () => {
  it('한도 - 쓴 쪽 - 잡아 둔 쪽이고 0 미만은 0이다', () => {
    expect(remainingPages(usage())).toBe(30)
    expect(remainingPages(usage({ usedPages: 190, pendingPages: 30 }))).toBe(0)
    expect(remainingPages(usage({ usedPages: 0, pendingPages: 0 }))).toBe(200)
  })

  it('한도가 0이면 한도 없음이라 남은 쪽 수가 없다', () => {
    expect(remainingPages(usage({ limitPages: 0 }))).toBeNull()
    expect(remainingPagesLine({ remainingPages: null })).toBeNull()
    expect(remainingPagesLine({ remainingPages: 30 })).toBe('이번 달 남은 쪽은 30쪽입니다.')
    expect(remainingPagesLine({ remainingPages: 0 })).toBe('이번 달 남은 쪽은 0쪽입니다.')
  })
})

describe('질문을 보일지', () => {
  it('플래그가 켜져 있고 externalProvider가 있을 때만 묻는다', () => {
    expect(handwritingOffer(true, usage())).toEqual({
      provider: 'google',
      remainingPages: 30,
      resetAt: '2026-12-31T15:00:00Z',
    })
    expect(handwritingOffer(true, usage({ limitPages: 0 }))?.remainingPages).toBeNull()
  })

  it('꺼져 있거나 사용량을 못 받았거나 externalProvider가 없으면 묻지 않는다', () => {
    expect(handwritingOffer(false, usage())).toBeNull()
    expect(handwritingOffer(true, undefined)).toBeNull()
    expect(handwritingOffer(true, usage({ externalProvider: undefined }))).toBeNull()
    expect(handwritingOffer(true, usage({ externalProvider: '  ' }))).toBeNull()
  })
})

describe('고정 문구 고르기', () => {
  it('묻지 않는 계정은 지금 문구 그대로이고, 묻는 계정은 스캔한 인쇄물만 지원하지 않는다고 적는다', () => {
    expect(pdfUnsupportedLine(false)).toBe(
      '손글씨나 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다.',
    )
    expect(pdfUnsupportedLine(false)).toBe(PDF_UNSUPPORTED_LINE)
    expect(pdfUnsupportedLine(true)).toBe(PDF_UNSUPPORTED_LINE_HANDWRITING)
    expect(PDF_UNSUPPORTED_LINE_HANDWRITING).not.toContain('손글씨')
    expect(PDF_UNSUPPORTED_LINE_HANDWRITING).toContain('스캔')
  })
})

describe('쪽 수 한도 오류', () => {
  const details = {
    usedPages: 150,
    pendingPages: 20,
    limitPages: 200,
    requestedPages: 45,
    resetAt: '2026-12-31T15:00:00Z',
  }

  it('다시 채워지는 날은 서울 기준 날짜다', () => {
    expect(resetDayLabel('2026-12-31T15:00:00Z')).toBe('1월 1일')
    expect(resetDayLabel('2026-05-31T14:59:59Z')).toBe('5월 31일')
    expect(resetDayLabel('나중')).toBeNull()
  })

  it('details에서 남은 쪽 수와 이 파일의 쪽 수를 읽어 한 줄로 알린다', () => {
    const hit = pageLimitHit(err('CONVERSION_PAGE_LIMIT_EXCEEDED', 409, details))
    expect(hit).toEqual({ requestedPages: 45, remainingPages: 30, resetAt: details.resetAt })
    expect(pageLimitLine(hit!)).toBe(
      '남은 쪽은 30쪽인데 이 파일은 45쪽입니다. 1월 1일에 다시 채워집니다.',
    )
    expect(pdfUploadErrorMessage(err('CONVERSION_PAGE_LIMIT_EXCEEDED', 409, details), true)).toBe(
      pageLimitLine(hit!),
    )
  })

  it('details가 계약 모양이 아니면 숫자 없이 알린다', () => {
    const bad = err('CONVERSION_PAGE_LIMIT_EXCEEDED', 409, { usedPages: 1 })
    expect(pageLimitHit(bad)).toBeNull()
    expect(pdfUploadErrorMessage(bad, true)).toBe(
      '이번 달 남은 쪽을 넘는 파일입니다. 다음 달에 다시 시도해 주세요.',
    )
    expect(pageLimitHit(err('CONVERSION_CONFLICT', 409, details))).toBeNull()
    expect(pageLimitHit(new Error('x'))).toBeNull()
  })

  it('필기 변환이 그 사이 꺼졌으면(400, field handwritten) 알아본다', () => {
    const off = err('VALIDATION_FAILED', 400, {
      fields: [{ field: 'handwritten', reason: 'invalid' }],
    })
    expect(isHandwritingGone(off)).toBe(true)
    expect(pdfUploadErrorMessage(off, true)).toBe('필기 변환을 더는 쓸 수 없습니다.')
    expect(
      isHandwritingGone(
        err('VALIDATION_FAILED', 400, { fields: [{ field: 'file', reason: 'x' }] }),
      ),
    ).toBe(false)
    expect(isHandwritingGone(err('VALIDATION_FAILED', 400))).toBe(false)
    expect(isHandwritingGone(err('NOT_FOUND', 404))).toBe(false)
  })

  it('503은 필기로 시작했을 때만 필기 변환을 쓸 수 없다고 말하고, 아니면 지금 문구 그대로다', () => {
    const unavailable = err('CONVERSION_UNAVAILABLE', 503)
    expect(pdfUploadErrorMessage(unavailable, true)).toContain('지금은 필기 변환을 쓸 수 없습니다')
    expect(pdfUploadErrorMessage(unavailable)).toBe(
      '지금은 PDF를 가져올 수 없습니다. 잠시 뒤 다시 시도해 주세요.',
    )
    expect(pdfUploadErrorMessage(unavailable, false)).toBe(pdfUploadErrorMessage(unavailable))
  })

  it('필기 여부와 상관없는 오류 문구는 그대로다', () => {
    for (const code of ['UPLOAD_LIMIT_EXCEEDED', 'UNSUPPORTED_FILE_TYPE', 'NETWORK_ERROR']) {
      expect(pdfUploadErrorMessage(err(code, 400), true)).toBe(
        pdfUploadErrorMessage(err(code, 400)),
      )
    }
  })
})

describe('진행 문구', () => {
  it('"20쪽 중 7쪽 변환함"처럼 쪽 단위로 적는다', () => {
    expect(pdfProgressLine({ totalPages: 20, finishedPages: 7 })).toBe('20쪽 중 7쪽 변환함')
    expect(pdfProgressLine({ totalPages: 20, finishedPages: 0 })).toBe('20쪽 중 0쪽 변환함')
  })

  it('끝난 쪽이 전체를 넘거나 음수여도 범위 안으로 맞추고, 쪽 수를 모르면 적지 않는다', () => {
    expect(pdfProgressLine({ totalPages: 3, finishedPages: 9 })).toBe('3쪽 중 3쪽 변환함')
    expect(pdfProgressLine({ totalPages: 3, finishedPages: -1 })).toBe('3쪽 중 0쪽 변환함')
    expect(pdfProgressLine(undefined)).toBeNull()
    expect(pdfProgressLine({ totalPages: 0, finishedPages: 0 })).toBeNull()
  })
})

describe('실패 안내', () => {
  const failed = (errorCode: string | null, handwritten?: boolean) => ({
    status: 'failed' as const,
    errorCode,
    ...(handwritten !== undefined && { handwritten }),
  })

  it('글자 층 작업의 NO_TEXT는 필기 여부를 묻지 않았으면 지금 문구 그대로다', () => {
    expect(pdfFailure(failed('NO_TEXT'))).toEqual({
      title: '글자를 읽을 수 없는 파일입니다',
      description:
        '손글씨나 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다. 글자를 선택할 수 있는 PDF를 올려 주세요.',
    })
    expect(pdfFailure(failed('NO_TEXT'), false)).toEqual(pdfFailure(failed('NO_TEXT')))
  })

  it('필기 여부를 물은 창의 글자 층 작업은 손글씨를 지원하지 않는다고 하지 않고 "있음"을 안내한다', () => {
    const { description } = pdfFailure(failed('NO_TEXT'), true)
    expect(description).not.toContain('손글씨나')
    expect(description).toContain('"있음"')
  })

  it('필기로 시작한 작업의 NO_TEXT는 글자를 선택할 수 있는 PDF를 올리라고 하지 않는다', () => {
    for (const offered of [false, true]) {
      const { description } = pdfFailure(failed('NO_TEXT', true), offered)
      expect(description).toBe('모든 쪽에서 글을 찾지 못했습니다. 파일을 확인해 다시 올려 주세요.')
      expect(description).not.toContain('글자를 선택')
      expect(description).not.toContain('지원하지 않습니다')
    }
  })

  it('필기 작업의 나머지 실패 코드는 글자 층 작업과 같은 안내다', () => {
    for (const code of [
      'TEXT_LIMIT',
      'TIMEOUT',
      'UNAVAILABLE',
      'CONVERSION_FAILED',
      'INVALID_OUTPUT',
    ]) {
      expect(pdfFailure(failed(code, true), true)).toEqual(pdfFailure(failed(code)))
    }
    expect(pdfFailure({ status: 'cancelled', errorCode: null, handwritten: true }).title).toBe(
      '변환이 취소되었습니다',
    )
  })
})

describe('단계 정하기: 필기 변환 작업', () => {
  const job = (change: Partial<ConversionJob>): ConversionJob => ({
    id: 'c1',
    fileId: 'f1',
    status: 'running',
    conversionRevision: 1,
    resultRevision: null,
    errorCode: null,
    ...change,
  })
  const result: ConversionResult = {
    conversionId: 'c1',
    resultRevision: 1,
    markdown: '글',
    markdownSha256: 'a'.repeat(64),
    pages: [{ page: 1, status: 'converted', errorCode: null }],
  }
  const flow = (data: ConversionJob, change: Partial<PdfFlowState> = {}): PdfFlowState => ({
    uploading: false,
    uploadError: null,
    conversionId: 'c1',
    job: { data, error: null },
    result: { data: undefined, error: null },
    done: null,
    ...change,
  })
  const progress = { totalPages: 20, finishedPages: 7 }

  it('필기 작업은 진행을 실어 보내고 글자 층 작업은 지금과 같다', () => {
    expect(pdfPhase(flow(job({ handwritten: true, progress })))).toEqual({
      kind: 'converting',
      status: 'running',
      progress,
    })
    expect(pdfPhase(flow(job({ handwritten: true, progress, status: 'queued' })))).toEqual({
      kind: 'converting',
      status: 'queued',
      progress,
    })
    expect(pdfPhase(flow(job({})))).toEqual({ kind: 'converting', status: 'running' })
    // 글자 층 작업에 progress가 와도(계약에 없다) 쪽 단위로 보이지 않는다
    expect(pdfPhase(flow(job({ progress })))).toEqual({ kind: 'converting', status: 'running' })
    // 필기 작업이어도 progress가 없으면 지금과 같다
    expect(pdfPhase(flow(job({ handwritten: true })))).toEqual({
      kind: 'converting',
      status: 'running',
    })
  })

  it('확인 단계에는 필기로 시작한 작업인지만 넘기고 글자 층 작업은 지금과 같다', () => {
    const done = { result: { data: result, error: null } }
    expect(
      pdfPhase(flow(job({ status: 'succeeded', resultRevision: 1, handwritten: true }), done)),
    ).toEqual({ kind: 'review', result, handwritten: true })
    expect(pdfPhase(flow(job({ status: 'succeeded', resultRevision: 1 }), done))).toEqual({
      kind: 'review',
      result,
    })
  })

  it('실패 안내는 필기로 시작했는지와 필기 여부를 물었는지를 따른다', () => {
    const failedJob = job({ status: 'failed', errorCode: 'NO_TEXT' })
    expect(pdfPhase(flow(failedJob))).toMatchObject({
      failure: { description: expect.stringContaining('손글씨나 스캔한 PDF') },
    })
    expect(pdfPhase(flow(failedJob, { handwritingOffered: true }))).toMatchObject({
      failure: { description: expect.stringContaining('"있음"') },
    })
    expect(pdfPhase(flow({ ...failedJob, handwritten: true }))).toMatchObject({
      failure: { description: expect.stringContaining('모든 쪽에서 글을 찾지 못했습니다') },
    })
  })
})
