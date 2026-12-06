import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  cancelConversion,
  confirmConversion,
  deleteSourceFile,
  getConversion,
  getConversionResult,
  listNotes,
  setSession,
  startConversion,
  uploadSourceFile,
  type ConversionConfirmed,
  type ConversionJob,
  type ConversionPage,
  type ConversionResult,
} from '../../api'
import { startMock, type MockApi } from '../../test/mockSeed'
import {
  checkPdfNoteInput,
  createNoteFromConversion,
  groupPages,
  markdownSha256,
  pageProblemNotice,
  pageRange,
  pageRunLabel,
  pageSummary,
  pdfConfirmError,
  pdfFailure,
  pdfFileProblem,
  pdfPhase,
  pdfTitle,
  pdfUploadErrorMessage,
  PDF_MAX_BYTES,
  type ConfirmDeps,
  type PdfFlowState,
} from './pdfImport'

/** 브라우저 표준 SHA-256 (앱이 직접 계산한 값과 맞는지 본다) */
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const err = (code: string, details?: Record<string, unknown>) =>
  new ApiError(code as never, '서버 문구', 409, details)

const page = (n: number, status: ConversionPage['status'], errorCode: string | null = null) => ({
  page: n,
  status,
  errorCode,
})

describe('PDF 고르기 검사', () => {
  it('PDF가 아니거나 비었거나 10MB를 넘으면 이유를 돌려준다', () => {
    expect(pdfFileProblem({ name: '강의.pdf', type: 'application/pdf', size: 1000 })).toBeNull()
    expect(pdfFileProblem({ name: '강의.PDF', type: '', size: 1000 })).toBeNull()
    expect(pdfFileProblem({ name: '강의.md', type: 'text/markdown', size: 10 })).toBe(
      'PDF 파일만 올릴 수 있습니다.',
    )
    expect(pdfFileProblem({ name: '강의.pdf', type: 'application/pdf', size: 0 })).toBe(
      '빈 파일입니다.',
    )
    expect(
      pdfFileProblem({ name: '강의.pdf', type: 'application/pdf', size: PDF_MAX_BYTES + 1 }),
    ).toContain('10MB')
    expect(
      pdfFileProblem({ name: '강의.pdf', type: 'application/pdf', size: PDF_MAX_BYTES }),
    ).toBeNull()
  })

  it('제목은 확장자를 뗀 파일 이름이고 /는 -로 바꾼다', () => {
    expect(pdfTitle('운영체제 3주차.pdf')).toBe('운영체제 3주차')
    expect(pdfTitle('a/b.PDF')).toBe('a-b')
    expect(pdfTitle('.pdf')).toBe('제목 없음')
    expect([...pdfTitle(`${'가'.repeat(300)}.pdf`)]).toHaveLength(200)
  })
})

describe('쪽 상태', () => {
  it('같은 상태가 이어지는 쪽을 한 줄로 묶고 쪽 번호 순서를 지킨다', () => {
    const runs = groupPages([
      page(3, 'converted'),
      page(1, 'converted'),
      page(2, 'converted'),
      page(4, 'unreadable', 'NO_TEXT'),
      page(5, 'converted'),
      page(6, 'failed', 'TEXT_LIMIT'),
      page(7, 'failed', 'TEXT_LIMIT'),
    ])
    expect(runs.map((r) => [pageRange(r), pageRunLabel(r)])).toEqual([
      ['1–3쪽', '글을 뽑았습니다'],
      ['4쪽', '글자가 없어 넣지 않았습니다'],
      ['5쪽', '글을 뽑았습니다'],
      ['6–7쪽', '글자 수 한도를 넘어 넣지 못했습니다'],
    ])
  })

  it('모든 쪽이 읽혔으면 한 줄이고 안내가 없다', () => {
    const pages = [page(1, 'converted'), page(2, 'converted')]
    expect(groupPages(pages)).toHaveLength(1)
    expect(pageProblemNotice(pages)).toBeNull()
    expect(pageSummary(pages)).toBe('2쪽 중 2쪽에서 글을 뽑았습니다')
  })

  it('한도를 넘은 쪽은 몇 쪽부터인지, 글자가 없는 쪽은 넣지 않았다고 알린다', () => {
    const pages = [
      page(1, 'converted'),
      page(2, 'unreadable', 'NO_TEXT'),
      page(3, 'failed', 'TEXT_LIMIT'),
      page(4, 'failed', 'TEXT_LIMIT'),
    ]
    const notice = pageProblemNotice(pages)
    expect(notice).toContain('3쪽부터는 넣지 못했습니다')
    expect(notice).toContain('50,000자')
    expect(notice).toContain('글자가 없는 쪽은 넣지 않았습니다')
    expect(pageSummary(pages)).toBe('4쪽 중 1쪽에서 글을 뽑았습니다')
  })
})

