import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConversionResult } from '../../api'
import { keys } from '../../data/queries'
import {
  PdfImportView,
  PickStep,
  ReviewStep,
  WorkingStep,
  type HandwritingAsk,
} from './PdfImportDialog'
import {
  HANDWRITING_REVIEW_LINE,
  HANDWRITING_REVIEW_TITLE,
  PDF_UNSUPPORTED_LINE,
  PDF_UNSUPPORTED_LINE_HANDWRITING,
  SOURCE_UNAVAILABLE_LINE,
} from './pdfImport'

// 올리기·진행 단계의 필기 변환 화면 (docs #73, 팀 확인 전 제안): 꺼진 계정과 켜진 계정의 마크업 차이를 고정한다

const noop = () => {}
afterEach(() => vi.unstubAllGlobals())

/** 그리는 동안 서버로 나가는 요청이 없어야 한다 */
function stubFetch() {
  const spy = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', spy)
  return spy
}

const html = (node: React.ReactNode) => {
  const spy = stubFetch()
  const out = renderToStaticMarkup(node)
  expect(spy).not.toHaveBeenCalled()
  return out
}

const ask = (change: Partial<HandwritingAsk> = {}): HandwritingAsk => ({
  offer: { provider: 'google', remainingPages: 30, resetAt: '2026-12-31T15:00:00Z' },
  handwritten: false,
  onChange: noop,
  limit: null,
  ...change,
})

const pick = (handwriting?: HandwritingAsk | null, error: string | null = null) =>
  html(
    <PickStep
      picked={{ file: { name: '강의.pdf', size: 4096 } as File, problem: null, trimmed: false }}
      error={error}
      handwriting={handwriting}
      onPick={noop}
      onClearPick={noop}
      onBegin={noop}
      onClose={noop}
    />,
  )

const QUESTION_SECTION = /<section class="[^"]*_ask_\w+">.*?<\/section>/s

