import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PdfImportView, PickStep, WorkingStep, type HandwritingAsk } from './PdfImportDialog'
import { PDF_UNSUPPORTED_LINE, PDF_UNSUPPORTED_LINE_HANDWRITING } from './pdfImport'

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

const QUESTION_SECTION = /<section[^>]*aria-labelledby="pdf-handwriting-label">.*?<\/section>/s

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

  it('켜진 계정의 마크업은 꺼진 계정에 질문 한 덩이를 더하고 고정 문구를 바꾼 것뿐이다', () => {
    const off = pick()
    const on = pick(ask())
    expect(on).toMatch(QUESTION_SECTION)
    expect(
      on
        .replace(QUESTION_SECTION, '')
        // 고른 파일 줄이 눌리지 않게 하는 클래스 하나
        .replace(/ _keepSize_\w+/, '')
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