describe('실패 안내는 errorCode로 가른다', () => {
  it('NO_TEXT는 손글씨·스캔본을 지원하지 않는다고 알린다', () => {
    const f = pdfFailure({ status: 'failed', errorCode: 'NO_TEXT' })
    expect(f.title).toBe('글자를 읽을 수 없는 파일입니다')
    expect(f.description).toContain('손글씨나 스캔한 PDF')
  })

  it('TEXT_LIMIT·TIMEOUT·UNAVAILABLE·취소와 그 밖의 실패를 구분한다', () => {
    expect(pdfFailure({ status: 'failed', errorCode: 'TEXT_LIMIT' }).description).toContain(
      '50,000자',
    )
    expect(pdfFailure({ status: 'failed', errorCode: 'TIMEOUT' }).title).toContain('오래')
    expect(pdfFailure({ status: 'failed', errorCode: 'UNAVAILABLE' }).title).toContain('지금은')
    expect(pdfFailure({ status: 'cancelled', errorCode: null }).title).toBe('변환이 취소되었습니다')
    for (const code of ['CONVERSION_FAILED', 'INVALID_OUTPUT', null, '처음 보는 코드']) {
      expect(pdfFailure({ status: 'failed', errorCode: code }).title).toBe(
        'PDF에서 글을 뽑지 못했습니다',
      )
    }
  })

  it('올리기 오류는 쪽 수·크기 한도, 읽을 수 없는 파일, 변환 불가를 구분한다', () => {
    expect(pdfUploadErrorMessage(err('UPLOAD_LIMIT_EXCEEDED'))).toContain('10MB, 20쪽')
    expect(pdfUploadErrorMessage(err('UNSUPPORTED_FILE_TYPE'))).toContain('읽을 수 없는 파일')
    expect(pdfUploadErrorMessage(err('CONVERSION_UNAVAILABLE'))).toContain('지금은 PDF를')
    expect(pdfUploadErrorMessage(err('NETWORK_ERROR'))).toContain('서버에 닿지 못했습니다')
  })

  it('노트 만들기 오류는 제목 겹침만 제목 칸에 붙이고 나머지는 전체 안내다', () => {
    expect(pdfConfirmError(err('NOTE_TITLE_TAKEN')).field).toBe('title')
    for (const code of ['CONVERSION_CONFLICT', 'NOT_FOUND', 'VALIDATION_FAILED', 'INTERNAL']) {
      expect(pdfConfirmError(err(code)).field).toBeNull()
    }
  })
})

describe('노트로 만들기 입력 검사', () => {
  it('제목과 본문이 규칙에 맞으면 null이다', () => {
    expect(checkPdfNoteInput('강의', '본문')).toBeNull()
    expect(checkPdfNoteInput('  ', '본문')).toContain('제목')
    expect(checkPdfNoteInput('a/b', '본문')).toContain("'/'")
    expect(checkPdfNoteInput('강의', ' \n ')).toBe('본문이 비어 있습니다.')
    expect(checkPdfNoteInput('강의', '가'.repeat(50_001))).toContain('50,000자')
    expect(checkPdfNoteInput('강의', '가'.repeat(50_000))).toBeNull()
  })

  it('본문 해시는 NFC로 맞춘 글의 SHA-256이다', async () => {
    const decomposed = '한글'.normalize('NFD')
    const expected = await sha256('한글'.normalize('NFC'))
    expect(markdownSha256(decomposed)).toBe(expected)
    expect(markdownSha256('')).toBe(await sha256(''))
  })
})