describe('올리기: 필기 여부 질문', () => {
  it('꺼진 계정(handwriting 없음·null)은 질문도 안내도 없고 지금과 같은 마크업이다', () => {
    const off = pick()
    expect(pick(null)).toBe(off)
    expect(off).not.toContain('손으로 쓴 내용')
    expect(off).not.toContain('radiogroup')
    expect(off).toContain(PDF_UNSUPPORTED_LINE)
    expect(off).not.toContain(PDF_UNSUPPORTED_LINE_HANDWRITING)
    expect(off).toContain('손글씨나 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다.')
  })

  it('켜진 계정은 버튼 줄을 뺀 내용만 스크롤 영역에 담아 창이 낮아도 버튼 줄이 보인다', () => {
    const on = pick(ask({ handwritten: true }))
    expect(on).toMatch(
      /<div class="_body_\w+">.*<\/div><div class="_actions_\w+">.*글 뽑기<\/button><\/div>$/s,
    )
    expect(pick()).not.toContain('_body_')
  })

  it('켜진 계정의 마크업은 꺼진 계정에 질문 한 덩이를 더하고 고정 문구를 바꾼 것뿐이다', () => {
    const off = pick()
    const on = pick(ask())
    expect(on).toMatch(QUESTION_SECTION)
    expect(
      on
        .replace(QUESTION_SECTION, '')
        // 고른 파일 줄이 눌리지 않게 하는 클래스 하나
        .replace(/ _keepSize_\w+/, '')
        // 버튼 줄을 뺀 내용만 스크롤하는 감싸개 하나 (800px 높이에서도 버튼 줄이 보인다)
        .replace(/<div class="_body_\w+">(.*)<\/div>(<div class="_actions_)/s, '$1$2')
        .replace(PDF_UNSUPPORTED_LINE_HANDWRITING, PDF_UNSUPPORTED_LINE),
    ).toBe(off)
  })

  it('질문과 두 답을 보이고 처음 답은 "없음"이며 전송 안내와 남은 쪽 수는 아직 없다', () => {
    const out = pick(ask())
    expect(out).toContain('손으로 쓴 내용이 있나요?')
    expect(out).toContain('role="radiogroup"')
    expect(out).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>.*?없음/s)
    expect(out).toMatch(/role="radio"[^>]*aria-checked="false"[^>]*>.*?있음/s)
    expect(out).toContain('밖으로 전송하지 않습니다.')
    expect(out).not.toContain('google')
    expect(out).not.toContain('이번 달 남은 쪽')
    expect(out).toContain(PDF_UNSUPPORTED_LINE_HANDWRITING)
    expect(out).not.toContain('손글씨나')
  })

  it('"있음"이면 올리기 전에 외부 회사 이름과 이번 달 남은 쪽 수를 보인다', () => {
    const out = pick(ask({ handwritten: true }))
    expect(out).toMatch(/aria-checked="true"[^>]*>.*?있음/s)
    expect(out).toContain('쪽 이미지가 외부 회사로 전송됩니다')
    expect(out).toContain('전송받는 회사는 google입니다.')
    expect(out).toContain('이번 달 남은 쪽은 30쪽입니다.')
    expect(out).toContain('role="status"')
  })

  it('한도가 없으면(남은 쪽 수 null) 남은 쪽 수를 보이지 않는다', () => {
    const out = pick(
      ask({
        handwritten: true,
        offer: { provider: 'google', remainingPages: null, resetAt: '2026-12-31T15:00:00Z' },
      }),
    )
    expect(out).toContain('전송받는 회사는 google입니다.')
    expect(out).not.toContain('남은 쪽')
  })

  it('쪽 수 한도로 거절당한 파일은 "있음"일 때 남은 쪽과 다시 채워지는 날을 알린다', () => {
    const limit = { requestedPages: 45, remainingPages: 30, resetAt: '2026-12-31T15:00:00Z' }
    const out = pick(ask({ handwritten: true, limit }))
    expect(out).toContain('남은 쪽은 30쪽인데 이 파일은 45쪽입니다.')
    expect(out).toContain('1월 1일에 다시 채워집니다.')
    expect(out).toContain('role="alert"')
    // "없음"이면 알리지 않는다 (글자 층 변환은 쪽 수 한도와 무관하다)
    expect(pick(ask({ handwritten: false, limit }))).not.toContain('이 파일은 45쪽입니다')
  })

  it('색으로 구분하지 않는다: 선택은 아이콘과 글자로 보이고 인라인 색이 없다', () => {
    const out = pick(ask({ handwritten: true }))
    expect(out).not.toMatch(/style="[^"]*color/i)
    expect(out).toContain('Icon/check')
    expect(out).toContain('choiceEmpty')
  })

  it('올리기 오류는 질문 아래에 같은 안내 상자로 보인다', () => {
    const out = pick(ask({ handwritten: true }), '지금은 필기 변환을 쓸 수 없습니다.')
    expect(out).toContain('올리지 못했습니다')
    expect(out.indexOf('손으로 쓴 내용이 있나요?')).toBeLessThan(out.indexOf('올리지 못했습니다'))
  })
})

describe('진행: 쪽 단위', () => {
  const working = (props: Partial<Parameters<typeof WorkingStep>[0]> = {}) =>
    html(<WorkingStep stage="running" onClose={noop} {...props} />)

  it('진행이 없는 작업(글자 층)은 지금과 같은 마크업이다', () => {
    const plain = working()
    expect(working({ progress: undefined })).toBe(plain)
    expect(plain).toContain('뽑는 중')
    expect(plain).not.toContain('progressbar')
    expect(plain).not.toContain('변환함')
  })

  it('필기 작업은 "20쪽 중 7쪽 변환함"과 진행 막대를 보인다', () => {
    const out = working({ progress: { totalPages: 20, finishedPages: 7 } })
    expect(out).toContain('글을 뽑는 중…')
    expect(out).toContain('20쪽 중 7쪽 변환함')
    expect(out).not.toContain('>뽑는 중<')
    expect(out).toContain('role="progressbar"')
    expect(out).toContain('aria-valuemax="20"')
    expect(out).toContain('aria-valuenow="7"')
    expect(out).toContain('scaleX(0.35)')
    expect(out).toContain('창을 닫으면 변환을 멈추고 올린 파일을 지웁니다.')
  })

  it('순서를 기다리는 동안과 올리는 동안에는 쪽 수를 보이지 않는다', () => {
    const progress = { totalPages: 20, finishedPages: 0 }
    for (const stage of ['uploading', 'queued', 'result'] as const) {
      const out = working({ stage, progress })
      expect(out).not.toContain('변환함')
      expect(out).not.toContain('progressbar')
    }
  })

  it('PdfImportView는 변환 단계의 진행을 진행 화면에 넘긴다', () => {
    const props = {
      picked: null,
      fileName: '',
      conversionId: 'c1',
      defaultTopicId: null,
      onPick: noop,
      onClearPick: noop,
      onBegin: noop,
      onClose: noop,
      onRestart: noop,
      onRetryStatus: noop,
      onCreated: noop,
      onConfirmingChange: noop,
      onMaybeCreated: noop,
      onOpenNote: noop,
    }
    const out = html(
      <PdfImportView
        {...props}
        phase={{
          kind: 'converting',
          status: 'running',
          progress: { totalPages: 12, finishedPages: 5 },
        }}
      />,
    )
    expect(out).toContain('12쪽 중 5쪽 변환함')
    const plain = html(
      <PdfImportView {...props} phase={{ kind: 'converting', status: 'running' }} />,
    )
    expect(plain).not.toContain('변환함')
  })

  it('PdfImportView는 고르기 단계에 질문을 넘긴다', () => {
    const out = html(
      <PdfImportView
        phase={{ kind: 'pick', error: null }}
        picked={null}
        fileName=""
        conversionId={null}
        defaultTopicId={null}
        handwriting={ask()}
        onPick={noop}
        onClearPick={noop}
        onBegin={noop}
        onClose={noop}
        onRestart={noop}
        onRetryStatus={noop}
        onCreated={noop}
        onConfirmingChange={noop}
        onMaybeCreated={noop}
        onOpenNote={noop}
      />,
    )
    expect(out).toContain('손으로 쓴 내용이 있나요?')
  })
})

