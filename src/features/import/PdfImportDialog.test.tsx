import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConversionPage, ConversionResult, TopicList } from '../../api'
import { keys } from '../../data/queries'
import { findButton, textOf } from '../../test/elementTree'
import {
  DoneStep,
  ErrorStep,
  FailedStep,
  PageRuns,
  PdfImportView,
  PickStep,
  ReviewStep,
  WorkingStep,
} from './PdfImportDialog'
import { pdfFailure, PDF_SEND_NOTICE } from './pdfImport'

const noop = () => {}
afterEach(() => vi.unstubAllGlobals())

/** 그리는 동안 서버로 나가는 요청이 없어야 한다 */
function stubFetch() {
  const spy = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', spy)
  return spy
}

const topics: TopicList = {
  topics: [
    {
      id: 'os',
      parentId: null,
      name: '운영체제',
      sortOrder: 0,
      noteCount: 0,
      colorSlot: 1,
      createdAt: '2026-03-02T00:00:00Z',
    },
  ],
  unassignedNoteCount: 0,
}

function inApp(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.topics, topics)
  return <QueryClientProvider client={qc}>{node}</QueryClientProvider>
}
const html = (node: React.ReactNode) => renderToStaticMarkup(inApp(node))

const page = (n: number, status: ConversionPage['status'], errorCode: string | null = null) => ({
  page: n,
  status,
  errorCode,
})
const result = (
  pages: ConversionPage[],
  markdown = '첫 쪽 글\n\n셋째 쪽 글',
): ConversionResult => ({
  conversionId: 'c1',
  resultRevision: 1,
  markdown,
  markdownSha256: 'a'.repeat(64),
  pages,
})

const file = (name: string, size: number) => ({ name, size }) as File

describe('PDF 고르기', () => {
  const view = (picked: Parameters<typeof PickStep>[0]['picked'], error: string | null = null) =>
    html(
      <PickStep
        picked={picked}
        error={error}
        onPick={noop}
        onClearPick={noop}
        onBegin={noop}
        onClose={noop}
      />,
    )

  it('손글씨·스캔본 미지원, 한도, 외부 전송 안내를 먼저 보이고 회사·모델 이름은 적지 않는다', () => {
    const out = view(null)
    expect(out).toContain('손글씨나 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다.')
    expect(out).toContain('30MB와 60쪽까지')
    expect(out).toContain(PDF_SEND_NOTICE)
    expect(out).toContain('외부 AI 모델 제공 회사로 전송됩니다')
    expect(out).not.toMatch(/Anthropic|OpenAI|Claude|GPT|Gemini/i)
    expect(out).toContain('accept=".pdf,application/pdf"')
  })

  it('파일을 고르기 전에는 글 뽑기를 누를 수 없다', () => {
    expect(view(null)).toMatch(/<button[^>]*disabled=""[^>]*>글 뽑기<\/button>/)
  })

  it('올릴 수 있는 파일은 이름과 크기를 보이고 글 뽑기가 켜진다', () => {
    const out = view({ file: file('강의.pdf', 4096), problem: null, trimmed: false })
    expect(out).toContain('강의.pdf')
    expect(out).toContain('4 KB')
    expect(out).not.toMatch(/<button[^>]*disabled=""[^>]*>글 뽑기<\/button>/)
  })

  it('올릴 수 없는 파일은 이유를 보이고 글 뽑기가 막힌다', () => {
    const out = view({
      file: file('메모.md', 10),
      problem: 'PDF 파일만 올릴 수 있습니다.',
      trimmed: false,
    })
    expect(out).toContain('PDF 파일만 올릴 수 있습니다.')
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>글 뽑기<\/button>/)
  })

  it('여러 개를 끌어 놓았으면 첫 파일만 골랐다고 알리고, 올리기 오류는 안내 상자로 보인다', () => {
    const out = view(
      { file: file('a.pdf', 10), problem: null, trimmed: true },
      '파일이 한도를 넘었습니다.',
    )
    expect(out).toContain('첫 파일만 골랐습니다')
    expect(out).toContain('올리지 못했습니다')
    expect(out).toContain('파일이 한도를 넘었습니다.')
  })
})

