import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockServer } from './server.mjs'

// --conversion (가져오기 변환, PDF 텍스트: docs #63 제안). 올리기 → 변환 → 결과 → 확정.

let server: ReturnType<typeof createMockServer> | undefined
let base = ''
let token = ''

async function start(options: Parameters<typeof createMockServer>[0] = {}) {
  server = createMockServer({
    ...options,
    analysis: { debounceMs: 10_000, runMs: 30 },
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  token = (
    (await (await fetch(`${base}/auth/dev/token`, { method: 'POST' })).json()) as {
      accessToken: string
    }
  ).accessToken
}

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
})

async function call<T = any>(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T }
}

const code = (r: { data: any }) => r.data?.error?.code

async function upload(bytes: string | Uint8Array, name: string, type = 'application/pdf') {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type }), name)
  const res = await fetch(`${base}/source-files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : undefined }
}

/** 쪽마다 `/Type /Page`와 `(글) Tj`가 있는 지어낸 PDF */
const pdf = (pages: string[]) =>
  `%PDF-1.4\n${pages.map((text) => `<< /Type /Page >>\n(${text}) Tj\n`).join('')}%%EOF`
const LONG = '이것은 지어낸 문장입니다. '.repeat(10)

async function settle(conversionId: string) {
  for (let i = 0; i < 200; i++) {
    const job = (await call('GET', `/conversions/${conversionId}`)).data
    if (job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled')
      return job
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('변환이 끝나지 않았다')
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

describe('옵션이 없으면', () => {
  it('conversionEnabled가 없고 가져오기 경로는 404다', async () => {
    await start()
    expect((await call('GET', '/features')).data).not.toHaveProperty('conversionEnabled')
    // 올리기는 본문을 JSON으로 읽지 못해 이 옵션이 생기기 전처럼 400이다 (경로까지 가지 못한다)
    expect((await upload(pdf([LONG]), 'a.pdf')).status).toBe(400)
    expect((await call('POST', '/conversions', { fileId: 'x', idempotencyKey: 'k' })).status).toBe(
      404,
    )
  })
})

describe('--conversion', () => {
  it('GET /features에 conversionEnabled가 온다 (계정 플래그와 무관)', async () => {
    await start({ conversion: true })
    expect((await call('GET', '/features')).data).toMatchObject({ conversionEnabled: true })
  })

  it('PDF를 올리면 쪽 수를 세고, 변환이 끝나면 쪽 순서대로 이어 붙인 글을 준다', async () => {
    await start({ conversion: true })
    const receipt = await upload(pdf([`첫 쪽 ${LONG}`, `둘째 쪽 ${LONG}`]), '슬라이드.pdf')
    expect(receipt.status).toBe(201)
    expect(receipt.data).toMatchObject({ mediaType: 'application/pdf', pageCount: 2 })

    // 결과가 끝나기 전의 409를 볼 때까지 가짜 서버의 시계를 멈춘다 (작업 상태는 조회 시각으로 정해져, 느린 CI에서 runMs가 먼저 지나면 200이 된다)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const started = await call('POST', '/conversions', {
      fileId: receipt.data.fileId,
      idempotencyKey: 'k1',
    })
    expect(started.status).toBe(202)
    expect(started.data).toMatchObject({
      status: expect.stringMatching(/queued|running/),
      resultRevision: null,
      errorCode: null,
    })
    // 같은 키·같은 파일은 같은 작업이다
    const again = await call('POST', '/conversions', {
      fileId: receipt.data.fileId,
      idempotencyKey: 'k1',
    })
    expect(again.data.id).toBe(started.data.id)
    // 같은 키로 다른 파일을 보내면 409
    const other = await upload(pdf([LONG]), '다른.pdf')
    expect(
      code(await call('POST', '/conversions', { fileId: other.data.fileId, idempotencyKey: 'k1' })),
    ).toBe('CONVERSION_CONFLICT')

    // 끝나기 전의 결과는 409
    expect(code(await call('GET', `/conversions/${started.data.id}/result`))).toBe(
      'CONVERSION_CONFLICT',
    )
    clock.mockRestore()
    const job = await settle(started.data.id)
    expect(job).toMatchObject({ status: 'succeeded', resultRevision: 1, errorCode: null })

    const result = (await call('GET', `/conversions/${job.id}/result`)).data
    expect(result.markdown).toBe(`첫 쪽 ${LONG.trim()}\n\n둘째 쪽 ${LONG.trim()}`)
    expect(result.markdownSha256).toBe(sha(result.markdown))
    expect(result.pages).toEqual([
      { page: 1, status: 'converted', errorCode: null },
      { page: 2, status: 'converted', errorCode: null },
    ])
  })

  it('글이 없는 쪽은 unreadable + NO_TEXT이고 평균이 80자 미만이면 작업이 NO_TEXT로 실패한다', async () => {
    await start({ conversion: true })
    const partial = await upload(pdf([LONG.repeat(2), '', LONG.repeat(2)]), 'a.pdf')
    const job = await settle(
      (await call('POST', '/conversions', { fileId: partial.data.fileId, idempotencyKey: 'p' }))
        .data.id,
    )
    expect(job.status).toBe('succeeded')
    const result = (await call('GET', `/conversions/${job.id}/result`)).data
    expect(result.pages.map((p: { status: string }) => p.status)).toEqual([
      'converted',
      'unreadable',
      'converted',
    ])
    expect(result.pages[1].errorCode).toBe('NO_TEXT')

    const thin = await upload(pdf(['짧다', '짧다']), 'b.pdf')
    const failed = await settle(
      (await call('POST', '/conversions', { fileId: thin.data.fileId, idempotencyKey: 't' })).data
        .id,
    )
    expect(failed).toMatchObject({ status: 'failed', errorCode: 'NO_TEXT', resultRevision: null })
    expect((await call('GET', `/conversions/${failed.id}`)).status).toBe(200)
    expect(code(await call('GET', `/conversions/${failed.id}/result`))).toBe('CONVERSION_CONFLICT')
  })

  it('이름에 스캔이 든 PDF와 이미지는 글자가 없어 NO_TEXT다', async () => {
    await start({ conversion: true })
    const scan = await upload(pdf(['']), '스캔본.pdf')
    const png = await upload(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      'a.png',
      'image/png',
    )
    expect(png.data.mediaType).toBe('image/png')
    for (const receipt of [scan, png]) {
      const started = await call('POST', '/conversions', {
        fileId: receipt.data.fileId,
        idempotencyKey: receipt.data.fileId,
      })
      expect(await settle(started.data.id)).toMatchObject({
        status: 'failed',
        errorCode: 'NO_TEXT',
      })
    }
  })

  it('이름에 실패·시간초과가 든 PDF는 그 이유로 변환이 실패한다', async () => {
    await start({ conversion: true })
    for (const [name, errorCode] of [
      ['실패하는 파일.pdf', 'CONVERSION_FAILED'],
      ['timeout.pdf', 'TIMEOUT'],
    ] as const) {
      const receipt = await upload(pdf([LONG]), name)
      const started = await call('POST', '/conversions', {
        fileId: receipt.data.fileId,
        idempotencyKey: name,
      })
      const job = await settle(started.data.id)
      expect(job).toMatchObject({ status: 'failed', errorCode, resultRevision: null })
      expect(code(await call('GET', `/conversions/${job.id}/result`))).toBe('CONVERSION_CONFLICT')
    }
  })

  it('쪽 객체가 압축 안에 있는 PDF는 쪽 트리의 /Count로 쪽 수를 센다', async () => {
    await start({ conversion: true })
    const tree = '%PDF-1.5\n3 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 7 >>\nendobj\n%%EOF'
    const receipt = await upload(tree, '압축된 강의.pdf')
    expect(receipt.data.pageCount).toBe(7)
    const job = await settle(
      (await call('POST', '/conversions', { fileId: receipt.data.fileId, idempotencyKey: 'z' }))
        .data.id,
    )
    const result = (await call('GET', `/conversions/${job.id}/result`)).data
    expect(result.pages).toHaveLength(7)
    const over = await upload(tree.replace('/Count 7', '/Count 61'), '많은 쪽.pdf')
    expect([over.status, code(over)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
  })

  it('50,000자를 넘으면 넘치는 쪽부터 TEXT_LIMIT이고 앞 쪽까지만 담는다', async () => {
    await start({ conversion: true })
    const page = '가'.repeat(30_000)
    const receipt = await upload(pdf([page, page, page]), 'big.pdf')
    const job = await settle(
      (await call('POST', '/conversions', { fileId: receipt.data.fileId, idempotencyKey: 'b' }))
        .data.id,
    )
    const result = (await call('GET', `/conversions/${job.id}/result`)).data
    expect(result.pages.map((p: { status: string }) => p.status)).toEqual([
      'converted',
      'failed',
      'failed',
    ])
    expect(result.pages[1].errorCode).toBe('TEXT_LIMIT')
    expect([...result.markdown]).toHaveLength(30_000)
  })

  it('지원하지 않는 파일은 415, 60쪽을 넘으면 413이다', async () => {
    await start({ conversion: true })
    expect(code(await upload('그냥 글', 'a.txt', 'text/plain'))).toBe('UNSUPPORTED_FILE_TYPE')
    expect((await upload('그냥 글', 'a.txt', 'text/plain')).status).toBe(415)
    const many = await upload(pdf(Array(61).fill(LONG)), 'many.pdf')
    expect([many.status, code(many)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
    // 60쪽은 받는다 (docs #73에서 20쪽에서 올렸다)
    expect((await upload(pdf(Array(60).fill(LONG)), 'sixty.pdf')).data.pageCount).toBe(60)
    const form = new FormData()
    const res = await fetch(`${base}/source-files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    })
    expect(res.status).toBe(400)
  })

  it('파일은 30MiB(31,457,280바이트)까지 받고 넘으면 413이다', async () => {
    await start({ conversion: true })
    const fill = (size: number) => {
      const bytes = new Uint8Array(size).fill(32)
      bytes.set(new TextEncoder().encode('%PDF-1.4\n<< /Type /Page >>'))
      return bytes
    }
    const exact = await upload(fill(31_457_280), 'exact.pdf')
    expect([exact.status, exact.data.byteSize]).toEqual([201, 31_457_280])
    const over = await upload(fill(31_457_281), 'over.pdf')
    expect([over.status, code(over)]).toEqual([413, 'UPLOAD_LIMIT_EXCEEDED'])
  })

  it('확정하면 직접 쓴 노트가 만들어진다. 본문을 고치면 unverified이고 같은 키는 같은 응답이다', async () => {
    await start({ conversion: true })
    const receipt = await upload(pdf([LONG, LONG]), '강의.pdf')
    const job = await settle(
      (await call('POST', '/conversions', { fileId: receipt.data.fileId, idempotencyKey: 'c' }))
        .data.id,
    )
    const { markdown, markdownSha256 } = (await call('GET', `/conversions/${job.id}/result`)).data
    const input = {
      expectedResultRevision: 1,
      idempotencyKey: 'confirm-1',
      title: '강의 정리',
      topicId: null,
      markdown,
      expectedMarkdownSha256: markdownSha256,
    }
    const done = await call('POST', `/conversions/${job.id}/confirm`, input)
    expect(done.status).toBe(201)
    expect(done.data).toMatchObject({
      sourceFileId: receipt.data.fileId,
      conversionJobId: job.id,
      resultRevision: 1,
      noteVersion: 0,
      mappingStatus: 'verified',
    })
    const note = (await call('GET', `/notes/${done.data.noteId}`)).data
    expect(note).toMatchObject({ title: '강의 정리', body: markdown })
    expect(note).not.toHaveProperty('source')
    expect(note).not.toHaveProperty('readOnly')
    expect((await call('POST', `/conversions/${job.id}/confirm`, input)).data).toEqual(done.data)
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)

    // 확정한 변환은 다른 키로 다시 확정할 수 없다
    expect(
      code(
        await call('POST', `/conversions/${job.id}/confirm`, {
          ...input,
          idempotencyKey: 'confirm-2',
          title: '고친 정리',
        }),
      ),
    ).toBe('CONVERSION_CONFLICT')
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)

    const other = await upload(pdf([LONG, LONG]), '다른 강의.pdf')
    const otherJob = await settle(
      (await call('POST', '/conversions', { fileId: other.data.fileId, idempotencyKey: 'c2' })).data
        .id,
    )
    const edited = `${markdown}\n\n덧붙임`
    const second = await call('POST', `/conversions/${otherJob.id}/confirm`, {
      ...input,
      idempotencyKey: 'confirm-3',
      title: '고친 정리',
      markdown: edited,
      expectedMarkdownSha256: sha(edited),
    })
    expect(second.data.mappingStatus).toBe('unverified')
  })

  it('확정 입력이 틀리면 400이나 409다', async () => {
    await start({ conversion: true })
    const receipt = await upload(pdf([LONG]), 'a.pdf')
    const job = await settle(
      (await call('POST', '/conversions', { fileId: receipt.data.fileId, idempotencyKey: 'd' }))
        .data.id,
    )
    const { markdown, markdownSha256 } = (await call('GET', `/conversions/${job.id}/result`)).data
    const ok = {
      expectedResultRevision: 1,
      idempotencyKey: 'x',
      title: '제목',
      topicId: null,
      markdown,
      expectedMarkdownSha256: markdownSha256,
    }
    expect(
      (
        await call('POST', `/conversions/${job.id}/confirm`, {
          ...ok,
          expectedMarkdownSha256: sha('다른'),
        })
      ).status,
    ).toBe(400)
    expect(
      (await call('POST', `/conversions/${job.id}/confirm`, { ...ok, title: '' })).status,
    ).toBe(400)
    expect(
      code(
        await call('POST', `/conversions/${job.id}/confirm`, { ...ok, expectedResultRevision: 2 }),
      ),
    ).toBe('CONVERSION_CONFLICT')
    await call('POST', '/notes', { title: '겹침' })
    expect(
      code(await call('POST', `/conversions/${job.id}/confirm`, { ...ok, title: '겹침' })),
    ).toBe('NOTE_TITLE_TAKEN')
    expect((await call('GET', '/notes')).data.notes).toHaveLength(1)
  })

  it('취소하면 cancelled이고, 끝난 변환은 취소할 수 없다. 원본을 지우고 내려받을 수 있다', async () => {
    await start({ conversion: true })
    const receipt = await upload(pdf([LONG]), 'a.pdf')
    const started = await call('POST', '/conversions', {
      fileId: receipt.data.fileId,
      idempotencyKey: 'e',
    })
    expect((await call('DELETE', `/conversions/${started.data.id}`)).status).toBe(204)
    expect((await call('GET', `/conversions/${started.data.id}`)).data.status).toBe('cancelled')

    const second = await call('POST', '/conversions', {
      fileId: receipt.data.fileId,
      idempotencyKey: 'f',
    })
    await settle(second.data.id)
    expect(code(await call('DELETE', `/conversions/${second.data.id}`))).toBe('CONVERSION_CONFLICT')

    const file = await fetch(`${base}/source-files/${receipt.data.fileId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(file.headers.get('Content-Disposition')).toMatch(/^attachment/)
    expect(await file.text()).toContain('%PDF-')
    expect((await call('DELETE', `/source-files/${receipt.data.fileId}`)).status).toBe(204)
    expect((await call('GET', `/conversions/00000000-0000-4000-8000-0000000000aa`)).status).toBe(
      404,
    )
    expect(
      (
        await fetch(`${base}/source-files/${receipt.data.fileId}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(404)
  })
})