describe('확인: 필기 결과', () => {
  const topics = { topics: [], unassignedNoteCount: 0 }
  const result = (change: Partial<ConversionResult> = {}): ConversionResult => ({
    conversionId: 'c1',
    resultRevision: 1,
    markdown: '1쪽 글 [읽지 못함]\n\n4쪽 글 \\text{[읽지 못함]}',
    markdownSha256: 'a'.repeat(64),
    pages: [1, 2, 3, 4, 5, 6].map((page) =>
      page === 3
        ? {
            page,
            status: 'failed' as const,
            errorCode: 'UNAVAILABLE',
            route: 'handwriting' as const,
          }
        : { page, status: 'converted' as const, errorCode: null, route: 'handwriting' as const },
    ),
    unknownRegions: [
      { page: 4, reason: '흐림' },
      { page: 1, reason: '흘려 씀', hint: '오른쪽 여백 필기의 첫 줄' },
    ],
    ...change,
  })
  const review = (props: Partial<Parameters<typeof ReviewStep>[0]> = {}) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(keys.topics, topics)
    return html(
      <QueryClientProvider client={qc}>
        <ReviewStep
          result={result()}
          conversionId="c1"
          fileName="필기.pdf"
          defaultTopicId={null}
          onClose={noop}
          onCreated={noop}
          onConfirmingChange={noop}
          onMaybeCreated={noop}
          pdfViewer="paged"
          {...props}
        />
      </QueryClientProvider>,
    )
  }

  it('글자 층 결과는 원본 id가 있어도 지금과 같은 마크업이고 원본을 받지 않는다', () => {
    // 글자 층 결과: route가 없고 읽지 못한 곳은 빈 배열이다
    const textLayer = result({
      pages: result().pages.map(({ page, status, errorCode }) => ({ page, status, errorCode })),
      unknownRegions: [],
    })
    const plain = review({ result: textLayer })
    expect(
      review({
        result: textLayer,
        fileId: 'f1',
        handwritten: false,
      }),
    ).toBe(plain)
    expect(plain).not.toContain(HANDWRITING_REVIEW_TITLE)
    expect(plain).not.toContain('원본')
    expect(plain).not.toContain('읽지 못한 곳')
    expect(plain).not.toContain('_compare_')
    expect(plain).toContain('글자가 없는 쪽은 넣지 않았습니다.')
  })

  it('위쪽에 모델이 옮긴 글이라는 안내와 확인하지 않고 만들면 틀린 글이 남는다는 한계를 적는다', () => {
    const out = review({ fileId: 'f1', handwritten: true })
    expect(out).toContain(HANDWRITING_REVIEW_TITLE)
    expect(out).toContain(HANDWRITING_REVIEW_LINE)
    expect(out.indexOf(HANDWRITING_REVIEW_TITLE)).toBeLessThan(out.indexOf('6쪽 중 5쪽'))
    expect(out).toContain('모델이 옮겼습니다')
    expect(out).toContain('옮기지 못한 쪽은 초안에 없습니다. 원본을 보고 채워 주세요.')
    expect(out).not.toContain('글자가 없는 쪽')
  })

  it('원본과 초안을 나란히 두고 쪽 넘기기를 보인다 (원본은 받는 동안 한 줄로 알린다)', () => {
    const out = review({ fileId: 'f1', handwritten: true })
    expect(out).toMatch(/_compare_\w+"><section[^>]*aria-labelledby="pdf-source-label"/)
    expect(out).toContain('원본을 불러오는 중…')
    expect(out).toContain('role="group" aria-label="원본 쪽 넘기기"')
    expect(out).toContain('1 / 6쪽')
    expect(out).toMatch(
      /aria-label="이전 쪽"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*aria-label="이전 쪽"/,
    )
    expect(out).not.toMatch(/aria-label="다음 쪽"[^>]*aria-disabled/)
    expect(out).toContain('1쪽: 모델이 옮겼습니다')
    expect(out).toMatch(/<textarea[^>]*class="[^"]*_draft_/)
  })

  it('읽지 못한 곳을 쪽 순서로 이유와 자리 설명과 함께 보이고, 초안의 표시 수와 다음 표시 선택을 둔다', () => {
    const out = review({ fileId: 'f1', handwritten: true })
    expect(out).toContain('읽지 못한 곳 2곳')
    const first = out.indexOf('흘려 씀')
    expect(first).toBeGreaterThan(-1)
    expect(first).toBeLessThan(out.indexOf('흐림'))
    expect(out).toContain('오른쪽 여백 필기의 첫 줄')
    expect(out).toMatch(/aria-current="page"[^>]*>.*?1쪽.*?흘려 씀/s)
    expect(out).toContain('다음 [읽지 못함] 선택')
    expect(out).toContain('· [읽지 못함] 2곳')
  })

  it('읽지 못한 곳이 없고 표시도 없으면 목록과 선택 버튼이 없다', () => {
    const out = review({
      fileId: 'f1',
      handwritten: true,
      result: result({ unknownRegions: [], markdown: '깨끗한 글' }),
    })
    expect(out).not.toContain('읽지 못한 곳')
    expect(out).not.toContain('선택</button>')
  })

  it('원본 id가 없으면 원본 칸 없이 초안만 보이고 한 줄로 알린다', () => {
    const out = review({ fileId: null, handwritten: true })
    expect(out).toContain(SOURCE_UNAVAILABLE_LINE)
    expect(out).toContain('data-source="none"')
    expect(out).not.toContain('pdf-source-label')
    expect(out).toContain('id="pdf-import-text"')
  })

  it('한 쪽짜리 원본(사진)은 쪽 넘기기를 보이지 않는다', () => {
    const out = review({
      fileId: 'f1',
      handwritten: true,
      result: result({
        pages: [{ page: 1, status: 'converted', errorCode: null, route: 'handwriting' }],
      }),
    })
    expect(out).not.toContain('원본 쪽 넘기기')
  })

  it('색으로 구분하지 않는다: 인라인 색이 없고 상태는 글자로 적는다', () => {
    const out = review({ fileId: 'f1', handwritten: true })
    expect(out).not.toMatch(/style="[^"]*color/i)
  })

  it('PdfImportView는 필기 결과의 확인 단계에 원본 id와 필기 여부를 넘긴다', () => {
    // 이 브라우저는 Chromium 계열이고 내장 PDF 보기가 있다
    vi.stubGlobal('navigator', {
      pdfViewerEnabled: true,
      userAgent:
        'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
    })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(keys.topics, topics)
    const view = (handwritten?: true) =>
      html(
        <QueryClientProvider client={qc}>
          <PdfImportView
            phase={{ kind: 'review', result: result(), ...(handwritten && { handwritten }) }}
            picked={null}
            fileName="필기.pdf"
            conversionId="c1"
            fileId="f1"
            defaultTopicId={null}
            onPick={noop}
            onClearPick={noop}
            onBegin={noop}
            onClose={noop}
            onRestart={noop}
            onRetryStatus={noop}
            onCreated={noop}
            onConfirmingChange={noop}
            onMaybeCreated={noop}
            onOpenNote={noop}
          />
        </QueryClientProvider>,
      )
    expect(view(true)).toContain('원본 쪽 넘기기')
    expect(view()).not.toContain('원본')
  })
})