describe('단계 정하기', () => {
  const job = (
    status: ConversionJob['status'],
    errorCode: string | null = null,
  ): ConversionJob => ({
    id: 'c1',
    fileId: 'f1',
    status,
    conversionRevision: 1,
    resultRevision: status === 'succeeded' ? 1 : null,
    errorCode,
  })
  const result: ConversionResult = {
    conversionId: 'c1',
    resultRevision: 1,
    markdown: '글',
    markdownSha256: 'a'.repeat(64),
    pages: [page(1, 'converted')],
  }
  const idle: PdfFlowState = {
    uploading: false,
    uploadError: null,
    conversionId: null,
    job: { data: undefined, error: null },
    result: { data: undefined, error: null },
    done: null,
  }
  const at = (change: Partial<PdfFlowState>) => pdfPhase({ ...idle, ...change })

  it('올리기 전에는 고르기, 올리는 중에는 올리는 중이고 실패하면 이유를 가진 고르기다', () => {
    expect(at({})).toEqual({ kind: 'pick', error: null })
    expect(at({ uploading: true })).toEqual({ kind: 'uploading' })
    expect(at({ uploadError: '올리지 못했습니다.' })).toEqual({
      kind: 'pick',
      error: '올리지 못했습니다.',
    })
  })

  it('변환이 시작되면 순서·진행·실패·취소·결과를 따라간다', () => {
    const s = { conversionId: 'c1' }
    expect(at(s).kind).toBe('converting')
    expect(at({ ...s, job: { data: job('queued'), error: null } })).toEqual({
      kind: 'converting',
      status: 'queued',
    })
    expect(at({ ...s, job: { data: job('running'), error: null } })).toEqual({
      kind: 'converting',
      status: 'running',
    })
    expect(at({ ...s, job: { data: job('failed', 'NO_TEXT'), error: null } })).toMatchObject({
      kind: 'failed',
      failure: { title: '글자를 읽을 수 없는 파일입니다' },
    })
    expect(at({ ...s, job: { data: job('cancelled'), error: null } }).kind).toBe('failed')
    expect(at({ ...s, job: { data: job('succeeded'), error: null } }).kind).toBe('loadingResult')
    expect(
      at({
        ...s,
        job: { data: job('succeeded'), error: null },
        result: { data: result, error: null },
      }),
    ).toEqual({ kind: 'review', result })
  })

  it('상태나 결과를 받지 못하면 오류 단계다. 이미 받은 상태가 있으면 한 번의 조회 실패로 바꾸지 않는다', () => {
    const s = { conversionId: 'c1' }
    expect(at({ ...s, job: { data: undefined, error: err('NOT_FOUND') } }).kind).toBe('pollError')
    expect(at({ ...s, job: { data: job('running'), error: err('INTERNAL') } }).kind).toBe(
      'converting',
    )
    expect(
      at({
        ...s,
        job: { data: job('succeeded'), error: null },
        result: { data: undefined, error: err('INTERNAL') },
      }).kind,
    ).toBe('pollError')
  })

  it('노트를 만들었으면 그 결과가 가장 앞선다', () => {
    const done = { noteId: 'n1', title: '강의', renamed: false, topicName: '미분류' }
    expect(at({ conversionId: 'c1', done })).toEqual({ kind: 'done', ...done })
  })
})