describe('진행', () => {
  it.each([
    ['uploading', '원본을 올리는 중…', '올리는 중'],
    ['queued', '변환을 기다리는 중…', '순서를 기다리는 중'],
    ['running', '글을 뽑는 중…', '뽑는 중'],
    ['result', '뽑은 글을 불러오는 중…', '완료'],
  ] as const)('%s 단계는 제목과 두 줄의 상태 글자를 보인다', (stage, title, meta) => {
    const out = html(<WorkingStep stage={stage} onClose={noop} />)
    expect(out).toContain(title)
    expect(out).toContain('원본 올리기')
    expect(out).toContain('글 뽑기')
    expect(out).toContain(meta)
    expect(out).toContain('창을 닫으면 변환을 멈추고 올린 파일을 지웁니다.')
  })

  it('올리는 중에는 취소를 누를 수 없다', () => {
    expect(html(<WorkingStep stage="uploading" onClose={noop} />)).toMatch(
      /<button[^>]*disabled=""[^>]*>취소<\/button>/,
    )
    expect(html(<WorkingStep stage="running" onClose={noop} />)).not.toMatch(
      /<button[^>]*disabled=""[^>]*>취소<\/button>/,
    )
  })
})

describe('실패 안내', () => {
  it('글자를 읽을 수 없는 파일은 지원하지 않는다는 한 줄과 다른 파일 고르기를 보인다', () => {
    const failure = pdfFailure({ status: 'failed', errorCode: 'NO_TEXT' })
    const out = html(<FailedStep failure={failure} onClose={noop} onRestart={noop} />)
    expect(out).toContain('글자를 읽을 수 없는 파일입니다')
    expect(out).toContain('손글씨나 스캔한 PDF는 글자를 읽지 못해 지원하지 않습니다.')
    expect(out).toContain('다른 파일 고르기')
    expect(out).toContain('role="alert"')
  })

  it('그 밖의 실패와 상태 조회 실패는 각자의 안내를 보인다', () => {
    const generic = pdfFailure({ status: 'failed', errorCode: 'CONVERSION_FAILED' })
    expect(html(<FailedStep failure={generic} onClose={noop} onRestart={noop} />)).toContain(
      'PDF에서 글을 뽑지 못했습니다',
    )
    const out = html(
      <ErrorStep
        message="서버에 닿지 못했습니다."
        onClose={noop}
        onRestart={noop}
        onRetry={noop}
      />,
    )
    expect(out).toContain('서버에 닿지 못했습니다.')
    expect(out).toContain('다시 확인')
  })

  it('PdfImportView는 단계에 맞는 화면을 고른다', () => {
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
    const at = (phase: Parameters<typeof PdfImportView>[0]['phase']) =>
      html(<PdfImportView {...props} phase={phase} />)
    expect(at({ kind: 'pick', error: null })).toContain('PDF에서 노트 만들기')
    expect(at({ kind: 'uploading' })).toContain('원본을 올리는 중')
    expect(at({ kind: 'converting', status: 'running' })).toContain('글을 뽑는 중')
    expect(
      at({ kind: 'failed', failure: pdfFailure({ status: 'failed', errorCode: 'NO_TEXT' }) }),
    ).toContain('글자를 읽을 수 없는 파일입니다')
    expect(at({ kind: 'pollError', message: '못 읽음' })).toContain('못 읽음')
    expect(at({ kind: 'review', result: result([page(1, 'converted')]) })).toContain(
      '뽑은 글을 확인하세요',
    )
    expect(
      at({ kind: 'done', noteId: 'n1', title: '강의', renamed: false, topicName: '미분류' }),
    ).toContain('노트를 만들었습니다')
  })
})