describe('확인: 브라우저와 모델 출력', () => {
  const topics = { topics: [], unassignedNoteCount: 0 }
  const base: ConversionResult = {
    conversionId: 'c1',
    resultRevision: 1,
    markdown: '1쪽 글 [읽지 못함]',
    markdownSha256: 'a'.repeat(64),
    pages: [1, 2, 3].map((page) => ({
      page,
      status: 'converted' as const,
      errorCode: null,
      route: 'handwriting' as const,
    })),
    unknownRegions: [{ page: 2, reason: '흐림', hint: '둘째 줄' }],
  }
  const review = (props: Partial<Parameters<typeof ReviewStep>[0]> = {}) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(keys.topics, topics)
    return html(
      <QueryClientProvider client={qc}>
        <ReviewStep
          result={base}
          conversionId="c1"
          fileId="f1"
          handwritten
          fileName="필기.pdf"
          defaultTopicId={null}
          onClose={noop}
          onCreated={noop}
          onConfirmingChange={noop}
          onMaybeCreated={noop}
          {...props}
        />
      </QueryClientProvider>,
    )
  }

  it('쪽을 여는지 모르는 브라우저(single)는 쪽 넘기기와 쪽 상태 줄이 없고, 읽지 못한 곳의 쪽은 글자로만 남는다', () => {
    const out = review({ pdfViewer: 'single' })
    expect(out).toContain('pdf-source-label')
    expect(out).not.toContain('원본 쪽 넘기기')
    expect(out).not.toContain('1쪽: 모델이 옮겼습니다')
    expect(out).toContain('읽지 못한 곳 1곳')
    expect(out).toMatch(/<li><div class="[^"]*_unknownItem_\w+"><span[^>]*>2쪽<\/span>/)
    expect(out).not.toContain('aria-current')
  })

  it('내장 PDF 보기가 없는 브라우저(none)는 원본 칸 없이 초안만 보이고 읽지 못한 곳은 글자로만 남는다', () => {
    const out = review({ pdfViewer: 'none' })
    expect(out).toContain(SOURCE_UNAVAILABLE_LINE)
    expect(out).not.toContain('pdf-source-label')
    expect(out).not.toMatch(/<button[^>]*_unknownItem_/)
  })

  it('모양이 틀린 읽지 못한 곳 항목이 와도 화면이 죽지 않고 그 항목만 버린다', () => {
    const out = review({
      pdfViewer: 'paged',
      result: {
        ...base,
        unknownRegions: [
          null,
          { page: '2', reason: '흐림' },
          { page: 2, reason: 3 },
          { page: 40, reason: '잘림', hint: '아래 여백' },
        ] as unknown as ConversionResult['unknownRegions'],
      },
    })
    expect(out).toContain('읽지 못한 곳 1곳')
    expect(out).toMatch(/3쪽<\/span><span[^>]*>잘림/)
  })
})