describe('createNoteFromConversion', () => {
  const confirmed = (noteId: string): ConversionConfirmed => ({
    noteId,
    sourceFileId: 'f1',
    conversionJobId: 'c1',
    resultRevision: 1,
    noteVersion: 0,
    mappingStatus: 'verified',
  })
  const input = {
    conversionId: 'c1',
    resultRevision: 1,
    title: '강의',
    topicId: null,
    markdown: '본문 '.normalize('NFD'),
  }
  let n = 0
  const deps = (over: Partial<ConfirmDeps>): ConfirmDeps => ({
    fetchTitles: async () => new Set(),
    confirm: async () => confirmed('n1'),
    newKey: () => `key-${++n}`,
    ...over,
  })

  it('NFC 본문과 그 해시, 결과 revision, 새 멱등 키를 보낸다', async () => {
    const confirm = vi.fn(async () => confirmed('n1'))
    const out = await createNoteFromConversion(deps({ confirm }), input)
    expect(out).toMatchObject({ title: '강의', renamed: false })
    const [id, sent] = confirm.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(id).toBe('c1')
    expect(sent).toMatchObject({
      expectedResultRevision: 1,
      title: '강의',
      topicId: null,
      markdown: input.markdown.normalize('NFC'),
      expectedMarkdownSha256: markdownSha256(input.markdown),
    })
    expect(typeof sent.idempotencyKey).toBe('string')
  })

  it('같은 주제에 같은 제목이 있으면 번호를 붙이고 알린다', async () => {
    const confirm = vi.fn(async (_id: string, _body: unknown) => confirmed('n1'))
    const out = await createNoteFromConversion(
      deps({ confirm, fetchTitles: async () => new Set(['강의', '강의 (1)']) }),
      input,
    )
    expect(out).toMatchObject({ title: '강의 (2)', renamed: true })
    expect(confirm.mock.calls[0]?.[1]).toMatchObject({ title: '강의 (2)' })
  })

  it('그 사이 제목이 겹치면 다음 번호로 키를 바꿔 다시 보내고, 세 번 넘게 겹치면 오류를 그대로 던진다', async () => {
    const calls: string[] = []
    const keys: string[] = []
    const confirm = vi.fn(async (_id: string, body: { title: string; idempotencyKey: string }) => {
      calls.push(body.title)
      keys.push(body.idempotencyKey)
      if (calls.length < 3) throw err('NOTE_TITLE_TAKEN')
      return confirmed('n9')
    })
    const out = await createNoteFromConversion(deps({ confirm }), input)
    expect(calls).toEqual(['강의', '강의 (1)', '강의 (2)'])
    expect(new Set(keys).size).toBe(3)
    expect(out).toMatchObject({ title: '강의 (2)', renamed: true })

    const always = vi.fn(async () => {
      throw err('NOTE_TITLE_TAKEN')
    })
    await expect(createNoteFromConversion(deps({ confirm: always }), input)).rejects.toMatchObject({
      code: 'NOTE_TITLE_TAKEN',
    })
    expect(always).toHaveBeenCalledTimes(4)
  })

  it('다른 오류는 다시 보내지 않고 던진다', async () => {
    const confirm = vi.fn(async () => {
      throw err('CONVERSION_CONFLICT')
    })
    await expect(createNoteFromConversion(deps({ confirm }), input)).rejects.toMatchObject({
      code: 'CONVERSION_CONFLICT',
    })
    expect(confirm).toHaveBeenCalledTimes(1)
  })
})