describe('뽑은 글 확인', () => {
  const review = (r: ConversionResult, fileName = '운영체제 3주차.pdf') => {
    const fetchSpy = stubFetch()
    const out = html(
      <ReviewStep
        result={r}
        conversionId="c1"
        fileName={fileName}
        defaultTopicId="os"
        onClose={noop}
        onCreated={noop}
        onConfirmingChange={noop}
        onMaybeCreated={noop}
      />,
    )
    expect(fetchSpy).not.toHaveBeenCalled()
    return out
  }

  it('쪽 상태를 묶어 쪽 구분이 보이게 하고, 글은 고칠 수 있는 입력칸에 담는다', () => {
    const out = review(
      result([
        page(1, 'converted'),
        page(2, 'unreadable', 'NO_TEXT'),
        page(3, 'converted'),
        page(4, 'converted'),
      ]),
    )
    expect(out).toContain('4쪽 중 3쪽에서 글을 뽑았습니다')
    expect(out).toContain('>1쪽<')
    expect(out).toContain('>2쪽<')
    expect(out).toContain('>3–4쪽<')
    expect(out).toContain('글자가 없어 넣지 않았습니다')
    expect(out).toContain('글자가 없는 쪽은 넣지 않았습니다.')
    expect(out).toMatch(
      /<textarea[^>]*id="pdf-import-text"[^>]*>첫 쪽 글\n\n셋째 쪽 글<\/textarea>/,
    )
    expect(out).toContain('쪽 순서대로 이어 붙인 글입니다')
  })

  it('제목은 파일 이름에서 확장자를 뗀 것, 주제는 지금 열린 노트의 주제로 시작한다', () => {
    const out = review(result([page(1, 'converted')]))
    expect(out).toContain('value="운영체제 3주차"')
    expect(out).toContain('넣을 주제: 운영체제')
    expect(out).toContain('>노트 만들기</button>')
  })

  it('글자 수 한도를 넘은 쪽이 있으면 몇 쪽부터 넣지 못했는지 알린다', () => {
    const out = review(
      result([
        page(1, 'converted'),
        page(2, 'failed', 'TEXT_LIMIT'),
        page(3, 'failed', 'TEXT_LIMIT'),
      ]),
    )
    expect(out).toContain('2쪽부터는 넣지 못했습니다')
    expect(out).toContain('글자 수 한도를 넘어 넣지 못했습니다')
  })

  it('모든 쪽을 읽었으면 쪽 묶음은 한 줄이고 안내가 없다', () => {
    const out = html(<PageRuns result={{ pages: [page(1, 'converted'), page(2, 'converted')] }} />)
    expect(out).toContain('>1–2쪽<')
    expect(out).not.toContain('넣지')
  })

  it('쪽 상태를 색이 아니라 아이콘과 글자로 구분한다', () => {
    const out = html(
      <PageRuns result={{ pages: [page(1, 'converted'), page(2, 'unreadable', 'NO_TEXT')] }} />,
    )
    expect(out).not.toMatch(/style="[^"]*color/i)
    expect(out).toContain('글을 뽑았습니다')
    expect(out).toContain('글자가 없어 넣지 않았습니다')
  })
})

describe('노트를 만든 뒤', () => {
  const done = { noteId: 'n7', title: '강의 (1)', renamed: true, topicName: '운영체제' }

  it('번호를 붙였으면 알리고 어느 주제에 들어갔는지 보인다', () => {
    const out = html(<DoneStep done={done} onClose={noop} onOpenNote={noop} />)
    expect(out).toContain('노트를 만들었습니다')
    expect(out).toContain('강의 (1)')
    expect(out).toContain('같은 제목이 있어 번호를 붙였습니다 · 운영체제')
  })

  it('노트 열기는 만든 노트의 id로 열고 닫기는 열지 않는다', () => {
    const onOpenNote = vi.fn()
    const onClose = vi.fn()
    const tree = DoneStep({ done, onClose, onOpenNote })
    ;(findButton(tree, '노트 열기').props.onClick as () => void)()
    expect(onOpenNote).toHaveBeenCalledWith('n7')
    ;(findButton(tree, '닫기').props.onClick as () => void)()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onOpenNote).toHaveBeenCalledTimes(1)
    expect(textOf(tree)).toContain('노트를 만들었습니다')
  })
})