describe('올리기: 키보드와 남은 쪽', () => {
  it('고른 답만 탭 순서에 있고, 라디오 묶음만 질문 이름을 갖는다', () => {
    const out = pick(ask())
    expect(out).toMatch(/role="radio" aria-checked="true" tabindex="0"/)
    expect(out).toMatch(/role="radio" aria-checked="false" tabindex="-1"/)
    expect(out.match(/aria-labelledby="pdf-handwriting-label"/g)).toHaveLength(1)
  })

  it('남은 쪽이 없으면 "있음"일 때 글 뽑기를 막고 다시 채워지는 날을 한 줄로 알린다', () => {
    const empty = ask({
      handwritten: true,
      offer: { provider: 'google', remainingPages: 0, resetAt: '2026-12-31T15:00:00Z' },
    })
    const out = pick(empty)
    expect(out).toContain('이번 달 남은 쪽이 없습니다. 1월 1일에 다시 채워집니다.')
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>글 뽑기<\/button>/)
    // "없음"이면 막지 않는다
    expect(pick({ ...empty, handwritten: false })).toMatch(/<button[^>]*>글 뽑기<\/button>/)
    expect(pick({ ...empty, handwritten: false })).not.toMatch(/disabled=""[^>]*>글 뽑기/)
  })
})
