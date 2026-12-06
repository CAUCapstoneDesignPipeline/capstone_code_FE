import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { ApiError, type NoteLink } from '../../api'
import { keys } from '../../data/queries'
import { FolderLinkDialog, ResultStep } from './FolderLinkDialog'
import { FOLDER_LINK_NOTICE, retriedAnalysis, syncErrorMessage } from './folderLinkText'
import type { SyncSummary } from './folderSync'

const link: NoteLink = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'folder',
  name: '강의 노트',
  noteCount: 12,
  missingCount: 2,
  createdAt: '2026-03-02T00:00:00Z',
  lastSyncedAt: null,
}

function render(links: NoteLink[] = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(keys.noteLinks, links)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <FolderLinkDialog onClose={() => {}} onOpenImport={() => {}} />
    </QueryClientProvider>,
  )
}

const g = globalThis as { showDirectoryPicker?: unknown }
afterEach(() => {
  delete g.showDirectoryPicker
})

describe('폴더 연결 대화 상자', () => {
  it('연결하기 전에 저장·외부 전송 안내를 먼저 보이고, 회사·모델 이름은 적지 않는다', () => {
    const html = render()
    for (const line of FOLDER_LINK_NOTICE) expect(html).toContain(line)
    expect(html).toContain('외부 AI 모델 제공 회사로 전송됩니다')
    expect(html).not.toMatch(/Anthropic|OpenAI|Claude|GPT|Gemini/i)
    expect(html.indexOf(FOLDER_LINK_NOTICE[0]!)).toBeLessThan(html.indexOf('파일 가져오기'))
  })

  it('폴더를 읽을 수 없는 브라우저는 여러 파일 가져오기로 안내하고 폴더 고르기를 내지 않는다', () => {
    const html = render([link])
    expect(html).toContain('이 브라우저는 폴더를 읽을 수 없습니다')
    expect(html).toContain('파일 가져오기</button>')
    expect(html).not.toContain('폴더 고르기')
    expect(html).not.toContain('다시 연결</button>')
  })

  it('폴더를 읽을 수 있으면 연결 목록과 다시 연결, 폴더 고르기가 있다', () => {
    g.showDirectoryPicker = async () => null
    const html = render([link])
    expect(html).not.toContain('이 브라우저는 폴더를 읽을 수 없습니다')
    expect(html).toContain('강의 노트')
    expect(html).toContain('노트 12개 · 사라짐 2개 · 동기화를 끝내지 못함')
    expect(html).toContain('다시 연결</button>')
    expect(html).toContain('연결 끊기</button>')
    expect(html).toMatch(/<button[^>]*>폴더 고르기<\/button>/)
  })

  it('연결 끊기는 누르기 전에는 확인 창을 열지 않는다', () => {
    g.showDirectoryPicker = async () => null
    const html = render([link])
    expect(html).not.toContain('연결을 끊을까요?')
    expect(html).not.toContain('노트와 분석 결과 지우기')
  })

  it('연결이 10개면 새 폴더를 고를 수 없다', () => {
    g.showDirectoryPicker = async () => null
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...link, id: `${i}`, name: `폴더 ${i}` }))
    expect(render(ten)).toMatch(/<button[^>]*disabled=""[^>]*>폴더 고르기<\/button>/)
  })

  it('결과 요약은 새로 들어온 것, 바뀐 것, 넘긴 것과 이유, 사라진 것을 보인다', () => {
    const summary: SyncSummary = {
      link: { ...link, lastSyncedAt: '2026-03-02T01:00:00Z' },
      created: ['a.md', 'b.md'],
      updated: ['c.md'],
      unchangedCount: 4,
      skipped: [
        { path: '그림 설명.md', reason: 'title_conflict' },
        { path: '큰 파일.md', reason: 'request_too_large' },
      ],
      tooLongToAnalyze: ['b.md'],
      ignoredCount: 3,
      missingCount: 2,
      unreadCount: 0,
      analyzeNoteIds: ['n1', 'n2'],
    }
    const html = renderToStaticMarkup(
      <ResultStep
        name="강의 노트"
        summary={summary}
        analysis={{ kind: 'accepted', count: 2, requested: 2 }}
        onDone={() => {}}
      />,
    )
    expect(html).toContain('<dt>새로 들어온 노트</dt><dd>2개</dd>')
    expect(html).toContain('<dt>바뀐 노트</dt><dd>1개</dd>')
    expect(html).toContain('<dt>넘긴 파일</dt><dd>2개</dd>')
    expect(html).toContain('<dt>바깥에서 사라진 노트</dt><dd>2개</dd>')
    expect(html).toContain('같은 제목이 너무 많음')
    expect(html).toContain('파일이 너무 커서 보낼 수 없음')
    expect(html).toContain('노트 2개를 분석에 맡겼습니다')
    expect(html).toContain('형식이 맞지 않는 파일 3개는 읽지 않았습니다')
    expect(html).not.toContain('동기화를 끝내지 않았습니다')
    expect(html).not.toContain('나머지 다시 맡기기')
  })

  it('깊은 폴더의 파일과 저장할 수 없는 글자가 있는 파일은 이유와 안내를 보인다', () => {
    const summary: SyncSummary = {
      link: { ...link, lastSyncedAt: '2026-03-02T01:00:00Z' },
      created: ['a.md'],
      updated: [],
      unchangedCount: 0,
      skipped: [
        { path: '1/2/3/4/5/6/7/8/9/10/11/깊은 메모.md', reason: 'too_deep' },
        { path: '한글 메모.txt', reason: 'unsupported_type' },
      ],
      tooLongToAnalyze: [],
      ignoredCount: 0,
      missingCount: 0,
      unreadCount: 0,
      analyzeNoteIds: ['n1'],
    }
    const html = renderToStaticMarkup(
      <ResultStep
        name="강의 노트"
        summary={summary}
        analysis={{ kind: 'accepted', count: 1, requested: 1 }}
        onDone={() => {}}
      />,
    )
    expect(html).toContain('폴더가 너무 깊은 파일</span>')
    expect(html).toContain('폴더가 너무 깊은 파일 1개는 받지 않았습니다')
    expect(html).toContain('본문에 저장할 수 없는 글자가 있음')
    expect(html).toContain('UTF-8로 다시 저장한 뒤')
  })

  it('대기 상한 때문에 일부만 맡겼으면 그 수와 나머지 다시 맡기기를 보인다', () => {
    const summary: SyncSummary = {
      link: { ...link, lastSyncedAt: '2026-03-02T01:00:00Z' },
      created: ['a.md', 'b.md', 'c.md'],
      updated: [],
      unchangedCount: 0,
      skipped: [],
      tooLongToAnalyze: [],
      ignoredCount: 0,
      missingCount: 0,
      unreadCount: 0,
      analyzeNoteIds: ['n1', 'n2', 'n3'],
    }
    const html = renderToStaticMarkup(
      <ResultStep
        name="강의 노트"
        summary={summary}
        analysis={{ kind: 'accepted', count: 1, requested: 3 }}
        onDone={() => {}}
        onRetryAnalysis={() => {}}
      />,
    )
    expect(html).toContain('노트 3개 가운데 1개만 분석에 맡겼습니다')
    expect(html).toContain('나머지 다시 맡기기')
    // 다시 보내면 앞에서 맡긴 노트는 서버가 넘기므로 이번에 받은 수를 더한다
    expect(
      retriedAnalysis(
        { kind: 'accepted', count: 1, requested: 3 },
        { kind: 'accepted', count: 2, requested: 3 },
      ),
    ).toEqual({ kind: 'accepted', count: 3, requested: 3 })
    expect(
      retriedAnalysis({ kind: 'accepted', count: 1, requested: 3 }, { kind: 'unavailable' }),
    ).toEqual({ kind: 'unavailable' })
  })

  it('읽지 못한 파일이 있어 끝내지 않았으면 사라진 노트 수를 보이지 않고 그 까닭을 알린다', () => {
    const summary: SyncSummary = {
      link: null,
      created: ['a.md'],
      updated: [],
      unchangedCount: 0,
      skipped: [{ path: '잠긴 파일.md', reason: 'read_failed' }],
      tooLongToAnalyze: [],
      ignoredCount: 0,
      missingCount: null,
      unreadCount: 1,
      analyzeNoteIds: ['n1'],
    }
    const html = renderToStaticMarkup(
      <ResultStep
        name="강의 노트"
        summary={summary}
        analysis={{ kind: 'none' }}
        onDone={() => {}}
      />,
    )
    expect(html).toContain('&#x27;강의 노트&#x27;의 노트를 반영했습니다')
    expect(html).not.toContain('바깥에서 사라진 노트</dt>')
    expect(html).toContain('읽지 못한 파일 1개가 있어 동기화를 끝내지 않았습니다')
    expect(html).toContain('파일을 읽지 못함')
  })

  it('동기화 오류는 error.code로 가른다', () => {
    const err = (code: string) => new ApiError(code as never, '서버 문구', 409)
    expect(syncErrorMessage(err('NOTE_LINK_SYNC_CONFLICT'))).toContain('다시 동기화하기 시작해')
    expect(syncErrorMessage(err('NOTE_LINK_LIMIT_EXCEEDED'))).toContain('10개까지')
    // 413은 연결의 노트 수, 계정의 주제 수·연결된 노트 수 한도다. 어느 것인지는 서버 문구로 보인다
    const limit = new ApiError(
      'UPLOAD_LIMIT_EXCEEDED',
      '계정에 만들 수 있는 주제 수를 넘었습니다.',
      413,
    )
    expect(syncErrorMessage(limit)).toContain('한도에 닿아 동기화를 멈췄습니다')
    expect(syncErrorMessage(limit)).toContain('계정에 만들 수 있는 주제 수를 넘었습니다.')
    expect(syncErrorMessage(limit)).toContain('그때까지 들어온 노트는 남아 있습니다')
    const deep = new ApiError('VALIDATION_FAILED', '파일 경로가 올바르지 않습니다.', 400, {
      fields: [{ field: 'files[0].path', reason: 'too_deep' }],
    })
    expect(syncErrorMessage(deep)).toContain('폴더가 너무 깊은 파일이 있어')
  })
})