// 실제 API 모듈을 --conversion 모의 서버에 붙여 올리기 → 변환 → 결과 → 노트 만들기를 끝까지 돌린다 (지어낸 PDF)
describe('모의 서버와 이어서 돌린 PDF 가져오기', () => {
  let mock: MockApi
  beforeEach(async () => {
    mock = await startMock({ conversion: true })
    vi.stubEnv('VITE_API_BASE_URL', mock.url)
    setSession({ accessToken: mock.token, expiresIn: 900 } as never)
  })
  afterEach(async () => {
    setSession(null)
    vi.unstubAllEnvs()
    await mock.close()
  })

  const LONG = '이것은 지어낸 문장입니다. '.repeat(10)
  const pdf = (pages: string[]) =>
    new Blob([`%PDF-1.4\n${pages.map((t) => `<< /Type /Page >>\n(${t}) Tj\n`).join('')}%%EOF`], {
      type: 'application/pdf',
    })

  async function convert(file: Blob, name: string) {
    const receipt = await uploadSourceFile(file, name)
    const started = await startConversion(receipt.fileId, `key-${name}`)
    for (let i = 0; i < 300; i++) {
      const job = await getConversion(started.id)
      if (job.status !== 'queued' && job.status !== 'running') return { receipt, job }
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('변환이 끝나지 않았다')
  }

  it('뽑은 글을 고쳐 노트로 만들고, 같은 제목이면 번호를 붙인다', async () => {
    const { job } = await convert(
      pdf([`첫 쪽 ${LONG}`, '', `셋째 쪽 ${LONG.repeat(2)}`]),
      '강의.pdf',
    )
    expect(job).toMatchObject({ status: 'succeeded' })
    const result = await getConversionResult(job.id)
    expect(groupPages(result.pages).map((r) => `${pageRange(r)} ${pageRunLabel(r)}`)).toEqual([
      '1쪽 글을 뽑았습니다',
      '2쪽 글자가 없어 넣지 않았습니다',
      '3쪽 글을 뽑았습니다',
    ])

    const deps: ConfirmDeps = {
      fetchTitles: async (topicId) => new Set((await listNotes({ topicId })).map((n) => n.title)),
      confirm: confirmConversion,
      newKey: () => crypto.randomUUID(),
    }
    const edited = `${result.markdown}\n\n덧붙임`
    const first = await createNoteFromConversion(deps, {
      conversionId: job.id,
      resultRevision: result.resultRevision,
      title: '강의',
      topicId: null,
      markdown: edited,
    })
    expect(first).toMatchObject({ title: '강의', renamed: false })
    expect(first.confirmed.mappingStatus).toBe('unverified')

    const second = await createNoteFromConversion(deps, {
      conversionId: job.id,
      resultRevision: result.resultRevision,
      title: '강의',
      topicId: null,
      markdown: result.markdown,
    })
    expect(second).toMatchObject({ title: '강의 (1)', renamed: true })
    expect(second.confirmed.mappingStatus).toBe('verified')
    expect((await listNotes({ topicId: null })).map((n) => n.title).sort()).toEqual([
      '강의',
      '강의 (1)',
    ])
  })

  it('글자가 없는 파일, 글이 너무 긴 파일, 실패하는 파일을 서로 다른 안내로 가른다', async () => {
    const scan = await convert(pdf(['']), '스캔본.pdf')
    expect(scan.job).toMatchObject({ status: 'failed', errorCode: 'NO_TEXT' })
    expect(pdfFailure(scan.job).title).toBe('글자를 읽을 수 없는 파일입니다')

    const broken = await convert(pdf([LONG]), '실패하는 파일.pdf')
    expect(broken.job).toMatchObject({ status: 'failed', errorCode: 'CONVERSION_FAILED' })
    expect(pdfFailure(broken.job).title).toBe('PDF에서 글을 뽑지 못했습니다')

    const slow = await convert(pdf([LONG]), '시간초과.pdf')
    expect(pdfFailure(slow.job).title).toContain('오래')

    const page30k = '가'.repeat(30_000)
    const big = await convert(pdf([page30k, page30k]), '긴 글.pdf')
    const result = await getConversionResult(big.job.id)
    expect(pageProblemNotice(result.pages)).toContain('2쪽부터는 넣지 못했습니다')
  })

  it('한도를 넘거나 읽을 수 없는 파일은 올릴 때 error.code로 거절된다', async () => {
    await expect(uploadSourceFile(new Blob(['그냥 글']), 'a.pdf')).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE_TYPE',
    })
    await expect(uploadSourceFile(pdf(Array(21).fill(LONG)), 'many.pdf')).rejects.toMatchObject({
      code: 'UPLOAD_LIMIT_EXCEEDED',
    })
  })

  it('취소하고 원본을 지우면 그 변환은 cancelled이고 파일은 없다', async () => {
    const receipt = await uploadSourceFile(pdf([LONG]), 'a.pdf')
    const started = await startConversion(receipt.fileId, 'k-cancel')
    await cancelConversion(started.id)
    await deleteSourceFile(receipt.fileId)
    expect((await getConversion(started.id)).status).toBe('cancelled')
    await expect(deleteSourceFile(receipt.fileId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
