import { describe, expect, it } from 'vitest'
import {
  ApiError,
  type ConversionJob,
  type ConversionResult,
  type ConversionUsage,
} from '../../api'
import {
  countUnknownMarks,
  groupPages,
  groupUnknownRegions,
  handwritingOffer,
  isSideBySideReview,
  nextUnknownMark,
  pageProblemNotice,
  pagerKeyTarget,
  pagerLabel,
  pageRunLabel,
  isPdfSource,
  pdfViewerMode,
  closeConfirmation,
  handwritingExhausted,
  sourcePageCount,
  sourcePageUrl,
  stepPage,
  unknownRegionsLabel,
  isHandwritingGone,
  pageLimitHit,
  pageLimitSummary,
  pageResetLine,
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
    // 남은 쪽이 없으면 다시 채워지는 날과 함께 알린다 (날을 모르면 앞 문장만)
    expect(remainingPagesLine({ remainingPages: 0, resetAt: '2026-12-31T15:00:00Z' })).toBe(
      '이번 달 남은 쪽이 없습니다. 1월 1일에 다시 채워집니다.',
    )
    expect(remainingPagesLine({ remainingPages: 0 })).toBe('이번 달 남은 쪽이 없습니다.')
  })

  it('남은 쪽이 없으면 "있음"으로 올리지 못한다. 한도가 없거나 "없음"이면 막지 않는다', () => {
    const offer = (remainingPages: number | null) => ({ remainingPages })
    expect(handwritingExhausted(offer(0), true)).toBe(true)
    expect(handwritingExhausted(offer(0), false)).toBe(false)
    expect(handwritingExhausted(offer(1), true)).toBe(false)
    expect(handwritingExhausted(offer(null), true)).toBe(false)
    expect(handwritingExhausted(null, true)).toBe(false)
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
    expect(pageLimitSummary(hit!)).toBe('남은 쪽은 30쪽인데 이 파일은 45쪽입니다.')
    expect(pageResetLine(hit!)).toBe('1월 1일에 다시 채워집니다.')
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
    // 원인(서버 상태·달 예산 소진)을 짐작하지 않는 문장이다
    expect(pdfUploadErrorMessage(unavailable, true)).toBe(
      '지금은 필기 변환을 쓸 수 없습니다. 나중에 다시 시도하거나 "없음"으로 올려 주세요.',
    )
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

// 필기 결과의 확인 단계 (제안서 5.5 "확인")

const row = (
  page: number,
  status: 'converted' | 'failed' | 'unreadable',
  errorCode: string | null = null,
) => ({ page, status, errorCode, route: 'handwriting' as const })

describe('확인: 쪽 설명과 안내', () => {
  it('글자 층 작업은 지금 문구 그대로다', () => {
    const pages = [
      row(1, 'converted'),
      row(2, 'unreadable', 'NO_TEXT'),
      row(3, 'failed', 'UNAVAILABLE'),
    ]
    expect(groupPages(pages).map((r) => pageRunLabel(r))).toEqual([
      '글을 뽑았습니다',
      '글자가 없어 넣지 않았습니다',
      '글을 뽑지 못했습니다',
    ])
    expect(pageProblemNotice(pages)).toBe('글자가 없는 쪽은 넣지 않았습니다.')
  })

  it('필기 작업은 모델이 옮긴 쪽, 빈 쪽, 옮기지 못한 쪽을 나눠 말하고 글자 층이 없다고 하지 않는다', () => {
    const pages = [
      row(1, 'converted'),
      row(2, 'unreadable', 'NO_TEXT'),
      row(3, 'failed', 'UNAVAILABLE'),
    ]
    expect(groupPages(pages).map((r) => pageRunLabel(r, true))).toEqual([
      '모델이 옮겼습니다',
      '빈 쪽이라 넣지 않았습니다',
      '옮기지 못했습니다',
    ])
    const notice = pageProblemNotice(pages, true)
    expect(notice).toBe(
      '옮기지 못한 쪽은 초안에 없습니다. 원본을 보고 채워 주세요. 빈 쪽은 넣지 않았습니다.',
    )
    expect(notice).not.toContain('글자가 없는')
    expect(pageProblemNotice([row(1, 'converted')], true)).toBeNull()
    expect(pageProblemNotice([row(1, 'converted'), row(2, 'failed', 'UNAVAILABLE')], true)).toBe(
      '옮기지 못한 쪽은 초안에 없습니다. 원본을 보고 채워 주세요.',
    )
  })

  it('글자 수 한도를 넘은 쪽은 두 작업 모두 같은 안내다', () => {
    const pages = [row(1, 'converted'), row(2, 'failed', 'TEXT_LIMIT')]
    expect(pageProblemNotice(pages, true)).toBe(pageProblemNotice(pages))
    expect(pageRunLabel(groupPages(pages)[1], true)).toBe('글자 수 한도를 넘어 넣지 못했습니다')
  })
})

describe('확인: 쪽 넘기기', () => {
  it('쪽 수는 가장 큰 쪽 번호다', () => {
    expect(sourcePageCount([{ page: 2 }, { page: 6 }, { page: 1 }])).toBe(6)
    expect(sourcePageCount([])).toBe(1)
  })

  it('넘겨도 1쪽과 마지막 쪽을 벗어나지 않는다', () => {
    expect(stepPage(3, 1, 6)).toBe(4)
    expect(stepPage(6, 1, 6)).toBe(6)
    expect(stepPage(1, -1, 6)).toBe(1)
    expect(pagerLabel(3, 20)).toBe('3 / 20쪽')
  })

  it('←·→·PageUp·PageDown·Home·End로 넘기고 다른 키는 받지 않는다', () => {
    expect(pagerKeyTarget('ArrowRight', 2, 6)).toBe(3)
    expect(pagerKeyTarget('PageDown', 6, 6)).toBe(6)
    expect(pagerKeyTarget('ArrowLeft', 2, 6)).toBe(1)
    expect(pagerKeyTarget('PageUp', 1, 6)).toBe(1)
    expect(pagerKeyTarget('Home', 4, 6)).toBe(1)
    expect(pagerKeyTarget('End', 4, 6)).toBe(6)
    expect(pagerKeyTarget('Enter', 4, 6)).toBeNull()
    expect(pagerKeyTarget('a', 4, 6)).toBeNull()
  })

  it('PDF는 #page=N으로 그 쪽을 연다', () => {
    expect(sourcePageUrl('blob:http://x/abc', 4)).toBe('blob:http://x/abc#page=4&navpanes=0')
  })

  it('넓은 창은 필기 결과의 확인 단계에서만 쓴다', () => {
    const result = {} as ConversionResult
    expect(isSideBySideReview({ kind: 'review', result, handwritten: true })).toBe(true)
    expect(isSideBySideReview({ kind: 'review', result })).toBe(false)
    expect(isSideBySideReview({ kind: 'loadingResult' })).toBe(false)
  })
})

describe('확인: 읽지 못한 곳', () => {
  it('쪽 순서로 묶고 쪽 안에서는 온 순서를 지킨다. 빈 hint는 없는 것으로 본다', () => {
    const groups = groupUnknownRegions(
      [
        { page: 4, reason: '흐림', hint: '' },
        { page: 1, reason: '흘려 씀', hint: ' 오른쪽 여백 ' },
        { page: 4, reason: '잘림' },
        { page: 1, reason: '겹쳐 씀', hint: '둘째 줄' },
      ],
      6,
    )
    expect(groups).toEqual([
      {
        page: 1,
        items: [
          { reason: '흘려 씀', hint: '오른쪽 여백' },
          { reason: '겹쳐 씀', hint: '둘째 줄' },
        ],
      },
      {
        page: 4,
        items: [
          { reason: '흐림', hint: null },
          { reason: '잘림', hint: null },
        ],
      },
    ])
    expect(groupUnknownRegions(undefined, 6)).toEqual([])
    expect(unknownRegionsLabel(3)).toBe('읽지 못한 곳 3곳')
  })

  it('모델이 낸 목록이라 모양이 틀린 항목은 버리고 쪽 번호는 1~총 쪽 수로 자른다', () => {
    const groups = groupUnknownRegions(
      [
        null,
        '흐림',
        { reason: '쪽 없음' },
        { page: '2', reason: '쪽이 글' },
        { page: Number.NaN, reason: '쪽이 NaN' },
        { page: 2 },
        { page: 2, reason: 3 },
        { page: 2, reason: '설명이 숫자', hint: 7 },
        { page: 2, reason: '  ', hint: '' },
        { page: 2, reason: '설명이 null', hint: null },
        { page: 0, reason: '앞으로 넘침' },
        { page: 99, reason: '뒤로 넘침' },
        { page: 2.7, reason: '소수' },
      ],
      4,
    )
    expect(groups).toEqual([
      { page: 1, items: [{ reason: '앞으로 넘침', hint: null }] },
      {
        page: 2,
        items: [
          { reason: '설명이 null', hint: null },
          { reason: '소수', hint: null },
        ],
      },
      { page: 4, items: [{ reason: '뒤로 넘침', hint: null }] },
    ])
    expect(groupUnknownRegions({ page: 1, reason: '배열 아님' }, 4)).toEqual([])
    expect(groupUnknownRegions('목록', 4)).toEqual([])
  })

  it('초안의 [읽지 못함] 표시를 세고, 커서 뒤의 다음 표시를 찾되 끝에 닿으면 처음으로 돌아간다', () => {
    const text = '가 [읽지 못함] 나\n\n$f(x) = \\text{[읽지 못함]}$'
    expect(countUnknownMarks(text)).toBe(2)
    expect(countUnknownMarks('없음')).toBe(0)
    const first = nextUnknownMark(text, 0)
    expect(first && text.slice(first.start, first.end)).toBe('[읽지 못함]')
    const second = nextUnknownMark(text, first!.end)
    expect(second!.start).toBeGreaterThan(first!.start)
    expect(text.slice(second!.start - 6, second!.start)).toBe('\\text{')
    expect(nextUnknownMark(text, second!.end)).toEqual(first)
    expect(nextUnknownMark('표시 없음', 0)).toBeNull()
  })
})

describe('확인: 원본 형식과 브라우저', () => {
  const bytes = (...b: number[]) => new Uint8Array(b)
  it('처음 몇 바이트로 PDF만 통과시키고 그 밖의 형식은 그리지 않는다', () => {
    expect(isPdfSource(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true)
    expect(isPdfSource(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(false)
    expect(isPdfSource(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(false)
    expect(isPdfSource(new TextEncoder().encode('<html>'))).toBe(false)
    expect(isPdfSource(bytes())).toBe(false)
  })

  const CHROME =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36'
  const SAFARI =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
  const FIREFOX =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0; rv:140.0) Gecko/20100101 Firefox/140.0'
  const CHROME_IOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1'

  it('내장 PDF 보기가 없으면 원본을 그리지 않는다', () => {
    expect(pdfViewerMode({ pdfViewerEnabled: false, userAgent: CHROME })).toBe('none')
    expect(pdfViewerMode(undefined)).toBe('none')
    // 속성이 없는 옛 브라우저: Chromium 계열이 아니면 그리지 않는다
    expect(pdfViewerMode({ userAgent: SAFARI })).toBe('none')
  })

  it('Chromium 계열만 쪽을 넘기고, 그 밖의 브라우저는 PDF 한 벌만 띄운다', () => {
    expect(pdfViewerMode({ pdfViewerEnabled: true, userAgent: CHROME })).toBe('paged')
    expect(
      pdfViewerMode({
        pdfViewerEnabled: true,
        userAgent: SAFARI,
        userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Google Chrome' }] },
      }),
    ).toBe('paged')
    expect(
      pdfViewerMode({ pdfViewerEnabled: true, userAgent: CHROME, userAgentData: { brands: [] } }),
    ).toBe('single')
    expect(pdfViewerMode({ pdfViewerEnabled: true, userAgent: SAFARI })).toBe('single')
    expect(pdfViewerMode({ pdfViewerEnabled: true, userAgent: FIREFOX })).toBe('single')
    expect(pdfViewerMode({ pdfViewerEnabled: true, userAgent: CHROME_IOS })).toBe('single')
  })
})

describe('닫기 전 확인', () => {
  it('필기 작업이 도는 중이거나 확인 단계면 묻고, 글자 층 작업과 다른 단계는 묻지 않는다', () => {
    expect(closeConfirmation('converting', true)?.confirmLabel).toBe('멈추고 닫기')
    expect(closeConfirmation('loadingResult', true)?.confirmLabel).toBe('멈추고 닫기')
    expect(closeConfirmation('review', true)).toEqual({
      title: '노트를 만들지 않고 닫을까요?',
      description:
        '옮긴 글과 고친 내용이 사라지고 올린 원본을 지웁니다. 다시 올리면 이번 달 쪽 수를 다시 씁니다.',
      confirmLabel: '버리고 닫기',
      cancelLabel: '계속 확인',
    })
    for (const kind of ['converting', 'review', 'loadingResult'] as const)
      expect(closeConfirmation(kind, false)).toBeNull()
    for (const kind of ['pick', 'uploading', 'failed', 'pollError', 'done'] as const)
      expect(closeConfirmation(kind, true)).toBeNull()
  })
})
